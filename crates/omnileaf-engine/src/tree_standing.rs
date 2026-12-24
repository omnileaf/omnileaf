use std::sync::Arc;

use omnileaf_db::catalog::AndroidTree;

/// What Android says of a tree from one of its own providers at the moment it is asked.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TreeStanding {
    pub is_volume_mounted: bool,
    pub is_granted: bool,
}

/// Blocks until Android answers, and gives nothing when it can't.
pub type AskTreeStanding = Arc<dyn Fn(&AndroidTree) -> Option<TreeStanding> + Send + Sync>;
