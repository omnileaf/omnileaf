use std::{
    collections::BTreeMap,
    error::Error,
    ffi::OsStr,
    fmt,
    fs::File,
    io,
    path::{Component, Path, PathBuf},
    sync::{Mutex, MutexGuard, PoisonError},
    time::{Duration, SystemTime},
};

use omnileaf_engine::{AndroidTree, TreeUri};
use omnileaf_formats::{
    Details, Entry, EntryKind, FileVersion, RefusedRead, Storage, StoredFile,
    is_fingerprinted_image,
};

use crate::{helper_reads::ProviderFiles, listings::Listings, streamed_copy::StreamedCopies};

const LISTED_DOCUMENTS_KEPT: usize = 20_000;

/// A documents provider's view of the folders and files under the trees it granted.
pub trait Documents: fmt::Debug + Send + Sync {
    fn children(&self, tree: &TreeUri, folder: Option<&DocumentId>) -> io::Result<Vec<Document>>;
    /// The document as the provider describes it now, asked of it alone.
    fn describe(&self, tree: &TreeUri, document: &DocumentId) -> io::Result<Document>;
    fn open(&self, tree: &TreeUri, document: &DocumentId) -> io::Result<File>;
    fn delete(&self, tree: &TreeUri, document: &DocumentId) -> io::Result<()>;
    /// Also names the folders from below the tree's top down to the folder, then the folder, or nothing when the provider can't tell.
    fn children_placed(
        &self,
        tree: &TreeUri,
        folder: &DocumentId,
    ) -> io::Result<(Vec<Document>, Option<Vec<String>>)>;
    /// Also names the folders from below the tree's top down to the document, then the document, or nothing when the provider can't tell.
    fn open_placed(
        &self,
        tree: &TreeUri,
        document: &DocumentId,
    ) -> io::Result<(File, Option<Vec<String>>)>;
}

/// The provider's own name for a document, meaningful only to the provider.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DocumentId(String);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Document {
    pub id: DocumentId,
    pub name: String,
    pub is_folder: bool,
    pub size: Option<u64>,
    pub modified_ms: Option<i64>,
}

/// Tells a document that took too long to open or to arrive from a folder that took too long to list.
#[derive(Debug)]
struct SlowToOpen(io::Error);

#[derive(Debug)]
pub struct DocumentTree<D> {
    documents: D,
    tree: TreeUri,
    root: PathBuf,
    copies: StreamedCopies,
    listings: Mutex<Listings>,
    checks_places: bool,
}

impl SlowToOpen {
    fn marking(error: io::Error) -> io::Error {
        if error.kind() == io::ErrorKind::TimedOut && !RefusedRead::caused(&error) {
            io::Error::new(io::ErrorKind::TimedOut, Self(error))
        } else {
            error
        }
    }

    fn caused(error: &io::Error) -> bool {
        error
            .get_ref()
            .is_some_and(<dyn Error + Send + Sync>::is::<Self>)
    }
}

impl fmt::Display for SlowToOpen {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}

impl Error for SlowToOpen {}

impl DocumentId {
    #[must_use]
    pub fn new(id: String) -> Self {
        Self(id)
    }

    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl Document {
    fn modified(&self) -> Option<SystemTime> {
        let ms = self.modified_ms?;
        let since_epoch = Duration::from_millis(ms.unsigned_abs());
        if ms < 0 {
            SystemTime::UNIX_EPOCH.checked_sub(since_epoch)
        } else {
            SystemTime::UNIX_EPOCH.checked_add(since_epoch)
        }
    }

    /// What the provider itself says of the document, or nothing while it leaves out the date or a file's size.
    fn details(&self) -> Option<Details> {
        let modified = Some(self.modified()?);
        Some(if self.is_folder {
            Details::Folder { modified }
        } else {
            Details::File {
                size: self.size?,
                modified,
            }
        })
    }
}

impl<D: Documents> DocumentTree<D> {
    /// Copies a document the provider can only stream into `copies`, unlinking the copy as soon as it is made.
    pub fn new(documents: D, tree: &AndroidTree, copies: PathBuf) -> Self {
        Self {
            documents,
            tree: tree.uri().clone(),
            root: PathBuf::from(tree.name()),
            copies: StreamedCopies::new(ProviderFiles::of(tree.uri().as_str()), copies),
            listings: Mutex::new(Listings::with_room(LISTED_DOCUMENTS_KEPT)),
            checks_places: false,
        }
    }

    #[cfg(test)]
    fn with_listing_room(self, room: usize) -> Self {
        Self {
            listings: Mutex::new(Listings::with_room(room)),
            ..self
        }
    }

    /// Keeps listings across many opens, so a provider whose ids outlive a rename could hand over another file than the one a name now means.
    pub fn kept(documents: D, tree: &AndroidTree, copies: PathBuf) -> Self {
        Self {
            checks_places: true,
            ..Self::new(documents, tree, copies)
        }
    }

    pub fn folder_id_in_tree(&self, folder: &Path) -> io::Result<Option<DocumentId>> {
        let Some((parent, name)) = split(folder) else {
            return Ok(None);
        };
        let document = self.find(parent, name)?;
        if document.is_folder {
            Ok(Some(document.id))
        } else {
            Err(io::ErrorKind::NotADirectory.into())
        }
    }

    fn ask<T>(&self, question: impl FnOnce(&D) -> T) -> T {
        self.copies.questions().ask(|| question(&self.documents))
    }

    fn inside<'a>(&self, path: &'a Path) -> io::Result<&'a Path> {
        path.strip_prefix(&self.root)
            .ok()
            .filter(|inside| {
                inside
                    .components()
                    .all(|part| matches!(part, Component::Normal(_)))
            })
            .ok_or_else(|| io::ErrorKind::NotFound.into())
    }

    fn file(&self, path: &Path) -> io::Result<Document> {
        let (folder, name) =
            split(self.inside(path)?).ok_or(io::Error::from(io::ErrorKind::IsADirectory))?;
        let document = self.find(folder, name)?;
        if document.is_folder {
            return Err(io::ErrorKind::IsADirectory.into());
        }
        Ok(document)
    }

    fn find(&self, folder: &Path, name: &OsStr) -> io::Result<Document> {
        let cached = self
            .listings()
            .get(folder)
            .map(|listing| named(listing, name));
        cached.unwrap_or_else(|| named(&self.list(folder)?, name))
    }

    fn list(&self, folder: &Path) -> io::Result<Vec<Document>> {
        let id = match split(folder) {
            None => None,
            Some((parent, name)) => {
                let document = self.find(parent, name)?;
                if !document.is_folder {
                    return Err(io::ErrorKind::NotADirectory.into());
                }
                Some(document.id)
            }
        };
        let documents = self.ask(|asked| asked.children(&self.tree, id.as_ref()))?;
        self.remember(folder, documents.clone());
        Ok(documents)
    }

    fn listing(&self, folder: &Path) -> io::Result<Vec<Document>> {
        let cached = self.listings().get(folder).map(<[Document]>::to_vec);
        cached.map_or_else(|| self.list(folder), Ok)
    }

    fn remember(&self, folder: &Path, documents: Vec<Document>) {
        self.listings().insert(folder.to_path_buf(), documents);
    }

    fn listings(&self) -> MutexGuard<'_, Listings> {
        self.listings.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Dates a folder the provider leaves undated by its newest document, since a folder of pages changes with them.
    fn folder_details(&self, folder: &Path, listed: Option<SystemTime>) -> io::Result<Details> {
        let modified = match listed {
            Some(modified) => Some(modified),
            None => self
                .listing(folder)?
                .iter()
                .filter_map(Document::modified)
                .max(),
        };
        Ok(Details::Folder { modified })
    }

    fn kind_of(&self, document: &Document, is_named_once: bool) -> EntryKind {
        if !is_named_once || !is_one_name(&document.name) {
            return EntryKind::Unreadable(io::ErrorKind::InvalidData);
        }
        if document.is_folder {
            return EntryKind::Folder;
        }
        match self.size_of(document) {
            Ok(size) => EntryKind::File { size },
            Err(error) => EntryKind::Unreadable(error.kind()),
        }
    }

    /// Opens an image the provider gives no size for, since its folder is told from another by it, and leaves any other file at no bytes.
    fn size_of(&self, document: &Document) -> io::Result<u64> {
        match document.size {
            Some(size) => Ok(size),
            None if is_fingerprinted_image(&document.name) => {
                Ok(self.open_document(document)?.size()?)
            }
            None => Ok(0),
        }
    }

    /// Answers from the folders listed before and lists them again once when that answer fails, since the provider's folders may have changed since, but not when opening the document took too long or was refused, which a second try would only double.
    fn through_listings<T>(&self, path: &Path, reach: impl Fn() -> io::Result<T>) -> io::Result<T> {
        let listed = self.listed_folders_on(path);
        match reach() {
            Err(error)
                if !SlowToOpen::caused(&error)
                    && !RefusedRead::caused(&error)
                    && !listed.is_empty() =>
            {
                self.forget(&listed);
                reach()
            }
            reached => reached,
        }
    }

    fn listed_folders_on(&self, path: &Path) -> Vec<PathBuf> {
        let Ok(inside) = self.inside(path) else {
            return Vec::new();
        };
        let listings = self.listings();
        inside
            .ancestors()
            .filter(|folder| listings.contains(folder))
            .map(Path::to_path_buf)
            .collect()
    }

    /// Lists again when the folder comes back empty, since a provider may answer so for a file that took its place, and every time for a folder the provider can reach by two paths but traces to the other one.
    fn list_placed(&self, folder: &Path) -> io::Result<Vec<Document>> {
        let inside = self.inside(folder)?;
        let Some((parent, name)) = split(inside) else {
            return self.list(inside);
        };
        if !self.checks_places || self.listed_folders_on(folder).is_empty() {
            return self.list(inside);
        }
        let document = self.find(parent, name)?;
        if !document.is_folder {
            return Err(io::ErrorKind::NotADirectory.into());
        }
        match self.ask(|asked| asked.children_placed(&self.tree, &document.id)) {
            Ok((documents, Some(place))) if place == names_of(inside) && !documents.is_empty() => {
                self.remember(inside, documents.clone());
                Ok(documents)
            }
            _ => {
                self.forget(&self.listed_folders_on(folder));
                self.list(inside)
            }
        }
    }

    /// A document the provider can reach by two paths traces to only one of them, so opening it by the other lists its folders again every time.
    fn open_placed(&self, path: &Path) -> io::Result<File> {
        let was_listed = !self.listed_folders_on(path).is_empty();
        let document = self.file(path)?;
        if !self.checks_places || !was_listed {
            return self.open_listed(&document);
        }
        let names = names_of(self.inside(path)?);
        match self.ask(|asked| asked.open_placed(&self.tree, &document.id)) {
            Ok((file, Some(place))) if place == names => Ok(file),
            _ => {
                self.forget(&self.listed_folders_on(path));
                self.open_listed(&self.file(path)?)
            }
        }
    }

    fn forget(&self, folders: &[PathBuf]) {
        let mut listings = self.listings();
        for folder in folders {
            listings.remove(folder);
        }
    }

    fn listed_details(&self, path: &Path) -> io::Result<Details> {
        let inside = self.inside(path)?;
        let Some((folder, name)) = split(inside) else {
            return self.folder_details(inside, None);
        };
        let document = self.find(folder, name)?;
        if document.is_folder {
            return self.folder_details(inside, document.modified());
        }
        if let Some(details) = document.details() {
            return Ok(details);
        }
        self.open_document(&document)?.details()
    }

    fn described_details(&self, path: &Path) -> io::Result<Option<Details>> {
        let Some((folder, name)) = split(self.inside(path)?) else {
            return Ok(None);
        };
        let kept = self
            .listings()
            .get(folder)
            .map(|listing| named(listing, name));
        let Some(Ok(kept)) = kept else {
            return Ok(None);
        };
        let now = self.ask(|asked| asked.describe(&self.tree, &kept.id))?;
        if now.name != kept.name {
            return Err(io::ErrorKind::NotFound.into());
        }
        let details = now.details();
        self.listings().replace(folder, now);
        Ok(details)
    }

    fn open_document(&self, document: &Document) -> io::Result<StoredFile> {
        self.seekable(self.open_listed(document)?)
    }

    fn open_listed(&self, document: &Document) -> io::Result<File> {
        self.ask(|asked| asked.open(&self.tree, &document.id))
            .map_err(SlowToOpen::marking)
    }

    fn seekable(&self, file: File) -> io::Result<StoredFile> {
        self.copies.seekable(file).map_err(SlowToOpen::marking)
    }
}

impl<D: Documents> Storage for DocumentTree<D> {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        let documents = self.through_listings(folder, || self.list_placed(folder))?;
        let mut times_named: BTreeMap<&str, usize> = BTreeMap::new();
        for document in &documents {
            *times_named.entry(&document.name).or_default() += 1;
        }
        Ok(documents
            .iter()
            .map(|document| Entry {
                name: document.name.clone().into(),
                kind: self.kind_of(
                    document,
                    times_named.get(document.name.as_str()) == Some(&1),
                ),
            })
            .collect())
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        self.through_listings(path, || self.listed_details(path))
    }

    fn details_now(&self, path: &Path) -> io::Result<Option<Details>> {
        self.described_details(path)
    }

    fn tells_details(&self, path: &Path) -> bool {
        let Ok(Some((folder, name))) = self.inside(path).map(split) else {
            return true;
        };
        !self
            .find(folder, name)
            .is_ok_and(|document| !document.is_folder && document.details().is_none())
    }

    fn silent_for(&self) -> Option<Duration> {
        self.copies.questions().silent_for()
    }

    fn refuses_reads(&self) -> bool {
        self.copies.refuses_reads()
    }

    fn file_version(&self, path: &Path) -> io::Result<Option<FileVersion>> {
        self.through_listings(path, || {
            let file = self.open_placed(path)?;
            self.copies.version(&file)
        })
    }

    fn open(&self, file: &Path) -> io::Result<StoredFile> {
        self.through_listings(file, || self.seekable(self.open_placed(file)?))
    }

    /// Asks the provider itself, whatever it listed before, and opens none of the documents it leaves without a size.
    fn still_answers(&self, folder: &Path) -> bool {
        self.inside(folder)
            .and_then(|inside| self.list(inside))
            .is_ok()
    }

    fn remove(&self, file: &Path) -> io::Result<()> {
        if self.checks_places {
            self.forget(&self.listed_folders_on(file));
        }
        let document = self.file(file)?;
        let deleted = self.ask(|asked| asked.delete(&self.tree, &document.id));
        self.listings().clear();
        deleted
    }
}

fn names_of(inside: &Path) -> Vec<String> {
    inside
        .components()
        .map(|part| part.as_os_str().to_string_lossy().into_owned())
        .collect()
}

fn split(path: &Path) -> Option<(&Path, &OsStr)> {
    Some((path.parent()?, path.file_name()?))
}

fn named(listing: &[Document], name: &OsStr) -> io::Result<Document> {
    let mut matching = listing
        .iter()
        .filter(|document| OsStr::new(&document.name) == name);
    match (matching.next(), matching.next()) {
        (Some(document), None) => Ok(document.clone()),
        (None, _) => Err(io::ErrorKind::NotFound.into()),
        (Some(_), Some(_)) => Err(io::ErrorKind::InvalidData.into()),
    }
}

fn is_one_name(name: &str) -> bool {
    let mut parts = Path::new(name).components();
    matches!(
        (parts.next(), parts.next()),
        (Some(Component::Normal(part)), None) if part == name
    )
}

#[cfg(all(test, target_os = "linux"))]
#[expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "each test opens its own library in a scratch folder, so a failed set-up should stop the test"
)]
mod refused_scan_tests;

#[cfg(test)]
mod cover_page_tests;

#[cfg(test)]
mod tests {
    use std::{
        fs,
        io::{Read, Write},
        sync::{
            Arc,
            atomic::{AtomicBool, AtomicUsize, Ordering},
        },
        thread,
    };

    #[cfg(unix)]
    use std::io::{Seek, SeekFrom};

    use omnileaf_engine::{
        BookId, Library, LibraryListing, PageCrop, ReadyBookRequest, ReadyCause, ResourceRouter,
        RootLocator, SeriesBookListing, SystemClock,
    };
    use omnileaf_formats::{Limits, open_book_in};
    use omnileaf_testkit::{
        ArchiveEntry, Compression, GENEROUS_WAIT, PageShape, ScratchFolder, cbz, page_png,
        wait_until, write_sample_library,
    };

    use super::*;
    #[cfg(target_os = "linux")]
    use crate::helper_reads::tests::ThreadHelper;

    const TREE_NAME: &str = "Comics";
    const PROVIDER: &str = "content://documents.test/tree/primary%3AComics";
    const BOOK: &[u8] = b"book";

    struct FakeDocuments {
        folder: ScratchFolder,
        paths: Mutex<Vec<(PathBuf, usize)>>,
        replacements: Mutex<BTreeMap<PathBuf, usize>>,
        served_names: Mutex<BTreeMap<String, String>>,
        failure: Mutex<Option<io::ErrorKind>>,
        listings: AtomicUsize,
        opens: AtomicUsize,
        descriptions: AtomicUsize,
        is_streaming: AtomicBool,
        hides_stamps: AtomicBool,
        slow_listings: AtomicUsize,
        open_failure: Mutex<Option<io::ErrorKind>>,
        delete_failure: Mutex<Option<io::ErrorKind>>,
        deletes: AtomicUsize,
        places: AtomicUsize,
        cannot_place: AtomicBool,
        opened: Mutex<Vec<PathBuf>>,
    }

    impl FakeDocuments {
        fn new() -> Arc<Self> {
            Arc::new(Self {
                folder: ScratchFolder::new(TREE_NAME),
                paths: Mutex::default(),
                replacements: Mutex::default(),
                served_names: Mutex::default(),
                failure: Mutex::default(),
                listings: AtomicUsize::new(0),
                opens: AtomicUsize::new(0),
                descriptions: AtomicUsize::new(0),
                is_streaming: AtomicBool::new(false),
                hides_stamps: AtomicBool::new(false),
                slow_listings: AtomicUsize::new(0),
                open_failure: Mutex::default(),
                delete_failure: Mutex::default(),
                deletes: AtomicUsize::new(0),
                places: AtomicUsize::new(0),
                cannot_place: AtomicBool::new(false),
                opened: Mutex::default(),
            })
        }

        fn time_out_on_the_next_listing(&self) {
            self.slow_listings.store(1, Ordering::SeqCst);
        }

        fn refuse_opens_with(&self, kind: io::ErrorKind) {
            *self.open_failure.lock().unwrap() = Some(kind);
        }

        fn refuse_deletes_with(&self, kind: io::ErrorKind) {
            *self.delete_failure.lock().unwrap() = Some(kind);
        }

        fn serve_as(&self, name: &str, served: &str) {
            self.served_names
                .lock()
                .unwrap()
                .insert(name.to_owned(), served.to_owned());
        }

        fn fail_with(&self, kind: io::ErrorKind) {
            *self.failure.lock().unwrap() = Some(kind);
        }

        fn replace(&self, name: &str, bytes: &[u8]) {
            let path = self.folder.write(name, bytes);
            *self.replacements.lock().unwrap().entry(path).or_default() += 1;
        }

        fn replacements_of(&self, path: &Path) -> usize {
            self.replacements
                .lock()
                .unwrap()
                .get(path)
                .copied()
                .unwrap_or_default()
        }

        /// Moves a document the way a provider whose ids survive a rename does, so every id under `from` follows it.
        fn rename(&self, from: &str, to: &str) {
            let (from, to) = (self.folder.path().join(from), self.folder.path().join(to));
            fs::rename(&from, &to).unwrap();
            for (path, _) in self.paths.lock().unwrap().iter_mut() {
                if let Ok(inside) = path.strip_prefix(&from) {
                    *path = if inside.as_os_str().is_empty() {
                        to.clone()
                    } else {
                        to.join(inside)
                    };
                }
            }
        }

        fn id_of(&self, path: PathBuf) -> DocumentId {
            let replaced = self.replacements_of(&path);
            let mut paths = self.paths.lock().unwrap();
            let index = paths
                .iter()
                .position(|known| *known == (path.clone(), replaced))
                .unwrap_or_else(|| {
                    paths.push((path, replaced));
                    paths.len() - 1
                });
            DocumentId::new(format!("doc-{index}"))
        }

        fn path_of(&self, id: &DocumentId) -> io::Result<PathBuf> {
            let index: usize = id.as_str().trim_start_matches("doc-").parse().unwrap();
            let (path, replaced) = self.paths.lock().unwrap()[index].clone();
            if replaced == self.replacements_of(&path) {
                Ok(path)
            } else {
                Err(io::ErrorKind::NotFound.into())
            }
        }

        fn place_of(&self, document: &DocumentId) -> io::Result<Option<Vec<String>>> {
            let path = self.path_of(document)?;
            let inside = path.strip_prefix(self.folder.path()).unwrap();
            Ok((!self.cannot_place.load(Ordering::SeqCst)).then(|| {
                inside
                    .components()
                    .map(|part| part.as_os_str().to_string_lossy().into_owned())
                    .collect()
            }))
        }

        fn failed(&self) -> io::Result<()> {
            self.failure
                .lock()
                .unwrap()
                .map_or(Ok(()), |kind| Err(kind.into()))
        }

        fn document(&self, path: PathBuf) -> io::Result<Document> {
            let metadata = fs::metadata(&path)?;
            let name = path.file_name().unwrap().to_string_lossy().into_owned();
            let served = self.served_names.lock().unwrap().get(&name).cloned();
            let hides_stamps = self.hides_stamps.load(Ordering::SeqCst);
            Ok(Document {
                name: served.unwrap_or(name),
                is_folder: metadata.is_dir(),
                size: (!hides_stamps).then_some(metadata.len()),
                modified_ms: (!hides_stamps).then(|| ms_of(metadata.modified().unwrap())),
                id: self.id_of(path),
            })
        }
    }

    impl fmt::Debug for FakeDocuments {
        fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
            formatter
                .debug_struct("FakeDocuments")
                .finish_non_exhaustive()
        }
    }

    impl Documents for Arc<FakeDocuments> {
        /// Answers a file's children with none, as Android's own provider does.
        fn children(
            &self,
            _tree: &TreeUri,
            folder: Option<&DocumentId>,
        ) -> io::Result<Vec<Document>> {
            self.failed()?;
            self.listings.fetch_add(1, Ordering::SeqCst);
            if self.slow_listings.swap(0, Ordering::SeqCst) > 0 {
                return Err(io::ErrorKind::TimedOut.into());
            }
            let path = match folder {
                Some(id) => self.path_of(id)?,
                None => self.folder.path().to_path_buf(),
            };
            if path.is_file() {
                return Ok(Vec::new());
            }
            let mut found: Vec<PathBuf> = fs::read_dir(path)?
                .map(|entry| entry.map(|entry| entry.path()))
                .collect::<io::Result<_>>()?;
            found.sort();
            found.into_iter().map(|path| self.document(path)).collect()
        }

        fn describe(&self, _tree: &TreeUri, document: &DocumentId) -> io::Result<Document> {
            self.failed()?;
            self.descriptions.fetch_add(1, Ordering::SeqCst);
            self.document(self.path_of(document)?)
        }

        fn open(&self, _tree: &TreeUri, document: &DocumentId) -> io::Result<File> {
            self.failed()?;
            self.opens.fetch_add(1, Ordering::SeqCst);
            if let Some(kind) = *self.open_failure.lock().unwrap() {
                return Err(kind.into());
            }
            let path = self.path_of(document)?;
            let file = File::open(&path)?;
            self.opened.lock().unwrap().push(path);
            if self.is_streaming.load(Ordering::SeqCst) {
                Ok(streamed(file))
            } else {
                Ok(file)
            }
        }

        fn delete(&self, _tree: &TreeUri, document: &DocumentId) -> io::Result<()> {
            self.deletes.fetch_add(1, Ordering::SeqCst);
            if let Some(kind) = *self.delete_failure.lock().unwrap() {
                return Err(kind.into());
            }
            fs::remove_file(self.path_of(document)?)
        }

        fn children_placed(
            &self,
            tree: &TreeUri,
            folder: &DocumentId,
        ) -> io::Result<(Vec<Document>, Option<Vec<String>>)> {
            self.failed()?;
            self.places.fetch_add(1, Ordering::SeqCst);
            let place = self.place_of(folder)?;
            Ok((self.children(tree, Some(folder))?, place))
        }

        fn open_placed(
            &self,
            tree: &TreeUri,
            document: &DocumentId,
        ) -> io::Result<(File, Option<Vec<String>>)> {
            self.failed()?;
            self.places.fetch_add(1, Ordering::SeqCst);
            let place = self.place_of(document)?;
            Ok((self.open(tree, document)?, place))
        }
    }

    pub(super) fn streamed(mut file: File) -> File {
        let (reader, mut writer) = io::pipe().unwrap();
        thread::spawn(move || {
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes).unwrap();
            let _ = writer.write_all(&bytes);
        });
        file_of(reader)
    }

    #[cfg(unix)]
    fn file_of(reader: io::PipeReader) -> File {
        File::from(std::os::fd::OwnedFd::from(reader))
    }

    #[cfg(windows)]
    fn file_of(reader: io::PipeReader) -> File {
        File::from(std::os::windows::io::OwnedHandle::from(reader))
    }

    fn ms_of(time: SystemTime) -> i64 {
        i64::try_from(
            time.duration_since(SystemTime::UNIX_EPOCH)
                .unwrap()
                .as_millis(),
        )
        .unwrap()
    }

    struct Fixture {
        documents: Arc<FakeDocuments>,
        copies: ScratchFolder,
        tree: DocumentTree<Arc<FakeDocuments>>,
    }

    impl Fixture {
        fn new() -> Self {
            Self::made_by(DocumentTree::new)
        }

        fn kept() -> Self {
            Self::made_by(DocumentTree::kept)
        }

        fn made_by(
            make: impl FnOnce(
                Arc<FakeDocuments>,
                &AndroidTree,
                PathBuf,
            ) -> DocumentTree<Arc<FakeDocuments>>,
        ) -> Self {
            let documents = FakeDocuments::new();
            let copies = ScratchFolder::new("copies");
            let uri = TreeUri::parse(PROVIDER.to_owned());
            let tree = AndroidTree::new(uri.unwrap(), TREE_NAME.to_owned(), String::new());
            let tree = make(
                Arc::clone(&documents),
                &tree.unwrap(),
                copies.path().to_path_buf(),
            );
            Self {
                documents,
                copies,
                tree,
            }
        }

        fn write(&self, name: &str, bytes: &[u8]) -> PathBuf {
            self.documents.folder.write(name, bytes)
        }

        fn listings(&self) -> usize {
            self.documents.listings.load(Ordering::SeqCst)
        }

        fn opens(&self) -> usize {
            self.documents.opens.load(Ordering::SeqCst)
        }

        fn deletes(&self) -> usize {
            self.documents.deletes.load(Ordering::SeqCst)
        }

        fn places(&self) -> usize {
            self.documents.places.load(Ordering::SeqCst)
        }

        fn open_as_the_reader_does(&self, inside: &str) -> io::Result<Vec<u8>> {
            let book = in_tree(inside);
            self.tree.details(&book)?;
            let bytes = read_all(self.tree.open(&book)?);
            self.tree.file_version(&book)?;
            Ok(bytes)
        }
    }

    fn in_tree(inside: &str) -> PathBuf {
        Path::new(TREE_NAME).join(inside)
    }

    fn entry(name: &str, kind: EntryKind) -> Entry {
        Entry {
            name: name.into(),
            kind,
        }
    }

    fn read_all(mut file: impl Read) -> Vec<u8> {
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes).unwrap();
        bytes
    }

    #[test]
    fn finds_the_document_id_of_a_folder_in_the_tree() {
        let fixture = Fixture::new();
        fixture.write("One/Two/book.cbz", BOOK);

        let nested = fixture
            .tree
            .folder_id_in_tree(Path::new("One/Two"))
            .unwrap();
        let top = fixture.tree.folder_id_in_tree(Path::new("")).unwrap();

        assert_eq!((nested.is_some(), top), (true, None));
        assert_eq!(
            fixture
                .tree
                .folder_id_in_tree(Path::new("One/Two/book.cbz"))
                .unwrap_err()
                .kind(),
            io::ErrorKind::NotADirectory
        );
    }

    #[test]
    fn lists_the_trees_own_folder_under_its_name() {
        let fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        fixture.write("Series/b.cbz", BOOK);

        let entries = fixture.tree.entries(Path::new(TREE_NAME)).unwrap();

        assert_eq!(
            entries,
            [
                entry("Series", EntryKind::Folder),
                entry("a.cbz", EntryKind::File { size: 4 }),
            ]
        );
    }

    #[test]
    fn finds_a_nested_book_by_listing_each_folder_once() {
        let fixture = Fixture::new();
        fixture.write("One/Two/book.cbz", BOOK);
        let book = in_tree("One/Two/book.cbz");

        let first = read_all(fixture.tree.open(&book).unwrap());
        let second = read_all(fixture.tree.open(&book).unwrap());

        assert_eq!((first, second), (BOOK.to_vec(), BOOK.to_vec()));
        assert_eq!(fixture.listings(), 3);
    }

    #[test]
    fn opens_a_book_again_and_the_next_in_its_series_without_listing_a_folder() {
        let fixture = Fixture::kept();
        fixture.write("Series/v1.cbz", BOOK);
        fixture.write("Series/v2.cbz", b"next");
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();
        let listed = fixture.listings();

        let again = fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();
        let next = fixture.open_as_the_reader_does("Series/v2.cbz").unwrap();

        assert_eq!((again, next), (BOOK.to_vec(), b"next".to_vec()));
        assert_eq!((listed, fixture.listings()), (2, 2));
    }

    #[test]
    fn opens_the_new_document_of_a_book_replaced_since_its_folder_was_listed() {
        let fixture = Fixture::kept();
        fixture.write("Series/v1.cbz", BOOK);
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();

        fixture.documents.replace("Series/v1.cbz", b"replaced");

        let opened = fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();
        assert_eq!(opened, b"replaced");
    }

    fn page_names(storage: &Arc<dyn Storage>, book: &Path) -> Vec<String> {
        let book = open_book_in(Arc::clone(storage), book, &Limits::default()).unwrap();
        book.pages().iter().map(|page| page.name.clone()).collect()
    }

    fn book_file(page: &str) -> Vec<u8> {
        let page = ArchiveEntry {
            name: page.to_owned(),
            bytes: BOOK.to_vec(),
        };
        cbz(&[page], Compression::Stored).unwrap()
    }

    #[test]
    fn opens_the_folder_put_in_place_of_a_book_file_since_its_folder_was_listed() {
        let Fixture {
            documents,
            tree,
            copies: _copies,
        } = Fixture::kept();
        let storage: Arc<dyn Storage> = Arc::new(tree);
        let file = documents.folder.write("Series/Book", &book_file("old.jpg"));
        let before = page_names(&storage, &in_tree("Series/Book"));

        fs::remove_file(file).unwrap();
        documents.folder.write("Series/Book/new.jpg", BOOK);

        assert_eq!(before, ["old.jpg"]);
        assert_eq!(page_names(&storage, &in_tree("Series/Book")), ["new.jpg"]);
    }

    #[test]
    fn opens_the_book_file_put_in_place_of_a_folder_since_its_folder_was_listed() {
        let Fixture {
            documents,
            tree,
            copies: _copies,
        } = Fixture::kept();
        let storage: Arc<dyn Storage> = Arc::new(tree);
        documents.folder.write("Series/Book/old.jpg", BOOK);
        let before = page_names(&storage, &in_tree("Series/Book"));

        fs::remove_dir_all(documents.folder.path().join("Series/Book")).unwrap();
        documents.folder.write("Series/Book", &book_file("new.jpg"));

        assert_eq!(before, ["old.jpg"]);
        assert_eq!(page_names(&storage, &in_tree("Series/Book")), ["new.jpg"]);
    }

    #[test]
    fn a_book_deleted_since_its_folder_was_listed_is_not_found() {
        let fixture = Fixture::kept();
        let file = fixture.write("Series/v1.cbz", BOOK);
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();

        fs::remove_file(file).unwrap();

        let opened = fixture.open_as_the_reader_does("Series/v1.cbz");
        assert_eq!(opened.unwrap_err().kind(), io::ErrorKind::NotFound);
    }

    #[test]
    fn finds_a_book_whose_folder_was_renamed_under_the_new_name_only() {
        let fixture = Fixture::kept();
        fixture.write("Series/v1.cbz", BOOK);
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();
        let folder = fixture.documents.folder.path();

        fs::rename(folder.join("Series"), folder.join("Renamed")).unwrap();

        let old = fixture.open_as_the_reader_does("Series/v1.cbz");
        let new = fixture.open_as_the_reader_does("Renamed/v1.cbz").unwrap();
        assert_eq!(old.unwrap_err().kind(), io::ErrorKind::NotFound);
        assert_eq!(new, BOOK);
    }

    #[test]
    fn a_grant_revoked_since_the_folders_were_listed_fails_the_open_and_the_tree() {
        let fixture = Fixture::kept();
        fixture.write("Series/v1.cbz", BOOK);
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();

        fixture.documents.fail_with(io::ErrorKind::PermissionDenied);

        let opened = fixture.open_as_the_reader_does("Series/v1.cbz");
        let tree = fixture.tree.details(Path::new(TREE_NAME));
        assert_eq!(opened.unwrap_err().kind(), io::ErrorKind::PermissionDenied);
        assert_eq!(tree.unwrap_err().kind(), io::ErrorKind::PermissionDenied);
    }

    #[test]
    fn opens_a_book_a_rescan_found_since_its_folder_was_listed_by_listing_again() {
        let fixture = Fixture::kept();
        fixture.write("Series/v1.cbz", BOOK);
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();
        let listed = fixture.listings();

        fixture.write("Series/v2.cbz", b"next");

        let found = fixture.open_as_the_reader_does("Series/v2.cbz").unwrap();
        assert_eq!(found, b"next");
        assert_eq!(fixture.listings(), listed + 2);
    }

    #[test]
    fn opens_the_file_a_name_now_means_once_two_files_swapped_names_under_kept_ids() {
        let fixture = Fixture::kept();
        fixture.write("Series/v1.cbz", b"one");
        fixture.write("Series/v2.cbz", b"two");
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();

        fixture.documents.rename("Series/v1.cbz", "Series/swap.cbz");
        fixture.documents.rename("Series/v2.cbz", "Series/v1.cbz");
        fixture.documents.rename("Series/swap.cbz", "Series/v2.cbz");

        let opened = fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();
        let version = fixture.tree.file_version(&in_tree("Series/v1.cbz"));
        let on_disk = fixture.documents.folder.path().join("Series/v1.cbz");
        assert_eq!(opened, b"two");
        assert_eq!(
            version.unwrap(),
            omnileaf_formats::LocalStorage
                .file_version(&on_disk)
                .unwrap()
        );
    }

    #[test]
    fn opens_the_new_file_once_the_old_one_was_renamed_aside_under_its_kept_id() {
        let fixture = Fixture::kept();
        fixture.write("Series/v1.cbz", b"old");
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();

        fixture
            .documents
            .rename("Series/v1.cbz", "Series/v1-old.cbz");
        fixture.write("Series/v1.cbz", b"new");

        let opened = fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();
        assert_eq!(opened, b"new");
    }

    #[test]
    fn opens_the_file_in_a_new_folder_given_the_old_folders_name_under_kept_ids() {
        let fixture = Fixture::kept();
        fixture.write("Series/v1.cbz", b"old");
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();

        fixture.documents.rename("Series", "Series-old");
        fixture.write("Series/v1.cbz", b"new");

        let opened = fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();
        assert_eq!(opened, b"new");
    }

    #[test]
    fn opens_the_file_left_under_a_name_whose_old_file_moved_to_another_folder() {
        let fixture = Fixture::kept();
        fixture.write("Series/v1.cbz", b"old");
        fs::create_dir(fixture.documents.folder.path().join("Other")).unwrap();
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();

        fixture.documents.rename("Series/v1.cbz", "Other/v1.cbz");
        fixture.write("Series/v1.cbz", b"new");

        let opened = fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();
        assert_eq!(opened, b"new");
    }

    #[test]
    fn checks_where_a_book_opened_again_lives_without_listing_a_folder() {
        let fixture = Fixture::kept();
        fixture.write("Series/v1.cbz", BOOK);
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();
        let (listed, placed) = (fixture.listings(), fixture.places());

        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();

        assert_eq!(fixture.listings(), listed);
        assert_eq!(fixture.places() - placed, 2);
    }

    #[test]
    fn lists_the_folders_again_on_each_open_when_the_provider_cant_place_a_document() {
        let fixture = Fixture::kept();
        fixture.write("Series/v1.cbz", b"old");
        fixture.documents.cannot_place.store(true, Ordering::SeqCst);
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();
        fixture
            .documents
            .rename("Series/v1.cbz", "Series/v1-old.cbz");
        fixture.write("Series/v1.cbz", b"new");

        let opened = fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();

        assert_eq!(opened, b"new");
    }

    #[test]
    fn trusts_a_scans_own_listings_without_asking_where_a_document_lives() {
        let fixture = Fixture::new();
        fixture.write("Series/v1.cbz", BOOK);
        fixture.tree.entries(&in_tree("Series")).unwrap();

        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();

        assert_eq!(fixture.places(), 0);
    }

    async fn first_books<const COUNT: usize>(library: &Library) -> [BookId; COUNT] {
        let series = library
            .series(LibraryListing::default(), None)
            .await
            .unwrap();
        let books = library
            .series_books(
                series.series.first().unwrap().id,
                SeriesBookListing::default(),
                None,
            )
            .await
            .unwrap();
        let mut ids = books.books.iter().map(|book| book.id);
        std::array::from_fn(|_| ids.next().unwrap())
    }

    #[tokio::test]
    async fn opens_each_book_from_its_own_file_after_a_rescan_of_two_that_swapped_names() {
        let documents = FakeDocuments::new();
        write_sample_library(documents.folder.path()).unwrap();
        let (home, cache, copies) = (
            ScratchFolder::new("swap-home"),
            ScratchFolder::new("swap-cache"),
            ScratchFolder::new("swap-copies"),
        );
        let (scanned, kept, scan_copies) = (
            Arc::clone(&documents),
            Arc::clone(&documents),
            copies.path().to_path_buf(),
        );
        let kept_copies = scan_copies.clone();
        let library = Library::open(home.path().to_path_buf(), SystemClock)
            .await
            .unwrap()
            .reading_trees_with(Arc::new(move |tree: &AndroidTree| {
                Arc::new(DocumentTree::new(
                    Arc::clone(&scanned),
                    tree,
                    scan_copies.clone(),
                ))
            }))
            .keeping_trees_with(Arc::new(move |tree: &AndroidTree| {
                Arc::new(DocumentTree::kept(
                    Arc::clone(&kept),
                    tree,
                    kept_copies.clone(),
                ))
            }));
        let uri = TreeUri::parse(PROVIDER.to_owned());
        let tree = AndroidTree::new(uri.unwrap(), TREE_NAME.to_owned(), String::new()).unwrap();
        library
            .add_folder(RootLocator::AndroidTree(tree))
            .await
            .unwrap();
        let router = ResourceRouter::open(cache.path()).unwrap();
        let [first, next] = first_books(&library).await;
        let [one, two] = {
            let mut paths = Vec::new();
            for book in [next, first] {
                documents.opened.lock().unwrap().clear();
                router.open_book(&library, book, Vec::new()).await.unwrap();
                let opened = documents.opened.lock().unwrap()[0].clone();
                let inside = opened.strip_prefix(documents.folder.path()).unwrap();
                paths.push(inside.to_string_lossy().into_owned());
            }
            [paths[1].clone(), paths[0].clone()]
        };

        documents.rename(&one, "swapping");
        documents.rename(&two, &one);
        documents.rename("swapping", &two);
        let folder = library.folders(None).await.unwrap().folders.remove(0);
        library.rescan_folder(folder.id).await.unwrap();
        documents.opened.lock().unwrap().clear();
        let reopened = ScratchFolder::new("swap-cache-after");
        ResourceRouter::open(reopened.path())
            .unwrap()
            .open_book(&library, first, Vec::new())
            .await
            .unwrap();

        let now_named = library.book_file_name(first).await.unwrap().unwrap().name;
        let opened = documents.opened.lock().unwrap().clone();
        let read = opened.last().and_then(|path| path.file_name());
        assert_eq!(
            read.map(|name| name.to_string_lossy().into_owned()),
            Some(now_named),
            "{opened:?}"
        );
    }

    const ON_DEVICE: &str = "com.android.externalstorage.documents";
    const IN_A_CLOUD: &str = "documents.test";

    struct SharedShelf {
        documents: Arc<FakeDocuments>,
        library: Library,
        router: ResourceRouter,
        _folders: [ScratchFolder; 3],
    }

    impl SharedShelf {
        async fn just_launched(provider: &str) -> Self {
            Self::launched_over(provider, |folder| {
                write_sample_library(folder.path()).unwrap();
            })
            .await
        }

        async fn launched_over(provider: &str, write: impl FnOnce(&ScratchFolder)) -> Self {
            let documents = FakeDocuments::new();
            write(&documents.folder);
            let folders = ["shelf-home", "shelf-cache", "shelf-copies"].map(ScratchFolder::new);
            let [home, cache, copies] = &folders;
            let (scanned, kept) = (Arc::clone(&documents), Arc::clone(&documents));
            let (scan_copies, kept_copies) =
                (copies.path().to_path_buf(), copies.path().to_path_buf());
            let library = Library::open(home.path().to_path_buf(), SystemClock)
                .await
                .unwrap()
                .reading_trees_with(Arc::new(move |tree: &AndroidTree| {
                    Arc::new(DocumentTree::new(
                        Arc::clone(&scanned),
                        tree,
                        scan_copies.clone(),
                    ))
                }))
                .keeping_trees_with(Arc::new(move |tree: &AndroidTree| {
                    Arc::new(DocumentTree::kept(
                        Arc::clone(&kept),
                        tree,
                        kept_copies.clone(),
                    ))
                }));
            let uri = TreeUri::parse(format!("content://{provider}/tree/primary%3AComics"));
            let tree = AndroidTree::new(uri.unwrap(), TREE_NAME.to_owned(), String::new()).unwrap();
            library
                .add_folder(RootLocator::AndroidTree(tree))
                .await
                .unwrap();
            let router = ResourceRouter::open(cache.path()).unwrap();
            Self {
                documents,
                library,
                router,
                _folders: folders,
            }
        }

        async fn ready(&self, book: BookId, cause: ReadyCause) -> (usize, usize) {
            let request = ReadyBookRequest {
                book,
                crop: PageCrop::Whole,
                cause,
                generation: 1,
            };
            let before = self.asked();
            self.router.ready_book(&self.library, request).await;
            self.asked_since(before)
        }

        async fn list_folder_of(&self, book: BookId) -> (usize, usize) {
            let before = self.asked();
            self.router.list_folder_of(&self.library, book).await;
            self.asked_since(before)
        }

        fn asked(&self) -> (usize, usize) {
            (
                self.documents.listings.load(Ordering::SeqCst),
                self.documents.opens.load(Ordering::SeqCst),
            )
        }

        fn asked_since(&self, (listings, opens): (usize, usize)) -> (usize, usize) {
            let now = self.asked();
            (now.0 - listings, now.1 - opens)
        }

        async fn listings_and_opens_to_open(&self, book: BookId) -> (usize, usize) {
            let before = self.asked();
            self.router
                .open_book(&self.library, book, Vec::new())
                .await
                .unwrap();
            self.asked_since(before)
        }
    }

    fn page(index: u32) -> Vec<u8> {
        page_png(1, index, PageShape::Portrait).unwrap()
    }

    fn write_a_folder_book(folder: &ScratchFolder) {
        for index in 0..2 {
            folder.write(&format!("Series/Book/{index:03}.png"), &page(index));
        }
    }

    fn write_a_zip_book(folder: &ScratchFolder) {
        folder.write("Series/Book.cbz", &zip_of(2));
    }

    fn zip_of(pages: u32) -> Vec<u8> {
        let entries: Vec<_> = (0..pages)
            .map(|index| ArchiveEntry {
                name: format!("{index:03}.png"),
                bytes: page(index),
            })
            .collect();
        cbz(&entries, Compression::Stored).unwrap()
    }

    /// Listings, opens and lone descriptions, in that order.
    type Asked = (usize, usize, usize);

    impl SharedShelf {
        /// What opening the book asked for, answered once every page is in memory, so that no page read ahead is counted to the next opening.
        async fn reopen(&self) -> (usize, Asked) {
            let [book] = first_books(&self.library).await;
            let (before, described) = (self.asked(), self.described());
            let opened = self.router.open_book(&self.library, book, Vec::new()).await;
            let (listings, opens) = self.asked_since(before);
            let asked = (listings, opens, self.described() - described);
            let pages = opened.unwrap().pages;
            for page in &pages {
                self.router
                    .respond(&self.library, &format!("/{}", page.path))
                    .await;
            }
            (pages.len(), asked)
        }

        fn described(&self) -> usize {
            self.documents.descriptions.load(Ordering::SeqCst)
        }
    }

    #[tokio::test]
    async fn opens_an_unchanged_book_again_by_asking_for_it_alone_once() {
        for write in [write_a_folder_book, write_a_zip_book] {
            let shelf = SharedShelf::launched_over(ON_DEVICE, write).await;
            shelf.reopen().await;

            let again = [shelf.reopen().await, shelf.reopen().await];

            assert_eq!(again, [(2, (0, 0, 1)); 2]);
        }
    }

    #[tokio::test]
    async fn opens_a_folder_book_again_with_the_page_added_since_by_listing_only_that_folder() {
        let shelf = SharedShelf::launched_over(ON_DEVICE, write_a_folder_book).await;
        shelf.reopen().await;

        shelf
            .documents
            .folder
            .write("Series/Book/002.png", &page(2));

        let (pages, (listings, _, _)) = shelf.reopen().await;
        let (pages_again, (listings_again, _, _)) = shelf.reopen().await;
        assert_eq!((pages, listings), (3, 1));
        assert_eq!((pages_again, listings_again), (3, 0));
    }

    #[tokio::test]
    async fn opens_a_book_file_changed_since_without_listing_a_folder() {
        let shelf = SharedShelf::launched_over(ON_DEVICE, write_a_zip_book).await;
        shelf.reopen().await;

        shelf.documents.folder.write("Series/Book.cbz", &zip_of(3));

        let (pages, (listings, _, _)) = shelf.reopen().await;
        assert_eq!((pages, listings), (3, 0));
        assert_eq!(shelf.reopen().await, (3, (0, 0, 1)));
    }

    #[tokio::test]
    async fn opens_the_file_put_in_place_of_a_book_renamed_aside_under_its_kept_id() {
        let shelf = SharedShelf::launched_over(ON_DEVICE, write_a_zip_book).await;
        shelf.reopen().await;

        shelf
            .documents
            .rename("Series/Book.cbz", "Series/Book-old.cbz");
        shelf.documents.folder.write("Series/Book.cbz", &zip_of(3));

        assert_eq!(shelf.reopen().await.0, 3);
    }

    #[tokio::test]
    async fn opens_an_undated_book_again_as_it_was_rather_than_list_or_download_it() {
        for write in [write_a_folder_book, write_a_zip_book] {
            let shelf = SharedShelf::launched_over(IN_A_CLOUD, write).await;
            shelf.documents.hides_stamps.store(true, Ordering::SeqCst);
            shelf.reopen().await;

            assert_eq!(shelf.reopen().await, (2, (0, 0, 1)));
        }
    }

    #[tokio::test]
    async fn opens_any_book_of_a_series_without_listing_a_folder_once_one_was_made_ready() {
        let cold = SharedShelf::just_launched(ON_DEVICE).await;
        let warm = SharedShelf::just_launched(ON_DEVICE).await;
        let [first, other] = first_books(&warm.library).await;
        let unready = cold.listings_and_opens_to_open(other).await.0;

        warm.ready(first, ReadyCause::SeriesShown).await;
        let another = warm.listings_and_opens_to_open(other).await.0;

        assert_eq!((unready, another), (3, 0));
    }

    #[tokio::test]
    async fn opens_the_book_made_ready_by_only_checking_that_its_file_is_still_the_same() {
        let shelf = SharedShelf::just_launched(ON_DEVICE).await;
        let [first, _] = first_books(&shelf.library).await;
        shelf.ready(first, ReadyCause::SeriesShown).await;

        assert_eq!(shelf.listings_and_opens_to_open(first).await, (0, 1));
    }

    #[tokio::test]
    async fn leaves_a_cloud_folder_alone_until_a_book_only_looked_at_is_opened() {
        let shelf = SharedShelf::just_launched(IN_A_CLOUD).await;
        let [first, _] = first_books(&shelf.library).await;

        let asked = shelf.ready(first, ReadyCause::SeriesShown).await;

        assert_eq!(asked, (0, 0));
        assert_eq!(shelf.listings_and_opens_to_open(first).await.0, 3);
    }

    #[tokio::test]
    async fn opens_any_book_of_a_series_without_listing_a_folder_once_its_folder_was_listed() {
        let shelf = SharedShelf::just_launched(ON_DEVICE).await;
        let [first, other] = first_books(&shelf.library).await;

        let asked = shelf.list_folder_of(first).await;

        assert_eq!(asked, (3, 0));
        assert_eq!(shelf.listings_and_opens_to_open(other).await.0, 0);
    }

    #[tokio::test]
    async fn leaves_the_folder_of_a_book_only_looked_at_unlisted_in_a_cloud() {
        let shelf = SharedShelf::just_launched(IN_A_CLOUD).await;
        let [first, _] = first_books(&shelf.library).await;

        assert_eq!(shelf.list_folder_of(first).await, (0, 0));
    }

    #[tokio::test]
    async fn makes_the_book_up_next_ready_in_a_cloud_folder() {
        let shelf = SharedShelf::just_launched(IN_A_CLOUD).await;
        let [first, _] = first_books(&shelf.library).await;

        shelf.ready(first, ReadyCause::UpNext).await;

        assert_eq!(shelf.listings_and_opens_to_open(first).await, (0, 1));
    }

    fn names_in(entries: &[Entry]) -> Vec<String> {
        entries
            .iter()
            .map(|entry| entry.name.to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn lists_the_folder_book_a_name_now_means_once_its_folder_was_renamed_and_replaced() {
        let fixture = Fixture::kept();
        fixture.write("Series/Book/001.jpg", BOOK);
        fixture.write("Series/Book/002.jpg", BOOK);
        fixture.tree.details(&in_tree("Series/Book")).unwrap();
        fixture.tree.entries(&in_tree("Series/Book")).unwrap();

        fixture.documents.rename("Series/Book", "Series/Book-old");
        fixture.write("Series/Book/new.jpg", b"new");

        let listed = fixture.tree.entries(&in_tree("Series/Book")).unwrap();
        let page = read_all(fixture.tree.open(&in_tree("Series/Book/new.jpg")).unwrap());
        let again = fixture.tree.entries(&in_tree("Series/Book")).unwrap();
        assert_eq!(names_in(&listed), ["new.jpg"]);
        assert_eq!(page, b"new");
        assert_eq!(names_in(&again), ["new.jpg"]);
    }

    #[test]
    fn lists_a_folder_book_opened_again_once_and_checks_where_it_lives() {
        let fixture = Fixture::kept();
        fixture.write("Series/Book/001.jpg", BOOK);
        fixture.tree.details(&in_tree("Series/Book")).unwrap();
        fixture.tree.entries(&in_tree("Series/Book")).unwrap();
        let (listed, placed) = (fixture.listings(), fixture.places());

        fixture.tree.details(&in_tree("Series/Book")).unwrap();
        fixture.tree.entries(&in_tree("Series/Book")).unwrap();

        assert_eq!(fixture.listings() - listed, 1);
        assert_eq!(fixture.places() - placed, 1);
    }

    #[test]
    fn lists_a_folder_book_again_whole_when_the_provider_cant_place_its_folder() {
        let fixture = Fixture::kept();
        fixture.write("Series/Book/001.jpg", BOOK);
        fixture.documents.cannot_place.store(true, Ordering::SeqCst);
        fixture.tree.entries(&in_tree("Series/Book")).unwrap();
        fixture.documents.rename("Series/Book", "Series/Book-old");
        fixture.write("Series/Book/new.jpg", b"new");

        let listed = fixture.tree.entries(&in_tree("Series/Book")).unwrap();

        assert_eq!(names_in(&listed), ["new.jpg"]);
    }

    #[test]
    fn removes_the_file_a_name_now_means_through_a_kept_tree() {
        let fixture = Fixture::kept();
        fixture.write("Series/v1.cbz", b"old");
        fixture.open_as_the_reader_does("Series/v1.cbz").unwrap();
        fixture
            .documents
            .rename("Series/v1.cbz", "Series/v1-old.cbz");
        let new = fixture.write("Series/v1.cbz", b"new");

        fixture.tree.remove(&in_tree("Series/v1.cbz")).unwrap();

        let old = fixture.documents.folder.path().join("Series/v1-old.cbz");
        assert!(!new.exists());
        assert!(old.is_file());
    }

    #[test]
    fn answers_a_books_size_and_date_from_its_folders_listing() {
        let fixture = Fixture::new();
        let file = fixture.write("a.cbz", BOOK);
        let modified_ms = ms_of(fs::metadata(file).unwrap().modified().unwrap());
        fixture.tree.entries(Path::new(TREE_NAME)).unwrap();

        let details = fixture.tree.details(&in_tree("a.cbz")).unwrap();

        let modified = SystemTime::UNIX_EPOCH + Duration::from_millis(modified_ms.unsigned_abs());
        assert_eq!(
            details,
            Details::File {
                size: 4,
                modified: Some(modified),
            }
        );
        assert_eq!(fixture.opens(), 0);
    }

    #[cfg(unix)]
    #[test]
    fn versions_the_regular_file_instead_of_the_cached_provider_listing() {
        let fixture = Fixture::new();
        let file = fixture.write("a.cbz", BOOK);
        let replacement = fixture.write("b.cbz", b"next");
        let modified = fs::metadata(&file).unwrap().modified().unwrap();
        File::options()
            .write(true)
            .open(&replacement)
            .unwrap()
            .set_modified(modified)
            .unwrap();
        let book = in_tree("a.cbz");
        let original = fixture.tree.file_version(&book).unwrap().unwrap();
        assert_eq!(
            fixture.tree.file_version(&book).unwrap(),
            Some(original.clone())
        );

        fs::rename(replacement, file).unwrap();

        assert_ne!(fixture.tree.file_version(&book).unwrap(), Some(original));
    }

    #[cfg(unix)]
    #[test]
    fn a_provider_stream_has_no_reusable_file_version() {
        let fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        fixture.documents.is_streaming.store(true, Ordering::SeqCst);

        let version = fixture.tree.file_version(&in_tree("a.cbz")).unwrap();

        assert_eq!(version, None);
    }

    #[test]
    fn dates_the_trees_own_folder_by_its_newest_document() {
        let fixture = Fixture::new();
        let dates = ["1.png", "2.png"].map(|page| {
            let file = fixture.write(page, BOOK);
            ms_of(fs::metadata(file).unwrap().modified().unwrap())
        });

        let details = fixture.tree.details(Path::new(TREE_NAME)).unwrap();

        let newest = dates.into_iter().max().unwrap();
        let modified = SystemTime::UNIX_EPOCH + Duration::from_millis(newest.unsigned_abs());
        assert_eq!(
            details,
            Details::Folder {
                modified: Some(modified)
            }
        );
    }

    #[test]
    fn opens_a_book_listed_without_a_size_or_date_to_learn_them() {
        let fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        fixture.documents.hides_stamps.store(true, Ordering::SeqCst);

        let details = fixture.tree.details(&in_tree("a.cbz")).unwrap();

        assert!(matches!(
            details,
            Details::File {
                size: 4,
                modified: Some(_)
            }
        ));
        assert_eq!(fixture.opens(), 1);
    }

    #[test]
    fn opens_only_the_pages_among_files_listed_without_a_size() {
        let fixture = Fixture::new();
        for name in ["a.cbz", "b.txt", "c.png"] {
            fixture.write(name, BOOK);
        }
        fixture.documents.hides_stamps.store(true, Ordering::SeqCst);

        let entries = fixture.tree.entries(Path::new(TREE_NAME)).unwrap();

        assert_eq!(
            entries,
            [
                entry("a.cbz", EntryKind::File { size: 0 }),
                entry("b.txt", EntryKind::File { size: 0 }),
                entry("c.png", EntryKind::File { size: 4 }),
            ]
        );
        assert_eq!(fixture.opens(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn copies_a_document_the_provider_streams_into_a_file_it_can_seek() {
        let fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        fixture.documents.is_streaming.store(true, Ordering::SeqCst);

        let mut file = fixture.tree.open(&in_tree("a.cbz")).unwrap();
        file.seek(SeekFrom::Start(1)).unwrap();

        assert_eq!(read_all(file), b"ook");
        assert_eq!(fs::read_dir(fixture.copies.path()).unwrap().count(), 0);
    }

    #[test]
    fn asks_once_for_a_document_whose_provider_took_too_long() {
        let fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        fixture.tree.entries(&in_tree("")).unwrap();
        fixture.documents.refuse_opens_with(io::ErrorKind::TimedOut);

        let given_up = fixture.tree.open(&in_tree("a.cbz"));

        assert_eq!(given_up.unwrap_err().kind(), io::ErrorKind::TimedOut);
        assert_eq!(fixture.documents.opens.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn asks_the_provider_itself_whether_a_folder_listed_before_still_answers() {
        let fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        fixture.documents.hides_stamps.store(true, Ordering::SeqCst);
        fixture.tree.details(&in_tree("")).unwrap();
        let opens = fixture.documents.opens.load(Ordering::SeqCst);

        let answers = fixture.tree.still_answers(&in_tree(""));
        fixture.documents.fail_with(io::ErrorKind::TimedOut);
        let still_answers = fixture.tree.still_answers(&in_tree(""));

        assert_eq!((answers, still_answers), (true, false));
        assert_eq!(fixture.documents.opens.load(Ordering::SeqCst), opens);
    }

    #[test]
    fn is_silent_while_its_provider_leaves_a_question_unanswered() {
        let fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        let held = fixture.documents.failure.lock().unwrap();

        thread::scope(|scope| {
            let listing = scope.spawn(|| fixture.tree.entries(&in_tree("")));
            assert!(wait_until(GENEROUS_WAIT, || {
                fixture.tree.silent_for().is_some()
            }));
            drop(held);
            listing.join().unwrap().unwrap();
        });

        assert_eq!(fixture.tree.silent_for(), None);
    }

    /// Has a helper read every document, as it does those Android mounts for a provider that answers their reads.
    #[cfg(target_os = "linux")]
    fn read_by_a_helper(fixture: &mut Fixture, limit: Duration) -> ThreadHelper {
        let helper = ThreadHelper::default();
        let served_under = fixture.documents.folder.path();
        let files = ProviderFiles::read_by(&helper, served_under, PROVIDER, limit);
        fixture.tree.copies = StreamedCopies::new(files, fixture.copies.path().to_path_buf());
        helper
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn has_a_helper_read_a_document_whose_provider_answers_its_reads() {
        let mut fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        fixture.documents.hides_stamps.store(true, Ordering::SeqCst);
        read_by_a_helper(&mut fixture, GENEROUS_WAIT);
        let book = in_tree("a.cbz");

        let file = fixture.tree.open(&book).unwrap();

        assert!(file.is_served());
        assert_eq!(read_all(file), BOOK);
        assert_eq!(fixture.tree.file_version(&book).unwrap(), None);
        assert!(matches!(
            fixture.tree.details(&book).unwrap(),
            Details::File { size, .. } if size == BOOK.len() as u64
        ));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn asks_once_for_a_document_whose_provider_falls_silent() {
        let mut fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        fixture.tree.entries(&in_tree("")).unwrap();
        read_by_a_helper(&mut fixture, Duration::from_millis(50)).stall(PROVIDER);

        let given_up = fixture.tree.open(&in_tree("a.cbz"));

        assert_eq!(given_up.unwrap_err().kind(), io::ErrorKind::TimedOut);
        assert_eq!(fixture.documents.opens.load(Ordering::SeqCst), 1);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn is_silent_while_its_provider_leaves_a_read_of_a_helper_unanswered() {
        let mut fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        fixture.tree.entries(&in_tree("")).unwrap();
        let helper = read_by_a_helper(&mut fixture, GENEROUS_WAIT);
        helper.stall(PROVIDER);

        thread::scope(|scope| {
            let opening = scope.spawn(|| fixture.tree.open(&in_tree("a.cbz")));
            assert!(wait_until(GENEROUS_WAIT, || {
                fixture.tree.silent_for() > Some(Duration::from_millis(50))
            }));
            helper.free(PROVIDER);
            opening.join().unwrap().unwrap();
        });

        assert_eq!(fixture.tree.silent_for(), None);
    }

    #[test]
    fn lists_a_folder_again_that_took_too_long_once() {
        let fixture = Fixture::new();
        fixture.write("Series/a.cbz", BOOK);
        fixture.tree.entries(&in_tree("")).unwrap();
        fixture.documents.time_out_on_the_next_listing();

        let entries = fixture.tree.entries(&in_tree("Series")).unwrap();

        assert_eq!(names_in(&entries), ["a.cbz"]);
    }

    #[test]
    fn opens_a_document_whose_folder_took_too_long_to_list_once() {
        let fixture = Fixture::new();
        fixture.write("Series/a.cbz", BOOK);
        fixture.tree.entries(&in_tree("")).unwrap();
        fixture.documents.time_out_on_the_next_listing();

        let file = fixture.tree.open(&in_tree("Series/a.cbz")).unwrap();

        assert_eq!(read_all(file), BOOK);
    }

    #[test]
    fn reports_a_second_document_with_the_same_name_as_unreadable() {
        let fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        fixture.write("b.cbz", BOOK);
        fixture.documents.serve_as("b.cbz", "a.cbz");

        let entries = fixture.tree.entries(Path::new(TREE_NAME)).unwrap();

        let unreadable = EntryKind::Unreadable(io::ErrorKind::InvalidData);
        assert_eq!(
            entries,
            [entry("a.cbz", unreadable), entry("a.cbz", unreadable)]
        );
    }

    #[test]
    fn reports_a_name_with_a_slash_as_unreadable() {
        let fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        fixture.documents.serve_as("a.cbz", "Series/a.cbz");

        let entries = fixture.tree.entries(Path::new(TREE_NAME)).unwrap();

        assert_eq!(
            entries,
            [entry(
                "Series/a.cbz",
                EntryKind::Unreadable(io::ErrorKind::InvalidData)
            )]
        );
    }

    #[test]
    fn passes_a_lost_grant_through_as_permission_denied() {
        let fixture = Fixture::new();
        fixture.documents.fail_with(io::ErrorKind::PermissionDenied);

        let listed = fixture.tree.entries(Path::new(TREE_NAME));

        assert_eq!(listed.unwrap_err().kind(), io::ErrorKind::PermissionDenied);
    }

    #[test]
    fn lists_again_only_the_listings_it_let_go_once_they_outgrew_their_room() {
        let mut fixture = Fixture::new();
        fixture.tree = fixture.tree.with_listing_room(4);
        for folder in ["f0", "f1", "f2"] {
            fixture.write(&format!("{folder}/1.cbz"), BOOK);
        }
        for folder in [TREE_NAME, "Comics/f0", "Comics/f1"] {
            fixture.tree.entries(Path::new(folder)).unwrap();
        }
        let listed = fixture.listings();

        fixture.tree.details(&in_tree("f1/1.cbz")).unwrap();
        let after_kept = fixture.listings();
        fixture.tree.details(&in_tree("f0/1.cbz")).unwrap();

        assert_eq!(after_kept, listed);
        assert_eq!(fixture.listings(), listed + 1);
    }

    #[test]
    fn deleting_a_document_in_a_tree_removes_it_and_the_next_listing_no_longer_shows_it() {
        let fixture = Fixture::new();
        let file = fixture.write("a.cbz", BOOK);
        fixture.write("b.cbz", BOOK);
        fixture.tree.entries(Path::new(TREE_NAME)).unwrap();
        fixture.tree.details(&in_tree("a.cbz")).unwrap();

        fixture.tree.remove(&in_tree("a.cbz")).unwrap();

        let details = fixture.tree.details(&in_tree("a.cbz"));
        let entries = fixture.tree.entries(Path::new(TREE_NAME)).unwrap();
        assert_eq!(details.unwrap_err().kind(), io::ErrorKind::NotFound);
        assert_eq!(entries, [entry("b.cbz", EntryKind::File { size: 4 })]);
        assert!(!file.exists());
    }

    #[test]
    fn a_refused_delete_passes_its_failure_through_and_keeps_the_document() {
        let fixture = Fixture::new();
        let file = fixture.write("a.cbz", BOOK);
        fixture
            .documents
            .refuse_deletes_with(io::ErrorKind::PermissionDenied);

        let removed = fixture.tree.remove(&in_tree("a.cbz"));

        assert_eq!(removed.unwrap_err().kind(), io::ErrorKind::PermissionDenied);
        assert!(file.is_file());
        assert!(fixture.tree.details(&in_tree("a.cbz")).is_ok());
    }

    #[test]
    fn deleting_a_document_the_provider_no_longer_holds_is_not_found() {
        let fixture = Fixture::new();
        let file = fixture.write("a.cbz", BOOK);
        fixture.tree.details(&in_tree("a.cbz")).unwrap();
        fs::remove_file(file).unwrap();

        let removed = fixture.tree.remove(&in_tree("a.cbz"));

        assert_eq!(removed.unwrap_err().kind(), io::ErrorKind::NotFound);
    }

    #[test]
    fn deleting_a_name_the_tree_never_listed_is_not_found_and_asks_the_provider_for_nothing() {
        let fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);

        let removed = fixture.tree.remove(&in_tree("b.cbz"));

        assert_eq!(removed.unwrap_err().kind(), io::ErrorKind::NotFound);
        assert_eq!(fixture.deletes(), 0);
    }

    #[test]
    fn deleting_a_folder_is_refused_and_asks_the_provider_for_nothing() {
        let fixture = Fixture::new();
        fixture.write("Series/a.cbz", BOOK);

        let removed = fixture.tree.remove(&in_tree("Series"));

        assert_eq!(removed.unwrap_err().kind(), io::ErrorKind::IsADirectory);
        assert_eq!(fixture.deletes(), 0);
    }

    #[test]
    fn deleting_a_folder_book_is_refused_and_asks_the_provider_for_nothing() {
        let fixture = Fixture::new();
        fixture.write("Series/Ch 01/1.png", BOOK);

        let removed = fixture.tree.remove(&in_tree("Series/Ch 01"));

        assert_eq!(removed.unwrap_err().kind(), io::ErrorKind::IsADirectory);
        assert_eq!(fixture.deletes(), 0);
    }

    #[test]
    fn deleting_a_document_whose_name_is_listed_twice_is_refused_and_deletes_neither() {
        let fixture = Fixture::new();
        let first = fixture.write("a.cbz", BOOK);
        let second = fixture.write("b.cbz", BOOK);
        fixture.documents.serve_as("b.cbz", "a.cbz");

        let removed = fixture.tree.remove(&in_tree("a.cbz"));

        assert_eq!(removed.unwrap_err().kind(), io::ErrorKind::InvalidData);
        assert_eq!(fixture.deletes(), 0);
        assert!(first.is_file() && second.is_file());
    }

    #[test]
    fn lists_a_folder_again_after_a_delete_the_provider_refused() {
        let fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);
        fixture.tree.details(&in_tree("a.cbz")).unwrap();
        fixture
            .documents
            .refuse_deletes_with(io::ErrorKind::PermissionDenied);
        fixture.tree.remove(&in_tree("a.cbz")).unwrap_err();
        let listed = fixture.listings();

        fixture.tree.details(&in_tree("a.cbz")).unwrap();

        assert_eq!(fixture.listings(), listed + 1);
    }

    #[test]
    fn deleting_a_path_outside_the_tree_is_not_found_and_asks_the_provider_for_nothing() {
        let fixture = Fixture::new();
        fixture.write("a.cbz", BOOK);

        let removed = fixture.tree.remove(Path::new("Elsewhere/a.cbz"));

        assert_eq!(removed.unwrap_err().kind(), io::ErrorKind::NotFound);
        assert_eq!(fixture.deletes(), 0);
    }
}
