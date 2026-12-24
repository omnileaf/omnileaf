use std::{
    collections::HashMap,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
};

use omnileaf_db::catalog::{AndroidTree, RootId};
use tokio::task::spawn_blocking;

use crate::network_share::share_of_tree;

/// What Android says of a tree from one of its own providers at the moment it is asked.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TreeStanding {
    pub is_volume_mounted: bool,
    pub is_granted: bool,
}

/// Blocks until Android answers, and gives nothing when it can't.
pub type AskTreeStanding = Arc<dyn Fn(&AndroidTree) -> Option<TreeStanding> + Send + Sync>;

/// Asks after trees, and remembers for this run how each one stood when a scan last failed to read it, until an answer differs.
#[derive(Default)]
pub(crate) struct TreeStandings {
    ask: Option<AskTreeStanding>,
    at_failed_scans: Mutex<HashMap<RootId, Option<TreeStanding>>>,
}

pub(crate) struct AskedTree {
    pub(crate) standing: Option<TreeStanding>,
    pub(crate) stood_so_at_a_failed_scan: bool,
}

impl TreeStandings {
    pub(crate) fn asking_with(ask: AskTreeStanding) -> Self {
        Self {
            ask: Some(ask),
            at_failed_scans: Mutex::default(),
        }
    }

    pub(crate) async fn of(&self, root: RootId, tree: &AndroidTree) -> AskedTree {
        let standing = self.ask_after(tree).await;
        let mut at_failed_scans = self.at_failed_scans();
        let stood_so_at_a_failed_scan = at_failed_scans.get(&root) == Some(&standing);
        if !stood_so_at_a_failed_scan {
            at_failed_scans.remove(&root);
        }
        AskedTree {
            standing,
            stood_so_at_a_failed_scan,
        }
    }

    /// Says whether the scan leaves another cause to tell than every answer since the failed scan before it.
    pub(crate) async fn note_failed_scan(&self, root: RootId, tree: &AndroidTree) -> bool {
        if share_of_tree(tree).is_some() {
            return false;
        }
        let standing = self.ask_after(tree).await;
        self.at_failed_scans().insert(root, standing) != Some(standing)
    }

    pub(crate) fn forget_failed_scan(&self, root: RootId) {
        self.at_failed_scans().remove(&root);
    }

    async fn ask_after(&self, tree: &AndroidTree) -> Option<TreeStanding> {
        let (ask, tree) = (AskTreeStanding::clone(self.ask.as_ref()?), tree.clone());
        spawn_blocking(move || ask(&tree)).await.ok().flatten()
    }

    fn at_failed_scans(&self) -> MutexGuard<'_, HashMap<RootId, Option<TreeStanding>>> {
        self.at_failed_scans
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}
