use std::{
    cell::RefCell,
    fs::File,
    io,
    os::fd::{FromRawFd, OwnedFd, RawFd},
    panic::{self, AssertUnwindSafe},
    path::{Path, PathBuf},
};

use jni::{
    JNIEnv,
    objects::{JClass, JObject, JObjectArray, JString, JValue, JValueGen},
    sys::{jint, jlong},
};

use crate::{
    AutomaticBackups, BackupFolder, BackupRun, FailureKind, HomeFolders, Making, back_up_if_due,
};

const NAMES: &str = "(Ljava/lang/String;)[Ljava/lang/String;";
const CREATE: &str = "(Ljava/lang/String;Ljava/lang/String;)I";
const RENAME: &str = "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Z";
const DELETE: &str = "(Ljava/lang/String;Ljava/lang/String;)Z";

#[expect(
    unsafe_code,
    reason = "the job calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativeBackup_backUpIfDue<'local>(
    env: JNIEnv<'local>,
    _class: JClass<'local>,
    data_folder: JString<'local>,
    homes: JObject<'local>,
    made_at_ms: jlong,
    utc_offset_minutes: jint,
    device: JString<'local>,
) -> jint {
    let env = RefCell::new(env);
    let run = panic::catch_unwind(AssertUnwindSafe(|| {
        let (Some(data_folder), Some(device)) = (text(&env, &data_folder), text(&env, &device))
        else {
            return BackupRun::Failed(FailureKind::Unwritable);
        };
        let making = Making {
            app_version: env!("CARGO_PKG_VERSION").to_owned(),
            device,
            now_ms: made_at_ms,
            utc_offset_minutes: i16::try_from(utc_offset_minutes).unwrap_or_default(),
        };
        let homes = JniHomes {
            env: &env,
            homes: &homes,
        };
        back_up_if_due(
            &PathBuf::from(data_folder),
            &homes,
            &making,
            omnileaf_engine::try_take_backup_turn,
        )
    }));
    run.unwrap_or(BackupRun::Failed(FailureKind::Unwritable))
        .code()
}

/// The job's period in milliseconds, or 0 while automatic backups are off.
#[expect(
    unsafe_code,
    reason = "the job calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativeBackup_periodMs<'local>(
    env: JNIEnv<'local>,
    _class: JClass<'local>,
    data_folder: JString<'local>,
) -> jlong {
    let env = RefCell::new(env);
    panic::catch_unwind(AssertUnwindSafe(|| {
        let settings = text(&env, &data_folder)
            .map(|folder| AutomaticBackups::read(Path::new(&folder)))
            .unwrap_or_default();
        if settings.on {
            settings.every.period_ms()
        } else {
            0
        }
    }))
    .unwrap_or(0)
}

/// The Backups folders Kotlin reaches through Android's documents providers, by the home folder's tree address.
struct JniHomes<'env, 'local> {
    env: &'env RefCell<JNIEnv<'local>>,
    homes: &'env JObject<'local>,
}

struct JniFolder<'homes, 'env, 'local> {
    homes: &'homes JniHomes<'env, 'local>,
    tree: String,
}

impl HomeFolders for JniHomes<'_, '_> {
    fn backups_in(&self, tree: &str) -> Option<Box<dyn BackupFolder + '_>> {
        Some(Box::new(JniFolder {
            homes: self,
            tree: tree.to_owned(),
        }))
    }
}

impl BackupFolder for JniFolder<'_, '_, '_> {
    fn names(&self) -> io::Result<Vec<String>> {
        let mut env = self.homes.env.borrow_mut();
        let tree = env.new_string(&self.tree).map_err(io::Error::other)?;
        let listed = env
            .call_method(self.homes.homes, "names", NAMES, &[JValue::Object(&tree)])
            .and_then(JValueGen::l);
        let listed = cleared(&mut env, listed)?;
        if listed.is_null() {
            return Err(io::ErrorKind::NotFound.into());
        }
        let listed = JObjectArray::from(listed);
        let count = env.get_array_length(&listed).map_err(io::Error::other)?;
        (0..count)
            .map(|index| {
                let name = env
                    .get_object_array_element(&listed, index)
                    .map_err(io::Error::other)?;
                let name = env.auto_local(JString::from(name));
                env.get_string(&name)
                    .map(String::from)
                    .map_err(io::Error::other)
            })
            .collect()
    }

    fn create(&self, name: &str) -> io::Result<File> {
        let fd = self.call("create", CREATE, &[name], |value| value.i().map(Some))?;
        fd.and_then(adopt)
            .ok_or_else(|| io::ErrorKind::PermissionDenied.into())
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.succeeded("rename", RENAME, &[from, to])
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.succeeded("delete", DELETE, &[name])
    }
}

impl JniFolder<'_, '_, '_> {
    #[expect(
        clippy::redundant_closure_for_method_calls,
        reason = "the method path is tied to one lifetime of the answer, which the call's answer outlives"
    )]
    fn succeeded(&self, method: &str, signature: &str, names: &[&str]) -> io::Result<()> {
        let done = self.call(method, signature, names, |value| value.z())?;
        if done {
            Ok(())
        } else {
            Err(io::Error::other(format!(
                "the documents provider refused to {method}"
            )))
        }
    }

    /// Calls a Kotlin method taking the tree and `names`, clearing any exception it threw so later calls still work.
    fn call<T>(
        &self,
        method: &str,
        signature: &str,
        names: &[&str],
        answer: impl FnOnce(jni::objects::JValueOwned<'_>) -> jni::errors::Result<T>,
    ) -> io::Result<T> {
        let mut env = self.homes.env.borrow_mut();
        let mut texts = Vec::with_capacity(names.len() + 1);
        for text in std::iter::once(self.tree.as_str()).chain(names.iter().copied()) {
            texts.push(env.new_string(text).map_err(io::Error::other)?);
        }
        let arguments: Vec<JValue<'_, '_>> =
            texts.iter().map(|text| JValue::Object(text)).collect();
        let called = env
            .call_method(self.homes.homes, method, signature, &arguments)
            .and_then(answer);
        cleared(&mut env, called)
    }
}

fn cleared<T>(env: &mut JNIEnv<'_>, called: jni::errors::Result<T>) -> io::Result<T> {
    called.map_err(|error| {
        if matches!(error, jni::errors::Error::JavaException) {
            drop(env.exception_clear());
        }
        io::Error::other(error)
    })
}

fn text(env: &RefCell<JNIEnv<'_>>, text: &JString<'_>) -> Option<String> {
    env.borrow_mut().get_string(text).ok().map(String::from)
}

#[expect(
    unsafe_code,
    reason = "Kotlin hands a descriptor over as a bare number, which only an unsafe call can take ownership of"
)]
fn adopt(fd: RawFd) -> Option<File> {
    if fd < 0 {
        return None;
    }
    // SAFETY: `fd` is non-negative and came from `ParcelFileDescriptor.detachFd()` in this process, which gave up Kotlin's ownership of the open descriptor and never touches it again, so this `OwnedFd` is its only owner.
    Some(File::from(unsafe { OwnedFd::from_raw_fd(fd) }))
}
