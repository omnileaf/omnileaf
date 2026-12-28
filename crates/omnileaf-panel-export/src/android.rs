use std::{
    panic, ptr,
    sync::{Arc, OnceLock},
};

use jni::{
    Env, EnvUnowned, Outcome,
    objects::{JByteArray, JObject, JString},
    sys::{jboolean, jbyteArray},
};

use crate::{PanelPreviews, Preview};

static PREVIEWS: OnceLock<Arc<PanelPreviews>> = OnceLock::new();

/// Lets the Android side ask for these previews; until then every answer is that nothing may leave.
pub fn serve(previews: Arc<PanelPreviews>) {
    PREVIEWS.get_or_init(|| previews);
}

/// The approved bytes, or null once the preview was taken back.
#[expect(
    unsafe_code,
    reason = "the app calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativePanelPreviews_png<'local>(
    mut env: EnvUnowned<'local>,
    _previews: JObject<'local>,
    token: JString<'local>,
) -> jbyteArray {
    answered(&mut env, |env| {
        let preview = live(env, &token)?;
        let made = env.byte_array_from_slice(&preview.png);
        cleared(env, made)
    })
    .flatten()
    .map_or(ptr::null_mut(), JByteArray::into_raw)
}

#[expect(
    unsafe_code,
    reason = "the app calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativePanelPreviews_isLive<'local>(
    mut env: EnvUnowned<'local>,
    _previews: JObject<'local>,
    token: JString<'local>,
) -> jboolean {
    answered(&mut env, |env| live(env, &token).is_some()).unwrap_or(false)
}

#[expect(
    unsafe_code,
    reason = "the app calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativePanelPreviews_revoke<'local>(
    _env: EnvUnowned<'local>,
    _previews: JObject<'local>,
) {
    drop(panic::catch_unwind(|| {
        if let Some(previews) = PREVIEWS.get() {
            previews.revoke();
        }
    }));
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

fn live(env: &Env<'_>, token: &JString<'_>) -> Option<Arc<Preview>> {
    let read = token.try_to_string(env);
    let token = cleared(env, read)?;
    PREVIEWS.get()?.live(&token)
}

/// Any JNI call that fails can leave a Java exception pending, which must be cleared before the next call or the calling thread dies on return.
fn cleared<T>(env: &Env<'_>, called: jni::errors::Result<T>) -> Option<T> {
    if called.is_err() && env.exception_check() {
        env.exception_clear();
    }
    called.ok()
}
