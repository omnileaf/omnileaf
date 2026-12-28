use std::{
    collections::HashMap,
    io,
    sync::{Arc, Mutex, PoisonError},
};

use crate::{describe_error, network_share::CloudApp};

/// Keeps what reads the files the device holds apart from what reads each cloud app's, since an app that falls silent holds up whatever reads from it.
pub(crate) struct PerApp<L> {
    device: Arc<L>,
    start: fn() -> io::Result<L>,
    apps: Mutex<HashMap<CloudApp, Arc<L>>>,
}

impl<L> PerApp<L> {
    pub(crate) fn new(device: L, start: fn() -> io::Result<L>) -> Self {
        Self {
            device: Arc::new(device),
            start,
            apps: Mutex::default(),
        }
    }

    /// The app's own, started with the first file asked for of it, or the device's when no more can be started.
    pub(crate) fn of(&self, app: Option<&CloudApp>) -> Arc<L> {
        let Some(app) = app else {
            return Arc::clone(&self.device);
        };
        let mut apps = self.apps.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(lanes) = apps.get(app) {
            return Arc::clone(lanes);
        }
        match (self.start)() {
            Ok(started) => {
                let started = Arc::new(started);
                apps.insert(app.clone(), Arc::clone(&started));
                started
            }
            Err(error) => {
                tracing::warn!(error = %describe_error(&error), "read a cloud app's files with the device's");
                Arc::clone(&self.device)
            }
        }
    }

    pub(crate) fn every(&self) -> Vec<Arc<L>> {
        let apps = self.apps.lock().unwrap_or_else(PoisonError::into_inner);
        std::iter::once(&self.device)
            .chain(apps.values())
            .map(Arc::clone)
            .collect()
    }
}
