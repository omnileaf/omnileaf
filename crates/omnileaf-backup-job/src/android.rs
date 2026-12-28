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
    AutomaticBackups, BackupFolder, BackupRun, EngineTurn, FOLDER_STEPS, FailureKind, FolderReply,
    FolderRequest, HomeFolders, ListedFile, Making, answer,
    automatic_runs::{back_up_if_due_telling, tell_follower},
    failing_since_ms, record_crash,
};

const FILES: MethodSignature<'_, '_> = jni_sig!("(Ljava/lang/String;Z)[Ljava/lang/String;");
const PUT: MethodSignature<'_, '_> = jni_sig!("(Ljava/lang/String;ZLjava/lang/String;[B)I");
const READ: MethodSignature<'_, '_> = jni_sig!("(Ljava/lang/String;ZLjava/lang/String;J)[B");
const RENAME: MethodSignature<'_, '_> =
    jni_sig!("(Ljava/lang/String;ZLjava/lang/String;Ljava/lang/String;)I");
const TOLD: MethodSignature<'_, '_> = jni_sig!("(II[I)V");
const REFERENCES_PER_TELLING: usize = 4;
const PUT_DONE: jint = 0;
const CANNOT_HOLD_BACKUPS: jint = -2;
const RENAMED: jint = 0;
const RENAME_REFUSED: jint = 2;
const NO_LONGER_EXISTS: MethodSignature<'_, '_> = jni_sig!("(Ljava/lang/String;Z)Z");
const DELETE: MethodSignature<'_, '_> = jni_sig!("(Ljava/lang/String;ZLjava/lang/String;)Z");
const DELETE_IF_HOLDS: MethodSignature<'_, '_> =
    jni_sig!("(Ljava/lang/String;ZLjava/lang/String;[B)Z");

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
        match self.call_with_bytes(jni_str!("put"), &PUT, (name, bytes), number)? {
            PUT_DONE => Ok(()),
            CANNOT_HOLD_BACKUPS => Err(io::ErrorKind::Unsupported.into()),
            _ => Err(io::Error::other(
                "the documents provider did not write the backup",
            )),
        }
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        let limit = jlong::try_from(limit).map_err(io::Error::other)?;
        let mut env = self.homes.env.borrow_mut();
        let tree = env.new_string(&self.tree);
        let tree = freed_after_use(&env, tree)?;
        let name = env.new_string(name);
        let name = freed_after_use(&env, name)?;
        let read = env
            .call_method(
                self.homes.homes,
                jni_str!("read"),
                &READ,
                &[
                    JValue::Object(&tree),
                    JValue::from(self.is_chosen),
                    JValue::Object(&name),
                    JValue::Long(limit),
                ],
            )
            .and_then(JValueOwned::l);
        let read = freed_after_use(&env, read)?;
        if read.is_null() {
            return Err(io::Error::other(
                "the documents provider did not read the backup",
            ));
        }
        let read = env.as_cast::<JByteArray<'_>>(&read);
        let read = cleared(&env, read)?;
        let bytes = env.convert_byte_array(&*read);
        cleared(&env, bytes)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        match self.call(jni_str!("rename"), &RENAME, &[from, to], number)? {
            RENAMED => Ok(()),
            RENAME_REFUSED => Err(io::ErrorKind::Unsupported.into()),
            _ => Err(io::Error::other(
                "the documents provider did not rename the backup",
            )),
        }
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        if self.call(jni_str!("delete"), &DELETE, &[name], flag)? {
            Ok(())
        } else {
            Err(io::Error::other(
                "the documents provider did not delete the file",
            ))
        }
    }

    fn delete_if_holds(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        if self.call_with_bytes(
            jni_str!("deleteIfHolds"),
            &DELETE_IF_HOLDS,
            (name, bytes),
            flag,
        )? {
            Ok(())
        } else {
            Err(io::Error::other(
                "the documents provider did not delete the backup, or it holds something else by now",
            ))
        }
    }
}

impl JniFolder<'_, '_, '_> {
    /// Calls a Kotlin method taking the tree, whether it was chosen for backups, and `names`, clearing any exception left pending so later calls still work.
    fn call<T>(
        &self,
        method: &JNIStr,
        signature: &MethodSignature<'_, '_>,
        names: &[&str],
        answer: impl FnOnce(JValueOwned<'_>) -> jni::errors::Result<T>,
    ) -> io::Result<T> {
        let mut env = self.homes.env.borrow_mut();
        let mut texts = Vec::with_capacity(names.len() + 1);
        for text in std::iter::once(self.tree.as_str()).chain(names.iter().copied()) {
            let made = env.new_string(text);
            texts.push(freed_after_use(&env, made)?);
        }
        let mut arguments: Vec<JValue<'_>> =
            texts.iter().map(|text| JValue::Object(text)).collect();
        arguments.insert(1, JValue::from(self.is_chosen));
        let called = env
            .call_method(self.homes.homes, method, signature, &arguments)
            .and_then(answer);
        cleared(&env, called)
    }

    /// Calls a Kotlin method taking the tree, whether it was chosen for backups, a file's name and its bytes.
    fn call_with_bytes<T>(
        &self,
        method: &JNIStr,
        signature: &MethodSignature<'_, '_>,
        (name, bytes): (&str, &[u8]),
        answer: impl FnOnce(JValueOwned<'_>) -> jni::errors::Result<T>,
    ) -> io::Result<T> {
        let mut env = self.homes.env.borrow_mut();
        let tree = env.new_string(&self.tree);
        let tree = freed_after_use(&env, tree)?;
        let name = env.new_string(name);
        let name = freed_after_use(&env, name)?;
        let bytes = env.byte_array_from_slice(bytes);
        let bytes = freed_after_use(&env, bytes)?;
        let called = env
            .call_method(
                self.homes.homes,
                method,
                signature,
                &[
                    JValue::Object(&tree),
                    JValue::from(self.is_chosen),
                    JValue::Object(&name),
                    JValue::Object(&bytes),
                ],
            )
            .and_then(answer);
        cleared(&env, called)
    }
}

fn number(answer: JValueOwned<'_>) -> jni::errors::Result<jint> {
    answer.i()
}

fn flag(answer: JValueOwned<'_>) -> jni::errors::Result<bool> {
    answer.z()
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
