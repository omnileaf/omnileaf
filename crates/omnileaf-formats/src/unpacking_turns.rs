use std::{
    collections::BTreeSet,
    sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError},
};

/// An unpacking may hold a dictionary of up to 256 MiB, so no more than two of them are ever held for served files, while a provider that falls silent holds up only its own.
const PROVIDERS_AT_ONCE: usize = 2;

pub(crate) static SERVED_UNPACKING: UnpackingTurns = UnpackingTurns {
    unpacking: Mutex::new(BTreeSet::new()),
    ended: Condvar::new(),
};

/// The providers of the solid archives being unpacked, one archive for each.
#[derive(Debug)]
pub(crate) struct UnpackingTurns {
    unpacking: Mutex<BTreeSet<Arc<str>>>,
    ended: Condvar,
}

#[derive(Debug)]
pub(crate) struct UnpackingTurn {
    turns: &'static UnpackingTurns,
    provider: Arc<str>,
}

impl UnpackingTurns {
    /// Waits until no other solid archive of `provider` is being unpacked, nor those of too many others.
    pub(crate) fn wait_for(&'static self, provider: &Arc<str>) -> UnpackingTurn {
        let mut unpacking = self
            .ended
            .wait_while(self.unpacking(), |unpacking| {
                unpacking.contains(provider) || unpacking.len() >= PROVIDERS_AT_ONCE
            })
            .unwrap_or_else(PoisonError::into_inner);
        unpacking.insert(Arc::clone(provider));
        UnpackingTurn {
            turns: self,
            provider: Arc::clone(provider),
        }
    }

    fn unpacking(&self) -> MutexGuard<'_, BTreeSet<Arc<str>>> {
        self.unpacking
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}

impl Drop for UnpackingTurn {
    fn drop(&mut self) {
        self.turns.unpacking().remove(&self.provider);
        self.turns.ended.notify_all();
    }
}
