use std::collections::BTreeSet;

const THOUSANDTHS_PER_VOLUME: u32 = 1000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct VolumesRead {
    pub volumes: u32,
    pub read: u32,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct HeldVolumes {
    pub(crate) first: u32,
    pub(crate) last: u32,
    pub(crate) is_read: bool,
}

#[derive(Default)]
struct Held {
    whole: Vec<(u32, u32)>,
    fractions: BTreeSet<u32>,
}

impl Held {
    fn add(&mut self, book: HeldVolumes) {
        let first = book.first.div_ceil(THOUSANDTHS_PER_VOLUME);
        let last = book.last / THOUSANDTHS_PER_VOLUME;
        if first <= last {
            self.whole.push((first, last));
        } else {
            self.fractions.insert(book.first);
        }
    }

    fn merged(mut self) -> (Vec<(u32, u32)>, BTreeSet<u32>) {
        self.whole.sort_unstable();
        let mut merged: Vec<(u32, u32)> = Vec::with_capacity(self.whole.len());
        for (first, last) in self.whole {
            match merged.last_mut() {
                Some(previous) if first <= previous.1.saturating_add(1) => {
                    previous.1 = previous.1.max(last);
                }
                _ => merged.push((first, last)),
            }
        }
        (merged, self.fractions)
    }
}

fn length(spans: &[(u32, u32)]) -> u64 {
    spans
        .iter()
        .map(|&(first, last)| u64::from(last - first) + 1)
        .sum()
}

fn overlap(left: &[(u32, u32)], right: &[(u32, u32)]) -> u64 {
    let (mut l, mut r, mut shared) = (0, 0, 0);
    while let (Some(&(l_first, l_last)), Some(&(r_first, r_last))) = (left.get(l), right.get(r)) {
        let (first, last) = (l_first.max(r_first), l_last.min(r_last));
        if first <= last {
            shared += u64::from(last - first) + 1;
        }
        if l_last < r_last {
            l += 1;
        } else {
            r += 1;
        }
    }
    shared
}

fn counted(total: u64) -> u32 {
    u32::try_from(total).unwrap_or(u32::MAX)
}

impl VolumesRead {
    pub(crate) fn counted(books: &[HeldVolumes]) -> Self {
        let (mut every, mut read, mut unread) = (Held::default(), Held::default(), Held::default());
        for &book in books {
            every.add(book);
            if book.is_read {
                read.add(book);
            } else {
                unread.add(book);
            }
        }
        let (every_whole, every_fractions) = every.merged();
        let (read_whole, read_fractions) = read.merged();
        let (unread_whole, unread_fractions) = unread.merged();
        let read_fractions = read_fractions.difference(&unread_fractions).count();
        Self {
            volumes: counted(length(&every_whole) + every_fractions.len() as u64),
            read: counted(
                length(&read_whole) - overlap(&read_whole, &unread_whole) + read_fractions as u64,
            ),
        }
    }
}
