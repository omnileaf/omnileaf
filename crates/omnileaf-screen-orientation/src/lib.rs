#[cfg(target_os = "ios")]
mod ios;
mod orientation;

#[cfg(target_os = "ios")]
pub use ios::{Screen, init};
pub use orientation::ScreenOrientation;
