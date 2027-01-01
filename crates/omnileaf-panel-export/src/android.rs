use std::{
    collections::HashMap,
    panic,
    sync::{
        Arc, LazyLock, Mutex, MutexGuard, OnceLock, PoisonError,
        atomic::{AtomicI64, Ordering},
    },
};

use jni::{
    Env, EnvUnowned, Outcome,
    objects::{JByteArray, JObject, JString},
    sys::{jboolean, jbyte, jint, jlong},
};

use crate::{PanelPreviews, Preview};

static PREVIEWS: OnceLock<Arc<PanelPreviews>> = OnceLock::new();
/// The pictures the Android side is still reading, which it can compare with what it wrote even after their preview was taken back.
static OPEN_PICTURES: LazyLock<Mutex<HashMap<jlong, Arc<Preview>>>> = LazyLock::new(Mutex::default);
static LAST_OPENED: AtomicI64 = AtomicI64::new(NOT_LIVE);
const NOT_LIVE: jlong = 0;

/// Lets the Android side ask for these previews; until then every answer is that nothing may leave.
pub fn serve(previews: Arc<PanelPreviews>) {
    PREVIEWS.get_or_init(|| previews);
}

/// Opens the approved picture and answers a number for it, or zero once the preview was taken back.
#[expect(
    unsafe_code,
    reason = "the app calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativePanelPreviews_openPicture<'local>(
    mut env: EnvUnowned<'local>,
    _previews: JObject<'local>,
    token: JString<'local>,
) -> jlong {
    answered(&mut env, |env| live(env, &token))
        .flatten()
        .map_or(NOT_LIVE, open)
}

#[expect(
    unsafe_code,
    reason = "the app calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativePanelPreviews_pictureSize<'local>(
    _env: EnvUnowned<'local>,
    _previews: JObject<'local>,
    picture: jlong,
) -> jint {
    opened(picture)
        .and_then(|preview| jint::try_from(preview.png.len()).ok())
        .unwrap_or(0)
}

/// Copies a piece of an opened picture into `buffer`, answering whether it could.
#[expect(
    unsafe_code,
    reason = "the app calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativePanelPreviews_copyPicture<'local>(
    mut env: EnvUnowned<'local>,
    _previews: JObject<'local>,
    picture: jlong,
    from: jint,
    buffer: JByteArray<'local>,
    offset: jint,
    length: jint,
) -> jboolean {
    answered(&mut env, |env| {
        let preview = opened(picture)?;
        let from = usize::try_from(from).ok()?;
        let end = from.checked_add(usize::try_from(length).ok()?)?;
        let piece: Vec<jbyte> = preview
            .png
            .get(from..end)?
            .iter()
            .map(|byte| byte.cast_signed())
            .collect();
        let copied = buffer.set_region(env, offset, &piece);
        cleared(env, copied)
    })
    .flatten()
    .is_some()
}

#[expect(
    unsafe_code,
    reason = "the app calls into Rust through a JNI symbol, which only an unmangled function provides"
)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_omnileaf_NativePanelPreviews_closePicture<'local>(
    _env: EnvUnowned<'local>,
    _previews: JObject<'local>,
    picture: jlong,
) {
    drop(open_pictures().remove(&picture));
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

fn open_pictures() -> MutexGuard<'static, HashMap<jlong, Arc<Preview>>> {
    OPEN_PICTURES.lock().unwrap_or_else(PoisonError::into_inner)
}

fn open(preview: Arc<Preview>) -> jlong {
    let picture = LAST_OPENED.fetch_add(1, Ordering::Relaxed) + 1;
    open_pictures().insert(picture, preview);
    picture
}

fn opened(picture: jlong) -> Option<Arc<Preview>> {
    open_pictures().get(&picture).map(Arc::clone)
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
