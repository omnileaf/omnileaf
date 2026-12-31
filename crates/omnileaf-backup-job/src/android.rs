use std::{
    cell::RefCell,
    io, panic,
    path::{Path, PathBuf},
    sync::OnceLock,
};

use jni::{
    Env, EnvUnowned, JavaVM, Outcome, jni_sig, jni_str,
    objects::{
        Auto, Global, IntoAuto, JByteArray, JClass, JObject, JObjectArray, JString, JValue,
        JValueOwned,
    },
    signature::MethodSignature,
    strings::JNIStr,
    sys::{jint, jlong, jstring},
    vm::{AttachConfig, AttachmentExceptionPolicy},
};

use crate::{
    AutomaticBackups, BackupFolder, BackupRun, Contents, EngineTurn, FOLDER_STEPS, FailureKind,
    FolderReply, FolderRequest, HomeFolders, ListedFile, Making, NamedOtherwise, answer,
    automatic_runs::{back_up_if_due_telling, tell_follower},
    failing_since_ms, record_crash,
};

const FILES: MethodSignature<'_, '_> = jni_sig!("(Ljava/lang/String;Z)[Ljava/lang/String;");
const PUT: MethodSignature<'_, '_> = jni_sig!("(Ljava/lang/String;ZLjava/lang/String;[B)I");
const READ: MethodSignature<'_, '_> = jni_sig!("(Ljava/lang/String;ZLjava/lang/String;J)[B");
const RENAME: MethodSignature<'_, '_> =
    jni_sig!("(Ljava/lang/String;ZLjava/lang/String;Ljava/lang/String;)Ljava/lang/String;");
const TOLD: MethodSignature<'_, '_> = jni_sig!("(II[I)V");
const REFERENCES_PER_TELLING: usize = 4;
const PUT_DONE: jint = 0;
const CANNOT_HOLD_BACKUPS: jint = -2;
const NO_LONGER_EXISTS: MethodSignature<'_, '_> = jni_sig!("(Ljava/lang/String;Z)Z");
const DELETE: MethodSignature<'_, '_> = jni_sig!("(Ljava/lang/String;ZLjava/lang/String;)Z");
const CONTENTS: MethodSignature<'_, '_> =
    jni_sig!("(Ljava/lang/String;ZLjava/lang/String;J)Ljava/lang/String;");
const DELETE_IF_HOLDS: MethodSignature<'_, '_> =
    jni_sig!("(Ljava/lang/String;ZLjava/lang/String;JLjava/lang/String;)Z");
const READ_SOME: MethodSignature<'_, '_> = jni_sig!("([B)I");
/// How much of a document is digested at once.
const DIGESTED_AT_ONCE: usize = 64 * 1024;

#[expect(
    unsafe_code,
    reason = "the job calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativeBackup_backUpIfDue<'local>(
    mut env: EnvUnowned<'local>,
    _class: JClass<'local>,
    data_folder: JString<'local>,
    homes: JObject<'local>,
    made_at_ms: jlong,
    utc_offset_minutes: jint,
    device: JString<'local>,
) -> jint {
    let mut folder = None;
    let run = answered(&mut env, |env| {
        folder = text(env, &data_folder).map(PathBuf::from);
        let (Some(data_folder), Some(device)) = (folder.as_deref(), text(env, &device)) else {
            return BackupRun::Failed(FailureKind::Unwritable);
        };
        let making = Making {
            app_version: env!("CARGO_PKG_VERSION").to_owned(),
            device,
            now_ms: made_at_ms,
            utc_offset_minutes: i16::try_from(utc_offset_minutes).unwrap_or_default(),
        };
        let homes = JniHomes {
            env: &RefCell::new(env),
            homes: &homes,
        };
        back_up_if_due_telling(
            data_folder,
            &homes,
            &making,
            (&FOLDER_STEPS, &EngineTurn),
            tell_follower,
        )
    });
    let run = run.unwrap_or_else(|| {
        if let Some(folder) = folder.as_deref() {
            drop(panic::catch_unwind(|| record_crash(folder, made_at_ms)));
        }
        BackupRun::Failed(FailureKind::Crashed)
    });
    run.code()
}

/// Who asks and when, with what they ask, as the app's Android side sends it.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Asked {
    made_at_ms: i64,
    utc_offset_minutes: i16,
    device: String,
    request: FolderRequest,
}

/// Answers one request the app makes of the backup folders, as JSON in and out, with a crash answered as such rather than ending the process.
#[expect(
    unsafe_code,
    reason = "the app calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativeBackup_answer<'local>(
    mut env: EnvUnowned<'local>,
    _class: JClass<'local>,
    data_folder: JString<'local>,
    homes: JObject<'local>,
    asked: JString<'local>,
) -> jstring {
    let reply = answered(&mut env, |env| {
        let (Some(data_folder), Some(asked)) = (
            text(env, &data_folder).map(PathBuf::from),
            text(env, &asked),
        ) else {
            return FolderReply::Crashed;
        };
        let Ok(asked) = serde_json::from_str::<Asked>(&asked) else {
            return FolderReply::Crashed;
        };
        let making = Making {
            app_version: env!("CARGO_PKG_VERSION").to_owned(),
            device: asked.device,
            now_ms: asked.made_at_ms,
            utc_offset_minutes: asked.utc_offset_minutes,
        };
        let homes = JniHomes {
            env: &RefCell::new(env),
            homes: &homes,
        };
        answer(
            &data_folder,
            &homes,
            &making,
            (&FOLDER_STEPS, &EngineTurn),
            asked.request,
        )
    })
    .unwrap_or(FolderReply::Crashed);
    let reply = serde_json::to_string(&reply).unwrap_or_default();
    answered(&mut env, |env| {
        let made = env.new_string(reply);
        cleared(env, made).ok()
    })
    .flatten()
    .map_or(std::ptr::null_mut(), JString::into_raw)
}

/// The job's period in milliseconds, or 0 while automatic backups are off.
#[expect(
    unsafe_code,
    reason = "the job calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativeBackup_periodMs<'local>(
    mut env: EnvUnowned<'local>,
    _class: JClass<'local>,
    data_folder: JString<'local>,
) -> jlong {
    answered(&mut env, |env| {
        let settings = text(env, &data_folder)
            .map(|folder| AutomaticBackups::read(Path::new(&folder)))
            .unwrap_or_default();
        if settings.on {
            settings.every.period_ms()
        } else {
            0
        }
    })
    .unwrap_or(0)
}

/// When automatic backups that are on began to fail, or a negative number while they do not or it can't be read.
#[expect(
    unsafe_code,
    reason = "the job calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativeBackup_failingSinceMs<'local>(
    mut env: EnvUnowned<'local>,
    _class: JClass<'local>,
    data_folder: JString<'local>,
    now_ms: jlong,
) -> jlong {
    answered(&mut env, |env| {
        let folder = text(env, &data_folder)?;
        failing_since_ms(Path::new(&folder), now_ms)
    })
    .flatten()
    .unwrap_or(-1)
}

/// The BLAKE3 digest in hex of what a Java stream still holds, read a little at a time, or null once it fails to read.
#[expect(
    unsafe_code,
    reason = "Android asks for a digest through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativeBackup_digest<'local>(
    mut env: EnvUnowned<'local>,
    _class: JClass<'local>,
    stream: JObject<'local>,
) -> jstring {
    answered(&mut env, |env| {
        let digest = digest_of_stream(env, &stream).ok()?;
        let made = env.new_string(digest);
        cleared(env, made).ok()
    })
    .flatten()
    .map_or(std::ptr::null_mut(), JString::into_raw)
}

fn digest_of_stream(env: &mut Env<'_>, stream: &JObject<'_>) -> io::Result<String> {
    let buffer = env.new_byte_array(DIGESTED_AT_ONCE);
    let buffer = freed_after_use(env, buffer)?;
    let mut digest = blake3::Hasher::new();
    loop {
        let into = [JValue::Object(&buffer)];
        let read = env
            .call_method(stream, jni_str!("read"), &READ_SOME, &into)
            .and_then(JValueOwned::i);
        let Ok(read) = usize::try_from(cleared(env, read)?) else {
            return Ok(digest.finalize().to_hex().to_string());
        };
        let bytes = env.convert_byte_array(&*buffer);
        let bytes = cleared(env, bytes)?;
        digest.update(bytes.get(..read).unwrap_or(&bytes));
    }
}

static WATCH: OnceLock<Watch> = OnceLock::new();
static ONCE_FOLLOWED: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

/// The Android side that follows the backup work, told on the thread that asks, which needs neither the main thread nor a screen.
struct Watch {
    vm: JavaVM,
    watch: Global<JObject<'static>>,
}

#[expect(
    unsafe_code,
    reason = "Android hands itself over through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativeBackup_followWork<'local>(
    mut env: EnvUnowned<'local>,
    _class: JClass<'local>,
    watch: JObject<'local>,
) {
    let following = env.with_env_no_catch(|env| {
        let (vm, watch) = (env.get_java_vm()?, env.new_global_ref(watch)?);
        WATCH.get_or_init(|| Watch { vm, watch });
        if let Some(followed) = ONCE_FOLLOWED.get() {
            followed();
        }
        jni::errors::Result::Ok(())
    });
    drop(following.into_outcome());
}

/// Has `followed` called when the Android side begins to follow the work, for the first to ask alone; one that asks later finds it following already.
pub fn once_work_is_followed(followed: impl Fn() + Send + Sync + 'static) {
    drop(ONCE_FOLLOWED.set(Box::new(followed)));
}

/// Tells the Android side which work runs, how far its bar is filled and which results wait to be told, each as the number it knows it by.
pub fn tell_work(running: i32, bar: i32, results: &[i32]) -> io::Result<()> {
    let watch = WATCH
        .get()
        .ok_or_else(|| io::Error::other("nothing on the Android side follows the backup work"))?;
    let told = watch.vm.attach_current_thread_with_config(
        || AttachConfig::new().exceptions_policy(AttachmentExceptionPolicy::Ignore),
        None,
        |env| {
            let told = env.with_local_frame(REFERENCES_PER_TELLING, |env| {
                tell(env, &watch.watch, (running, bar, results))
            });
            jni::errors::Result::Ok(cleared(env, told))
        },
    );
    told.map_err(io::Error::other)?
}

fn tell(
    env: &mut Env<'_>,
    watch: &JObject<'_>,
    (running, bar, results): (jint, jint, &[jint]),
) -> jni::errors::Result<()> {
    let numbers = env.new_int_array(results.len())?;
    numbers.set_region(env, 0, results)?;
    env.call_method(
        watch,
        jni_str!("told"),
        &TOLD,
        &[
            JValue::Int(running),
            JValue::Int(bar),
            JValue::Object(&numbers),
        ],
    )?
    .v()
}

/// The folders of backups Kotlin reaches through Android's documents providers, by the tree address Android gave for the folder picked.
struct JniHomes<'env, 'local> {
    env: &'env RefCell<&'env mut Env<'local>>,
    homes: &'env JObject<'local>,
}

struct JniFolder<'homes, 'env, 'local> {
    homes: &'homes JniHomes<'env, 'local>,
    tree: String,
    /// Whether backups lie in the tree itself, chosen for them, rather than in its Backups folder.
    is_chosen: bool,
}

impl HomeFolders for JniHomes<'_, '_> {
    fn backups_in(&self, tree: &str) -> Box<dyn BackupFolder + '_> {
        Box::new(JniFolder {
            homes: self,
            tree: tree.to_owned(),
            is_chosen: false,
        })
    }

    fn chosen(&self, tree: &str) -> Box<dyn BackupFolder + '_> {
        Box::new(JniFolder {
            homes: self,
            tree: tree.to_owned(),
            is_chosen: true,
        })
    }
}

impl BackupFolder for JniFolder<'_, '_, '_> {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        let mut env = self.homes.env.borrow_mut();
        let tree = env.new_string(&self.tree);
        let tree = freed_after_use(&env, tree)?;
        let listed = env
            .call_method(
                self.homes.homes,
                jni_str!("files"),
                &FILES,
                &[JValue::Object(&tree), JValue::from(self.is_chosen)],
            )
            .and_then(JValueOwned::l);
        let listed = freed_after_use(&env, listed)?;
        if listed.is_null() {
            return Err(io::ErrorKind::NotFound.into());
        }
        let listed = env.as_cast::<JObjectArray<'_, JString<'_>>>(&listed);
        let listed = cleared(&env, listed)?;
        let count = listed.len(&env);
        let count = cleared(&env, count)?;
        (0..count)
            .map(|index| {
                let name = listed.get_element(&mut env, index);
                let name = freed_after_use(&env, name)?;
                let text = name.try_to_string(&env);
                ListedFile::parse(&cleared(&env, text)?)
            })
            .collect()
    }

    fn no_longer_exists(&self) -> bool {
        self.call(jni_str!("noLongerExists"), &NO_LONGER_EXISTS, &[], flag)
            .unwrap_or(false)
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        let given = [Given::Text(name), Given::Bytes(bytes)];
        match self.call(jni_str!("put"), &PUT, &given, number)? {
            PUT_DONE => Ok(()),
            CANNOT_HOLD_BACKUPS => Err(io::ErrorKind::Unsupported.into()),
            _ => Err(io::Error::other(
                "the documents provider did not write the backup",
            )),
        }
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        let given = [Given::Text(name), Given::Number(limit)];
        self.call(jni_str!("read"), &READ, &given, |env, read| {
            let read = answered_object(env, read)?;
            let bytes = env.as_cast::<JByteArray<'_>>(&read);
            let bytes = env.convert_byte_array(&*cleared(env, bytes)?);
            cleared(env, bytes)
        })
    }

    fn contents(&self, name: &str, limit: u64) -> io::Result<Contents> {
        let given = [Given::Text(name), Given::Number(limit)];
        self.call(jni_str!("contents"), &CONTENTS, &given, |env, told| {
            let told = answered_object(env, told)?;
            let text = env.as_cast::<JString<'_>>(&told);
            let text = cleared(env, text)?.try_to_string(env);
            Contents::parse(&cleared(env, text)?)
        })
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        let given = [Given::Text(from), Given::Text(to)];
        let named = self.call(jni_str!("rename"), &RENAME, &given, |env, told| {
            let told = answered_object(env, told)?;
            let text = env.as_cast::<JString<'_>>(&told);
            let text = cleared(env, text)?.try_to_string(env);
            cleared(env, text)
        })?;
        match named {
            named if named == to => Ok(()),
            named if named.is_empty() => Err(io::ErrorKind::Unsupported.into()),
            named if named == from => Err(io::Error::other(
                "the documents provider did not rename the backup",
            )),
            named => Err(io::Error::other(NamedOtherwise(named))),
        }
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        if self.call(jni_str!("delete"), &DELETE, &[Given::Text(name)], flag)? {
            Ok(())
        } else {
            Err(io::Error::other(
                "the documents provider did not delete the file",
            ))
        }
    }

    fn delete_if_holds(&self, name: &str, contents: &Contents) -> io::Result<()> {
        let given = [
            Given::Text(name),
            Given::Number(contents.size),
            Given::Text(&contents.digest),
        ];
        if self.call(jni_str!("deleteIfHolds"), &DELETE_IF_HOLDS, &given, flag)? {
            Ok(())
        } else {
            Err(io::Error::other(
                "the documents provider did not delete the backup, or it holds something else by now",
            ))
        }
    }
}

/// What a Kotlin method is given besides the folder.
enum Given<'given> {
    Text(&'given str),
    Bytes(&'given [u8]),
    Number(u64),
}

/// The same once Java can take it.
enum Passed<'local> {
    Object(Auto<'local, JObject<'local>>),
    Number(jlong),
}

impl Given<'_> {
    fn pass<'local>(&self, env: &mut Env<'local>) -> io::Result<Passed<'local>> {
        let made = match self {
            Self::Text(text) => env.new_string(text).map(JObject::from),
            Self::Bytes(bytes) => env.byte_array_from_slice(bytes).map(JObject::from),
            Self::Number(number) => {
                let number = jlong::try_from(*number).map_err(io::Error::other)?;
                return Ok(Passed::Number(number));
            }
        };
        freed_after_use(env, made).map(Passed::Object)
    }
}

impl JniFolder<'_, '_, '_> {
    /// Calls a Kotlin method taking the tree, whether it was chosen for backups, and what is `given`, clearing any exception left pending so later calls still work.
    fn call<T>(
        &self,
        method: &JNIStr,
        signature: &MethodSignature<'_, '_>,
        given: &[Given<'_>],
        answer: impl for<'local> FnOnce(&mut Env<'local>, JValueOwned<'local>) -> io::Result<T>,
    ) -> io::Result<T> {
        let mut env = self.homes.env.borrow_mut();
        let tree = Given::Text(&self.tree).pass(&mut env)?;
        let given = given
            .iter()
            .map(|given| given.pass(&mut env))
            .collect::<io::Result<Vec<_>>>()?;
        let mut arguments: Vec<JValue<'_>> = std::iter::once(&tree)
            .chain(&given)
            .map(|passed| match passed {
                Passed::Object(object) => JValue::Object(object),
                Passed::Number(number) => JValue::Long(*number),
            })
            .collect();
        arguments.insert(1, JValue::from(self.is_chosen));
        let called = env.call_method(self.homes.homes, method, signature, &arguments);
        let called = cleared(&env, called)?;
        answer(&mut env, called)
    }
}

fn number(_env: &mut Env<'_>, answer: JValueOwned<'_>) -> io::Result<jint> {
    answer.i().map_err(io::Error::other)
}

fn flag(_env: &mut Env<'_>, answer: JValueOwned<'_>) -> io::Result<bool> {
    answer.z().map_err(io::Error::other)
}

/// The object a read answers, which is null when the documents provider did not read the file.
fn answered_object<'local>(
    env: &Env<'local>,
    answer: JValueOwned<'local>,
) -> io::Result<Auto<'local, JObject<'local>>> {
    let object = freed_after_use(env, answer.l())?;
    if object.is_null() {
        return Err(io::Error::other(
            "the documents provider did not read the backup",
        ));
    }
    Ok(object)
}

/// Any JNI call that fails can leave a Java exception pending, which must be cleared before the next call or the job's thread dies on return.
fn cleared<T>(env: &Env<'_>, called: jni::errors::Result<T>) -> io::Result<T> {
    called.map_err(|error| {
        if env.exception_check() {
            env.exception_clear();
        }
        io::Error::other(error)
    })
}

/// Android otherwise keeps every object made or returned here, a whole backup's bytes among them, until the job's one native call returns.
fn freed_after_use<'local, T: Into<JObject<'local>>>(
    env: &Env<'local>,
    made: jni::errors::Result<T>,
) -> io::Result<Auto<'local, T>> {
    Ok(cleared(env, made)?.auto())
}

fn text(env: &Env<'_>, text: &JString<'_>) -> Option<String> {
    cleared(env, text.try_to_string(env)).ok()
}

/// What `asked` answers, or nothing once it panicked: jni's own error policies would throw into Java instead.
fn answered<'local, T>(
    env: &mut EnvUnowned<'local>,
    asked: impl FnOnce(&mut Env<'local>) -> T,
) -> Option<T> {
    let outcome = env
        .with_env(|env| jni::errors::Result::Ok(asked(env)))
        .into_outcome();
    match outcome {
        Outcome::Ok(answer) => Some(answer),
        Outcome::Err(_) | Outcome::Panic(_) => None,
    }
}
