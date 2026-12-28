use std::{
    cell::Cell,
    collections::HashMap,
    io::{self, Read},
    ops::{ControlFlow, Range},
    sync::{Arc, Mutex, MutexGuard, PoisonError},
};

use omnileaf_db::catalog::{BookFileId, PageDimensions};
use omnileaf_formats::{Book, FormatError, SevenZipBook};
use omnileaf_imaging::{ImagingError, page_size};
use tokio::sync::oneshot::{self, error::TryRecvError};

use crate::{
    describe_error,
    lane::{Job, JobQueue},
    open_books::{BookFileAt, OpenBook, ScanStart, SizeScanMode},
};

/// Each page's size in reading order, unknown for a page whose header couldn't be read or wasn't yet.
pub(crate) type PageSizes = Vec<Option<PageDimensions>>;

/// Enough of a page for its header to give its size, unless metadata comes first and pushes the header further in.
const SIZE_PROBE_BYTES: u64 = 32 * 1024;
const PAGES_KEPT_BEHIND: usize = 1;
const IMMEDIATE_SCAN_ATTEMPTS: usize = 3;

pub(crate) fn opening_window(start: usize, ahead: usize, page_count: usize) -> Range<usize> {
    let end = start
        .saturating_add(ahead)
        .saturating_add(1)
        .min(page_count);
    start.saturating_sub(PAGES_KEPT_BEHIND).min(end)..end
}

#[derive(Clone)]
pub(crate) struct SizeWindow {
    range: Range<usize>,
    failures: Vec<usize>,
}

impl SizeWindow {
    pub(crate) fn len(&self) -> usize {
        self.range.len().saturating_sub(self.failures.len())
    }

    fn contains(&self, index: usize) -> bool {
        self.range.contains(&index) && !self.failures.contains(&index)
    }
}

/// Fails only when the pages didn't come, since the sizes of the pages that did would be kept as all there is to learn.
pub(crate) fn probe_window(
    book: &mut Book,
    window: Range<usize>,
) -> Result<(PageSizes, SizeWindow), FormatError> {
    measure_window(book, window, &|| false)
}

fn measure_window(
    book: &mut Book,
    range: Range<usize>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(PageSizes, SizeWindow), FormatError> {
    let is_solid = book.is_solid_seven_zip();
    let mut sizes = vec![None; book.pages().len()];
    let mut failures = Vec::new();
    for (index, size) in sizes
        .iter_mut()
        .enumerate()
        .take(range.end)
        .skip(range.start)
    {
        if cancelled() {
            break;
        }
        match read_size(book, index) {
            Ok(dimensions) => *size = Some(dimensions),
            Err(ProbeError::Archive(error)) if error.has_timed_out() => return Err(error),
            Err(error) => {
                tracing::debug!(index, error = %describe_error(&error), "read the size of a page");
                if matches!(&error, ProbeError::Archive(error) if is_solid || error.is_failed_read())
                {
                    failures.push(index);
                }
            }
        }
    }
    Ok((sizes, SizeWindow { range, failures }))
}

pub(crate) fn probe_window_unless_cancelled(
    book: &mut Book,
    range: Range<usize>,
    cancelled: &dyn Fn() -> bool,
) -> Option<(PageSizes, SizeWindow)> {
    if book.is_solid_seven_zip() {
        let probes = measure_window(book, range, cancelled).ok()?;
        return (!cancelled()).then_some(probes);
    }
    let mut sizes = vec![None; book.pages().len()];
    for (index, size) in sizes
        .iter_mut()
        .enumerate()
        .take(range.end)
        .skip(range.start)
    {
        if cancelled() {
            return None;
        }
        let bytes = book.read_page_start(index, SIZE_PROBE_BYTES).ok()?;
        let dimensions = page_size(&bytes).ok()?;
        *size = Some(PageDimensions {
            width: dimensions.width,
            height: dimensions.height,
        });
    }
    Some((
        sizes,
        SizeWindow {
            range,
            failures: Vec::new(),
        },
    ))
}

struct SizesBeingRead {
    sizes: PageSizes,
    unread: usize,
    done: Option<oneshot::Sender<PageSizes>>,
}

impl SizesBeingRead {
    fn read(&mut self, index: usize, size: Option<PageDimensions>) {
        if let Some(slot) = self.sizes.get_mut(index) {
            *slot = size;
        }
        self.unread = self.unread.saturating_sub(1);
        if self.unread == 0 {
            self.hand_over();
        }
    }

    /// Leaves the sizes to be read the next time the book opens.
    fn give_up(&mut self) {
        self.done = None;
    }

    fn hand_over(&mut self) {
        if let Some(done) = self.done.take()
            && done.send(std::mem::take(&mut self.sizes)).is_err()
        {
            tracing::trace!("the router stopped waiting for a book's page sizes");
        }
    }
}

pub(crate) fn one_size_read_per_page(
    opened: &OpenBook,
    sizes: PageSizes,
    window: &SizeWindow,
    done: oneshot::Sender<PageSizes>,
) -> Vec<Job> {
    let unread: Vec<usize> = (0..sizes.len())
        .filter(|index| !window.contains(*index))
        .collect();
    let mut reading = SizesBeingRead {
        sizes,
        unread: unread.len(),
        done: Some(done),
    };
    if unread.is_empty() {
        reading.hand_over();
        return Vec::new();
    }
    let reading = Arc::new(Mutex::new(reading));
    unread
        .into_iter()
        .map(|index| -> Job {
            let opened = opened.clone();
            let reading = Arc::clone(&reading);
            Box::new(move || {
                let size = read_size(&mut opened.lock(), index);
                let mut reading = reading.lock().unwrap_or_else(PoisonError::into_inner);
                match size {
                    Err(ProbeError::Archive(error)) if error.is_failed_read() => reading.give_up(),
                    size => reading.read(index, known_size(index, size)),
                }
            })
        })
        .collect()
}

#[derive(Default)]
pub(crate) struct SizeScan(pub(crate) Option<Job>);

impl JobQueue for SizeScan {
    fn next(&mut self) -> Option<Job> {
        self.0.take()
    }
}

#[cfg(test)]
pub(crate) type SizeScanObserver = Arc<dyn Fn(usize) + Send + Sync>;

pub(crate) struct SolidSizeScan {
    pub(crate) sizes: PageSizes,
    pub(crate) window: SizeWindow,
    pub(crate) fill: PendingSizeScan,
    #[cfg(test)]
    pub(crate) observer: Option<SizeScanObserver>,
}

impl SolidSizeScan {
    pub(crate) fn scan(self, opened: &OpenBook, is_left: impl Fn() -> bool) {
        let Self {
            sizes,
            window,
            fill,
            #[cfg(test)]
            observer,
        } = self;
        let cancelled = || fill.is_closed() || is_left() || opened.is_displaced();
        if cancelled() {
            return;
        }
        let mut probe = SizeProbe {
            remaining: sizes.len().saturating_sub(window.len()),
            seen: (0..sizes.len())
                .map(|index| window.contains(index))
                .collect(),
            sizes,
            #[cfg(test)]
            observer,
        };
        let outcome = match opened.size_scan() {
            Some(SizeScanMode::Concurrent) => {
                let Some(mut scan) = opened.lock().solid_page_scan() else {
                    return;
                };
                probe.read(&mut scan, cancelled)
            }
            Some(SizeScanMode::Exclusive(_)) => probe.read_exclusively(opened, cancelled),
            None => return,
        };
        if outcome == ScanOutcome::Complete && !cancelled() {
            fill.publish(probe.sizes);
        }
    }
}

struct SizeProbe {
    sizes: PageSizes,
    seen: Vec<bool>,
    remaining: usize,
    #[cfg(test)]
    observer: Option<SizeScanObserver>,
}

#[derive(PartialEq, Eq)]
enum ScanOutcome {
    Complete,
    Interrupted,
    Incomplete,
}

impl SizeProbe {
    fn read_exclusively(&mut self, opened: &OpenBook, cancelled: impl Fn() -> bool) -> ScanOutcome {
        let Some(SizeScanMode::Exclusive(foreground)) = opened.size_scan() else {
            return ScanOutcome::Incomplete;
        };
        let mut attempts = 0_usize;
        loop {
            let start = if attempts < IMMEDIATE_SCAN_ATTEMPTS {
                ScanStart::WhenIdle
            } else {
                ScanStart::AfterQuiet
            };
            let Some(mut book) = opened.lock_for_exclusive_scan(start, &cancelled) else {
                return ScanOutcome::Interrupted;
            };
            let Book::SevenZip(scan) = &mut *book else {
                return ScanOutcome::Incomplete;
            };
            match self.read(scan, || cancelled() || foreground.is_wanted()) {
                ScanOutcome::Interrupted => attempts = attempts.saturating_add(1),
                outcome @ (ScanOutcome::Complete | ScanOutcome::Incomplete) => return outcome,
            }
        }
    }

    fn read(&mut self, scan: &mut SevenZipBook, cancelled: impl Fn() -> bool) -> ScanOutcome {
        let was_cancelled = Cell::new(false);
        let stop = || {
            let stopping = was_cancelled.get() || cancelled();
            was_cancelled.set(stopping);
            stopping
        };
        let mut failed = false;
        let _: ControlFlow<()> = scan.read_page_streams(stop, |read| {
            match read {
                Ok((index, contents)) => {
                    if let Err(error) = self.read_header(index, contents) {
                        failed = true;
                        tracing::debug!(index, error = %describe_error(&error), "read the size of a page");
                    }
                }
                Err(error) => {
                    failed = true;
                    tracing::debug!(error = %describe_error(&error), "read a block of page sizes");
                }
            }
            if self.remaining == 0 {
                ControlFlow::Break(())
            } else {
                ControlFlow::Continue(())
            }
        });
        if !failed && self.remaining == 0 {
            ScanOutcome::Complete
        } else if stop() {
            ScanOutcome::Interrupted
        } else {
            ScanOutcome::Incomplete
        }
    }

    fn read_header(&mut self, index: usize, contents: &mut dyn Read) -> Result<(), ProbeError> {
        let Some((seen @ false, size)) = self.seen.get_mut(index).zip(self.sizes.get_mut(index))
        else {
            return Ok(());
        };
        *size = match probe_stream(contents) {
            Ok(dimensions) => Some(dimensions),
            Err(error @ ProbeError::Header(_)) => {
                tracing::debug!(index, error = %describe_error(&error), "read the size of a page");
                None
            }
            Err(error @ (ProbeError::Read(_) | ProbeError::Archive(_))) => return Err(error),
        };
        *seen = true;
        self.remaining -= 1;
        #[cfg(test)]
        if let Some(observer) = &self.observer {
            observer(index);
        }
        Ok(())
    }
}

#[derive(Debug, thiserror::Error)]
enum ProbeError {
    #[error("read the page from its archive")]
    Archive(#[from] FormatError),
    #[error("read the page's header bytes")]
    Read(#[from] io::Error),
    #[error("find dimensions in the page's header")]
    Header(#[from] ImagingError),
}

fn probe_stream(contents: &mut dyn Read) -> Result<PageDimensions, ProbeError> {
    let mut bytes = Vec::new();
    (&mut *contents)
        .take(SIZE_PROBE_BYTES)
        .read_to_end(&mut bytes)?;
    let size = match page_size(&bytes) {
        Err(ImagingError::Truncated) => {
            contents.read_to_end(&mut bytes)?;
            page_size(&bytes)?
        }
        result => result?,
    };
    Ok(PageDimensions {
        width: size.width,
        height: size.height,
    })
}

fn known_size(index: usize, size: Result<PageDimensions, ProbeError>) -> Option<PageDimensions> {
    size.inspect_err(|error| {
        tracing::debug!(index, error = %describe_error(error), "read the size of a page");
    })
    .ok()
}

fn read_size(book: &mut Book, index: usize) -> Result<PageDimensions, ProbeError> {
    let start = book.read_page_start(index, SIZE_PROBE_BYTES)?;
    let size = match page_size(&start) {
        Err(ImagingError::Truncated) => page_size(&book.read_page(index)?)?,
        read => read?,
    };
    Ok(PageDimensions {
        width: size.width,
        height: size.height,
    })
}

pub(crate) struct SizeFill {
    pub(crate) file: BookFileId,
    pub(crate) sizes: oneshot::Receiver<PageSizes>,
    scan: Option<Arc<()>>,
}

#[derive(Clone, Default)]
pub(crate) struct SizeFills(Arc<Mutex<HashMap<BookFileAt, SizeFill>>>);

pub(crate) struct PendingSizeScan {
    book: BookFileAt,
    fills: SizeFills,
    owner: Arc<()>,
    done: Option<oneshot::Sender<PageSizes>>,
}

impl PendingSizeScan {
    fn is_closed(&self) -> bool {
        self.done.as_ref().is_none_or(oneshot::Sender::is_closed)
    }

    fn publish(mut self, sizes: PageSizes) {
        if let Some(done) = self.done.take()
            && done.send(sizes).is_err()
        {
            tracing::trace!("the router stopped waiting for a book's page sizes");
        }
    }
}

impl Drop for PendingSizeScan {
    fn drop(&mut self) {
        if self.done.is_some() {
            let mut fills = self.fills.fills();
            let owns_entry = fills
                .get(&self.book)
                .and_then(|fill| fill.scan.as_ref())
                .is_some_and(|owner| Arc::ptr_eq(owner, &self.owner));
            if owns_entry {
                fills.remove(&self.book);
            }
        }
    }
}

impl SizeFills {
    pub(crate) fn clear(&self) {
        self.fills().clear();
    }

    pub(crate) fn insert(
        &self,
        book: BookFileAt,
        file: BookFileId,
        sizes: oneshot::Receiver<PageSizes>,
    ) {
        self.fills().insert(
            book,
            SizeFill {
                file,
                sizes,
                scan: None,
            },
        );
    }

    pub(crate) fn start_scan(&self, book: BookFileAt, file: BookFileId) -> PendingSizeScan {
        let owner = Arc::new(());
        let (done, sizes) = oneshot::channel();
        self.fills().insert(
            book,
            SizeFill {
                file,
                sizes,
                scan: Some(Arc::clone(&owner)),
            },
        );
        PendingSizeScan {
            book,
            fills: self.clone(),
            owner,
            done: Some(done),
        }
    }

    pub(crate) fn take(&self, book: BookFileAt) -> Option<SizeFill> {
        self.fills().remove(&book)
    }

    pub(crate) fn take_finished(&self, book: BookFileAt) -> Option<(BookFileId, PageSizes)> {
        let mut fills = self.fills();
        let fill = fills.get_mut(&book)?;
        match fill.sizes.try_recv() {
            Ok(sizes) => {
                let stored_as = fill.file;
                fills.remove(&book);
                Some((stored_as, sizes))
            }
            Err(TryRecvError::Empty) => None,
            Err(TryRecvError::Closed) => {
                fills.remove(&book);
                None
            }
        }
    }

    fn fills(&self) -> MutexGuard<'_, HashMap<BookFileAt, SizeFill>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drops_only_the_abandoned_scan_and_keeps_a_published_replacement() {
        use omnileaf_sync_proto::{BookId, Fingerprint, ImageEntry};

        let fills = SizeFills::default();
        let file = BookFileId::UNSTORED;
        let book = BookFileAt {
            book: BookId::local(&Fingerprint::pmf1([ImageEntry { crc32: 3, size: 1 }]).unwrap()),
            rev: 1,
        };
        let cancelled = fills.start_scan(book, file);

        drop(cancelled);
        assert!(fills.take(book).is_none());
        let older = fills.start_scan(book, file);
        let newer = fills.start_scan(book, file);
        drop(older);
        newer.publish(vec![None]);

        assert_eq!(fills.take_finished(book), Some((file, vec![None])));
    }

    #[test]
    fn reads_the_page_before_the_start_the_start_and_the_pages_ahead_first() {
        let windows = [
            opening_window(10, 4, 30),
            opening_window(0, 4, 30),
            opening_window(28, 4, 30),
            opening_window(0, 4, 0),
        ];

        assert_eq!(windows, [9..15, 0..5, 27..30, 0..0]);
    }
}
