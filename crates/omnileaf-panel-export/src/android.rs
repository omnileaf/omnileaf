use std::{
    panic::{self, AssertUnwindSafe},
    ptr,
    sync::{Arc, OnceLock},
};

use jni::{
    JNIEnv,
    objects::{JByteArray, JObject, JString},
    sys::{JNI_FALSE, JNI_TRUE, jboolean, jbyteArray},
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
    mut env: JNIEnv<'local>,
    _previews: JObject<'local>,
    token: JString<'local>,
) -> jbyteArray {
    panic::catch_unwind(AssertUnwindSafe(|| {
        let preview = live(&mut env, &token)?;
        let made = env.byte_array_from_slice(&preview.png);
        cleared(&mut env, made)
    }))
    .unwrap_or_default()
    .map_or(ptr::null_mut(), JByteArray::into_raw)
}

#[expect(
    unsafe_code,
    reason = "the app calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativePanelPreviews_isLive<'local>(
    mut env: JNIEnv<'local>,
    _previews: JObject<'local>,
    token: JString<'local>,
) -> jboolean {
    let is_live = panic::catch_unwind(AssertUnwindSafe(|| live(&mut env, &token).is_some()));
    if is_live.unwrap_or(false) {
        JNI_TRUE
    } else {
        JNI_FALSE
    }
}

#[expect(
    unsafe_code,
    reason = "the app calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativePanelPreviews_revoke<'local>(
    _env: JNIEnv<'local>,
    _previews: JObject<'local>,
) {
    drop(panic::catch_unwind(|| {
        if let Some(previews) = PREVIEWS.get() {
            previews.revoke();
        }
    }));
}

fn live(env: &mut JNIEnv<'_>, token: &JString<'_>) -> Option<Arc<Preview>> {
    let read = env.get_string(token).map(String::from);
    let token = cleared(env, read)?;
    PREVIEWS.get()?.live(&token)
}

/// Any JNI call that fails can leave a Java exception pending, which must be cleared before the next call or the calling thread dies on return.
fn cleared<T>(env: &mut JNIEnv<'_>, called: jni::errors::Result<T>) -> Option<T> {
    if called.is_err() && env.exception_check().unwrap_or(true) {
        drop(env.exception_clear());
    }
    called.ok()
}
