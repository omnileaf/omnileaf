use std::{
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    path::{Path, PathBuf},
    sync::Arc,
};

use omnileaf_db::{
    Database,
    catalog::{
        BookIdentities, DigestFailure, FileToIdentify, RootId, identify_books, library_root,
    },
};
use omnileaf_formats::{FormatError, Limits, Storage, open_book_in};
use omnileaf_sync_proto::{ContentDigest, Fingerprint};
use tokio::task::spawn_blocking;

use crate::{LibraryError, scan_target::OpenRoot};

type Digests = HashMap<Asked, Result<ContentDigest, DigestFailure>>;

/// A file with the fingerprint it should have, since one file may be asked about for the book its row names and for the one it holds now.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Asked {
    root: RootId,
    location: PathBuf,
    fingerprint: Fingerprint,
}

/// Where the files a scan may digest live: the folders already open, and a way to open any other library folder.
#[derive(Clone)]
pub(crate) struct DigestPlaces {
    open: BTreeMap<RootId, (Arc<dyn Storage>, PathBuf)>,
    open_root: Option<OpenRoot>,
    gone: Arc<BTreeSet<(RootId, PathBuf)>>,
}

impl DigestPlaces {
    pub(crate) fn new(open_root: OpenRoot) -> Self {
        Self {
            open: BTreeMap::new(),
            open_root: Some(open_root),
            gone: Arc::default(),
        }
    }

    /// Digests only the files of this one folder, answering for every other file that it was not asked for.
    pub(crate) fn only(root: RootId, storage: Arc<dyn Storage>, folder: PathBuf) -> Self {
        Self {
            open: BTreeMap::from([(root, (storage, folder))]),
            open_root: None,
            gone: Arc::default(),
        }
    }

    fn may_digest(&self, root: RootId) -> bool {
        self.open_root.is_some() || self.open.contains_key(&root)
    }

    /// A file the scan found gone still holds its book until the scan ends, so a file moved there is filed as before without digesting either.
    #[must_use]
    pub(crate) fn without(mut self, root: RootId, gone: &[PathBuf]) -> Self {
        self.gone = Arc::new(
            gone.iter()
                .map(|location| (root, location.clone()))
                .collect(),
        );
        self
    }

    #[must_use]
    pub(crate) fn with(mut self, root: RootId, storage: Arc<dyn Storage>, folder: PathBuf) -> Self {
        self.open.insert(root, (storage, folder));
        self
    }

    async fn digest(
        &self,
        database: &Database,
        asked: HashSet<Asked>,
    ) -> Result<Digests, LibraryError> {
        let mut places = self.open.clone();
        let mut closed = BTreeSet::new();
        for root in asked
            .iter()
            .map(|asked| asked.root)
            .collect::<BTreeSet<_>>()
        {
            if places.contains_key(&root) {
                continue;
            }
            let stored = database
                .read(move |connection| library_root(connection, root))
                .await?;
            match self
                .open_root
                .as_ref()
                .and_then(|open_root| open_root(&stored.locator))
            {
                Some(place) => {
                    places.insert(root, place);
                }
                None => {
                    closed.insert(root);
                }
            }
        }
        Ok(spawn_blocking(move || {
            asked
                .into_iter()
                .map(|asked| {
                    let digest = match places.get(&asked.root) {
                        Some((storage, folder)) => content_digest(
                            storage,
                            &folder.join(&asked.location),
                            &asked.fingerprint,
                        ),
                        None => Err(DigestFailure::Unreachable),
                    };
                    (asked, digest)
                })
                .collect()
        })
        .await?)
    }
}

/// Works out which book each newly read file belongs to, digesting on this side of the catalog only the files the catalog asks about, so an ordinary scan reads it exactly once and hashes nothing.
pub(crate) async fn identify(
    database: &Database,
    places: &DigestPlaces,
    files: Vec<FileToIdentify>,
) -> Result<BookIdentities, LibraryError> {
    if files.is_empty() {
        return Ok(BookIdentities::default());
    }
    let files = Arc::new(files);
    let mut known: Arc<Digests> = Arc::default();
    loop {
        let (asking, answers) = (Arc::clone(&files), Arc::clone(&known));
        let gone = Arc::clone(&places.gone);
        let reachable = places.clone();
        let (identities, asked) = database
            .read(move |connection| {
                let mut asked = HashSet::new();
                let identities =
                    identify_books(connection, &asking, |root, location, fingerprint| {
                        if gone.contains(&(root, location.to_path_buf()))
                            || !reachable.may_digest(root)
                        {
                            return Err(DigestFailure::NotAsked);
                        }
                        let file = Asked {
                            root,
                            location: location.to_path_buf(),
                            fingerprint: *fingerprint,
                        };
                        answers.get(&file).copied().unwrap_or_else(|| {
                            asked.insert(file);
                            Err(DigestFailure::NotAsked)
                        })
                    })?;
                Ok((identities, asked))
            })
            .await?;
        if asked.is_empty() {
            return Ok(identities);
        }
        let learned = places.digest(database, asked).await?;
        Arc::make_mut(&mut known).extend(learned);
    }
}

/// Digests the pages of a file that still has the fingerprint, which is asked first, so a file holding another book by now costs no decoding.
fn content_digest(
    storage: &Arc<dyn Storage>,
    path: &Path,
    fingerprint: &Fingerprint,
) -> Result<ContentDigest, DigestFailure> {
    let failed = |error: FormatError| {
        let failure = digest_failure(&error);
        tracing::debug!(error = %error, ?failure, "keep a book's content undecided");
        failure
    };
    let mut book = open_book_in(Arc::clone(storage), path, &Limits::default()).map_err(failed)?;
    if book.fingerprint().map_err(failed)? != *fingerprint {
        return Err(DigestFailure::HoldsAnotherBook);
    }
    book.pages_digest().map_err(failed)
}

fn digest_failure(error: &FormatError) -> DigestFailure {
    match error {
        FormatError::Read { source, .. } if source.kind() == std::io::ErrorKind::NotFound => {
            DigestFailure::Unreachable
        }
        FormatError::Read { .. }
        | FormatError::DecoderOutOfMemory { .. }
        | FormatError::DecoderUnavailable { .. } => DigestFailure::Unreadable,
        FormatError::Corrupt { .. }
        | FormatError::CorruptSevenZip { .. }
        | FormatError::CorruptRar { .. }
        | FormatError::HeaderTooLarge { .. }
        | FormatError::DictionaryTooLarge { .. }
        | FormatError::TooMuchToSkip { .. }
        | FormatError::NameTooLong { .. }
        | FormatError::NoPages { .. }
        | FormatError::TooManyEntries { .. }
        | FormatError::PageTooLarge { .. }
        | FormatError::TooLargeInTotal { .. }
        | FormatError::SuspiciousCompression { .. }
        | FormatError::NoSuchPage { .. }
        | FormatError::ComicInfoTooLarge { .. }
        | FormatError::BadComicInfo { .. }
        | FormatError::Fingerprint { .. } => DigestFailure::Damaged,
        FormatError::Unsupported { .. }
        | FormatError::ArchiveNotSupportedYet { .. }
        | FormatError::Encrypted { .. }
        | FormatError::UnsupportedCompression { .. }
        | FormatError::UnsupportedEntry { .. }
        | FormatError::MultiVolume { .. } => DigestFailure::Unsupported,
    }
}
