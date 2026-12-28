#![expect(
    clippy::unwrap_used,
    reason = "the books are generated in memory, so a failed set-up should stop the test"
)]

use std::{
    io,
    ops::ControlFlow,
    path::Path,
    sync::{
        Arc, Condvar, Mutex,
        atomic::{AtomicUsize, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, SystemTime},
};

use omnileaf_formats::{
    Book, Details, Entry, FormatError, Limits, ServedFile, Storage, StoredFile, salvage_book_in,
};
use omnileaf_testkit::{
    ArchiveEntry, Compression, GENEROUS_WAIT, Packing, cb7, cbz, cut_inside_entry,
    incompressible_bytes,
};

const PAGE_BYTES: usize = 70_000;
const PAGES: u64 = 3;
const COMIC_INFO: &[u8] = b"<ComicInfo><Series>Sample Series 01</Series></ComicInfo>";
const BOOK: &str = "book";
const LONG_ENOUGH_TO_OVERLAP: Duration = Duration::from_millis(20);

const SHELF: &str = "shelf.test";
const ATTIC: &str = "attic.test";
const CELLAR: &str = "cellar.test";

/// Serves one book from memory and answers only its first `answered` reads.
#[derive(Debug)]
struct Provider {
    name: &'static str,
    book: Vec<u8>,
    answered: usize,
    reads: AtomicUsize,
}

#[derive(Debug)]
struct ServedBytes(Arc<Provider>);

impl Provider {
    fn answering(book: &[u8], answered: usize) -> Arc<Self> {
        Self::named(SHELF, book, answered)
    }

    fn named(name: &'static str, book: &[u8], answered: usize) -> Arc<Self> {
        Arc::new(Self {
            name,
            book: book.to_vec(),
            answered,
            reads: AtomicUsize::new(0),
        })
    }

    fn storage(self: &Arc<Self>) -> Arc<dyn Storage> {
        Arc::new(OneServedFile(Arc::clone(self)))
    }
}

impl ServedFile for ServedBytes {
    fn provider(&self) -> &str {
        self.0.name
    }

    fn size(&self) -> u64 {
        self.0.book.len() as u64
    }

    fn modified(&self) -> Option<SystemTime> {
        None
    }

    fn read_at(&mut self, offset: u64, buffer: &mut [u8]) -> io::Result<usize> {
        if self.0.reads.fetch_add(1, Ordering::SeqCst) >= self.0.answered {
            return Err(io::Error::new(io::ErrorKind::TimedOut, "no answer"));
        }
        let start = usize::try_from(offset).unwrap().min(self.0.book.len());
        io::Read::read(&mut self.0.book.get(start..).unwrap_or_default(), buffer)
    }
}

#[derive(Debug)]
struct OneServedFile(Arc<Provider>);

impl Storage for OneServedFile {
    fn entries(&self, _folder: &Path) -> io::Result<Vec<Entry>> {
        Err(io::ErrorKind::NotADirectory.into())
    }

    fn details(&self, _path: &Path) -> io::Result<Details> {
        Ok(Details::File {
            size: self.0.book.len() as u64,
            modified: None,
        })
    }

    fn open(&self, _file: &Path) -> io::Result<StoredFile> {
        Ok(StoredFile::served(Box::new(ServedBytes(Arc::clone(
            &self.0,
        )))))
    }
}

fn entry(name: &str, bytes: Vec<u8>) -> ArchiveEntry {
    ArchiveEntry {
        name: name.to_owned(),
        bytes,
    }
}

fn entries() -> Vec<ArchiveEntry> {
    (0..PAGES)
        .map(|page| {
            let mut bytes = b"\x89PNG\r\n\x1a\n".to_vec();
            bytes.extend(incompressible_bytes(page, PAGE_BYTES));
            entry(&format!("{page}.png"), bytes)
        })
        .chain([entry("ComicInfo.xml", COMIC_INFO.to_vec())])
        .collect()
}

fn books() -> Vec<(&'static str, Vec<u8>)> {
    let stored = cbz(&entries(), Compression::Stored).unwrap();
    let mut books = vec![
        ("cut short", cut_inside_entry(&stored, 2).unwrap()),
        ("stored", stored),
        ("deflated", cbz(&entries(), Compression::Deflated).unwrap()),
        ("solid 7z", cb7(&entries(), Packing::Solid).unwrap()),
        ("7z", cb7(&entries(), Packing::PerEntry).unwrap()),
    ];
    #[cfg(feature = "rar")]
    books.extend(rar_books());
    books
}

#[cfg(feature = "rar")]
fn rar_books() -> [(&'static str, Vec<u8>); 3] {
    use omnileaf_testkit::{RarFormat, RarOptions, cbr};

    let stored = |format| cbr(&entries(), &RarOptions::of(format)).unwrap();
    [
        ("rar 4", stored(RarFormat::RAR4)),
        ("rar 5", stored(RarFormat::RAR5)),
        (
            "solid rar",
            include_bytes!("rar_fixtures/rar5-solid.cbr").to_vec(),
        ),
    ]
}

type Read = (Vec<Vec<u8>>, Vec<Vec<u8>>, String, Option<String>);

fn open(storage: &Arc<dyn Storage>) -> Result<Book, FormatError> {
    salvage_book_in(storage, Path::new(BOOK), &Limits::default())
}

fn read_all(storage: &Arc<dyn Storage>) -> Result<Read, FormatError> {
    let mut book = open(storage)?;
    let series = book.comic_info()?.and_then(|info| info.series);
    let each = (0..book.pages().len())
        .map(|index| book.read_page(index))
        .collect::<Result<_, _>>()?;
    let mut every = Vec::new();
    book.read_every_page(|index, page| {
        every.push((index, page));
        ControlFlow::Continue(())
    })?;
    every.sort();
    let every = every.into_iter().map(|(_, page)| page).collect();
    let names = format!("{:?} {:?}", book.fingerprint()?, book.pages_digest()?);
    Ok((each, every, names, series))
}

#[test]
fn never_takes_a_read_its_provider_did_not_answer_for_damage() {
    for (name, book) in books() {
        let whole = Provider::answering(&book, usize::MAX);
        read_all(&whole.storage()).unwrap();
        let reads = whole.reads.load(Ordering::SeqCst);
        assert!(reads > 1, "{name} took {reads} reads");

        for answered in 0..reads {
            let failure = read_all(&Provider::answering(&book, answered).storage()).unwrap_err();

            assert!(
                matches!(&failure, FormatError::Read { source, .. } if source.kind() == io::ErrorKind::TimedOut),
                "{name} after {answered} of {reads} reads: {failure:?}"
            );
        }
    }
}

#[test]
fn asks_a_provider_nothing_more_once_a_read_went_unanswered() {
    let (_, book) = books().swap_remove(1);
    let opening = Provider::answering(&book, usize::MAX);
    open(&opening.storage()).unwrap();
    let answered = opening.reads.load(Ordering::SeqCst);
    let provider = Provider::answering(&book, answered);
    let mut opened = open(&provider.storage()).unwrap();

    let failed = [opened.read_page(0), opened.read_page(1)].map(|page| page.is_err());

    assert_eq!(failed, [true; 2]);
    assert_eq!(provider.reads.load(Ordering::SeqCst), answered + 1);
}

fn solid_book_from(provider: &'static str) -> Book {
    let solid = cb7(&entries(), Packing::Solid).unwrap();
    open(&Provider::named(provider, &solid, usize::MAX).storage()).unwrap()
}

/// How many solid archives, one from each of `providers`, were unpacked at the same time.
fn most_unpacked_at_once(providers: &[&'static str]) -> usize {
    let unpacking = (Mutex::new(0), Condvar::new());
    let most = AtomicUsize::new(0);
    thread::scope(|scope| {
        for provider in providers {
            let mut book = solid_book_from(provider);
            let (unpacking, most) = (&unpacking, &most);
            scope.spawn(move || {
                let mut is_first = true;
                book.read_every_page(|_, _| {
                    let (count, changed) = unpacking;
                    let mut count = count.lock().unwrap();
                    *count += usize::from(is_first);
                    is_first = false;
                    changed.notify_all();
                    let (count, _) = changed
                        .wait_timeout_while(count, LONG_ENOUGH_TO_OVERLAP, |count| {
                            *count < providers.len()
                        })
                        .unwrap();
                    most.fetch_max(*count, Ordering::SeqCst);
                    ControlFlow::Continue(())
                })
                .unwrap();
                *unpacking.0.lock().unwrap() -= 1;
            });
        }
    });
    most.into_inner()
}

#[test]
fn unpacks_one_solid_archive_of_a_provider_at_a_time() {
    assert_eq!(most_unpacked_at_once(&[SHELF; 2]), 1);
}

#[test]
fn unpacks_the_solid_archives_of_two_providers_at_a_time_and_no_more() {
    assert!(most_unpacked_at_once(&[SHELF, ATTIC, CELLAR]) <= 2);
}

#[test]
fn unpacks_a_solid_archive_while_another_provider_does_not_answer() {
    let (stuck, is_stuck) = mpsc::channel();
    let (answer, answered) = mpsc::channel::<()>();
    let (unpacked, is_unpacked) = mpsc::channel();
    let mut silent = solid_book_from(SHELF);
    let mut answering = solid_book_from(ATTIC);
    let silence = thread::spawn(move || {
        silent.read_every_page(|_, _| {
            stuck.send(()).unwrap();
            let _ = answered.recv();
            ControlFlow::Break(())
        })
    });
    is_stuck.recv_timeout(GENEROUS_WAIT).unwrap();

    thread::spawn(move || unpacked.send(answering.read_page(0).is_ok()));

    let while_stuck = is_unpacked.recv_timeout(GENEROUS_WAIT);
    drop(answer);
    silence.join().unwrap().unwrap();
    assert_eq!(while_stuck, Ok(true));
}

#[test]
fn scans_no_solid_served_archive_beside_its_reader() {
    let solid = cb7(&entries(), Packing::Solid).unwrap();
    let book = open(&Provider::answering(&solid, usize::MAX).storage()).unwrap();

    assert!(book.is_solid_seven_zip() && !book.can_scan_solid_in_background());
}
