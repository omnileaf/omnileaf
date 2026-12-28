use std::{
    fs::File,
    io,
    os::{
        fd::{AsRawFd, RawFd},
        unix::net::UnixStream,
    },
    sync::OnceLock,
};

use jni::{
    Env, EnvUnowned, JavaVM, jni_sig, jni_str,
    objects::{Global, JObject, JString, JValue},
    signature::MethodSignature,
    strings::JNIStr,
    vm::{AttachConfig, AttachmentExceptionPolicy},
};
use serde::{Serialize, de::DeserializeOwned};

use crate::{folder_reply::FolderReply, helper_reads::Helper};

const ANSWER: &JNIStr = jni_str!("answer");
const TWO_TEXTS_TO_TEXT: MethodSignature<'_, '_> =
    jni_sig!("(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;");
const REFERENCES_PER_CALL: usize = 8;

#[derive(Serialize)]
struct Served<'a> {
    app: &'a str,
    document: RawFd,
    answers: RawFd,
}

#[derive(Serialize)]
struct Dismissed<'a> {
    app: &'a str,
}

/// The Android side keeps the processes that read for this one, and takes copies of the descriptors it is told of.
#[derive(Debug)]
pub(crate) struct HelperProcesses;

impl Helper for HelperProcesses {
    fn serve(&self, app: &str, document: &File, answers: &UnixStream) -> io::Result<()> {
        let served = Served {
            app,
            document: document.as_raw_fd(),
            answers: answers.as_raw_fd(),
        };
        ask("serveDocument", &served)
    }

    fn dismiss(&self, app: &str) {
        drop(ask::<()>("dismissHelper", &Dismissed { app }));
    }
}

static SERVING: OnceLock<Serving> = OnceLock::new();

/// The Android side that answers folder calls on the thread that asks, which needs neither the main thread nor a screen.
struct Serving {
    vm: JavaVM,
    calls: Global<JObject<'static>>,
}

#[expect(
    unsafe_code,
    reason = "Android hands itself over through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub(crate) extern "system" fn Java_app_omnileaf_folderaccess_FolderCalls_serve<'local>(
    mut env: EnvUnowned<'local>,
    calls: JObject<'local>,
) {
    let served = env.with_env_no_catch(|env| {
        let (vm, calls) = (env.get_java_vm()?, env.new_global_ref(calls)?);
        SERVING.get_or_init(|| Serving { vm, calls });
        jni::errors::Result::Ok(())
    });
    drop(served.into_outcome());
}

pub(crate) fn ask<T: DeserializeOwned>(command: &str, request: &impl Serialize) -> io::Result<T> {
    let serving = SERVING
        .get()
        .ok_or_else(|| io::Error::other("nothing on the Android side answers folder calls"))?;
    let request = serde_json::to_string(request)?;
    let reply = serving.vm.attach_current_thread_with_config(
        || AttachConfig::new().exceptions_policy(AttachmentExceptionPolicy::Ignore),
        None,
        |env| {
            let reply = env.with_local_frame(REFERENCES_PER_CALL, |env| {
                answer_text(env, &serving.calls, command, &request)
            });
            if env.exception_check() {
                env.exception_clear();
            }
            reply
        },
    );
    serde_json::from_str::<FolderReply<T>>(&reply.map_err(io::Error::other)?)?.into_result()
}

fn answer_text(
    env: &mut Env<'_>,
    calls: &JObject<'_>,
    command: &str,
    request: &str,
) -> jni::errors::Result<String> {
    let command = env.new_string(command)?;
    let request = env.new_string(request)?;
    let arguments = [JValue::from(&command), JValue::from(&request)];
    let reply = env
        .call_method(calls, ANSWER, TWO_TEXTS_TO_TEXT, &arguments)?
        .l()?;
    env.cast_local::<JString<'_>>(reply)?.try_to_string(env)
}
