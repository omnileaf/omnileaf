use std::{
    collections::{HashMap, HashSet},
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
    /// Is false only once the tree's provider said that it holds no such folder.
    pub is_there: bool,
}

impl TreeStanding {
    const HELD: Self = Self {
        is_volume_mounted: true,
        is_granted: true,
        is_there: true,
    };
}

/// Blocks until Android answers, and gives nothing when it can't.
pub type AskTreeStanding = Arc<dyn Fn(&AndroidTree) -> Option<TreeStanding> + Send + Sync>;

/// Asks after trees, and remembers for this run how each one stood when a scan last failed to read it, until an answer differs.
#[derive(Default)]
pub(crate) struct TreeStandings {
    ask: Option<AskTreeStanding>,
    seen: Mutex<SeenOfTrees>,
}

#[derive(Default)]
struct SeenOfTrees {
    at_failed_scans: HashMap<RootId, Option<TreeStanding>>,
    named_waiting: HashSet<RootId>,
    being_read: Vec<RootId>,
}

impl SeenOfTrees {
    fn forget(&mut self, root: RootId) {
        self.named_waiting.remove(&root);
        self.at_failed_scans.remove(&root);
    }
}

pub(crate) struct AskedTree {
    pub(crate) standing: Option<TreeStanding>,
    pub(crate) stood_so_at_a_failed_scan: bool,
}

impl AskedTree {
    /// Says that nothing Android tells keeps the tree from being read, and no scan has failed to read it so.
    pub(crate) fn is_waiting(&self) -> bool {
        self.standing == Some(TreeStanding::HELD) && !self.stood_so_at_a_failed_scan
    }
}

/// Keeps a folder from being named as waiting while its rescan runs or waits its turn.
pub(crate) struct BeingRead<'a> {
    standings: &'a TreeStandings,
    root: RootId,
}

impl Drop for BeingRead<'_> {
    fn drop(&mut self) {
        let mut seen = self.standings.seen();
        if let Some(at) = seen.being_read.iter().position(|root| *root == self.root) {
            seen.being_read.swap_remove(at);
        }
    }
}

impl TreeStandings {
    pub(crate) fn asking_with(ask: AskTreeStanding) -> Self {
        Self {
            ask: Some(ask),
            seen: Mutex::default(),
        }
    }

    pub(crate) fn reading(&self, root: RootId) -> BeingRead<'_> {
        self.seen().being_read.push(root);
        BeingRead {
            standings: self,
            root,
        }
    }

    pub(crate) async fn of(&self, root: RootId, tree: &AndroidTree) -> AskedTree {
        let standing = self.ask_after(tree).await;
        let mut seen = self.seen();
        let stood_so_at_a_failed_scan = seen.at_failed_scans.get(&root) == Some(&standing);
        if !stood_so_at_a_failed_scan {
            seen.at_failed_scans.remove(&root);
        }
        if standing != Some(TreeStanding::HELD) {
            seen.named_waiting.remove(&root);
        }
        AskedTree {
            standing,
            stood_so_at_a_failed_scan,
        }
    }

    /// Says once that a tree waits to be read, until a scan of it ends or Android tells of a cause.
    pub(crate) async fn name_waiting(&self, root: RootId, tree: &AndroidTree) -> bool {
        let is_waiting = self.of(root, tree).await.is_waiting();
        let mut seen = self.seen();
        is_waiting && !seen.being_read.contains(&root) && seen.named_waiting.insert(root)
    }

    /// Leaves out a tree from another provider, which no failed scan is remembered of.
    pub(crate) async fn before_scan(&self, tree: &AndroidTree) -> Option<TreeStanding> {
        if share_of_tree(tree).is_some() {
            return None;
        }
        self.ask_after(tree).await
    }

    /// Remembers how the tree stood only if that was the same before and after the scan, and says whether another cause may now be told than after the failed scan before it.
    pub(crate) async fn note_failed_scan(
        &self,
        root: RootId,
        tree: &AndroidTree,
        before: Option<TreeStanding>,
    ) -> bool {
        if share_of_tree(tree).is_some() {
            return false;
        }
        let standing = self.ask_after(tree).await;
        let mut seen = self.seen();
        seen.named_waiting.remove(&root);
        if standing != before {
            seen.at_failed_scans.remove(&root);
            return true;
        }
        seen.at_failed_scans.insert(root, standing) != Some(standing)
    }

    pub(crate) fn forget_failed_scan(&self, root: RootId) {
        self.seen().forget(root);
    }

    async fn ask_after(&self, tree: &AndroidTree) -> Option<TreeStanding> {
        let (ask, tree) = (AskTreeStanding::clone(self.ask.as_ref()?), tree.clone());
        spawn_blocking(move || ask(&tree)).await.ok().flatten()
    }

    fn seen(&self) -> MutexGuard<'_, SeenOfTrees> {
        self.seen.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
