use omnileaf_db::catalog::{Numbering, Sourced, ValueSource};

use serde::Serialize;
use specta::Type;

use crate::{NumberRange, missing_volumes::volumes_held};

const DISPLAYED_RANGES: usize = 12;
const THOUSANDTHS_PER_NUMBER: u32 = 1000;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesNumbering {
    pub volumes: NumberRangeSummary,
    pub loose_chapters: NumberRangeSummary,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NumberRangeSummary {
    pub ranges: Vec<NumberRange>,
    pub more_ranges: u32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct NumberSources {
    pub(crate) volumes: Option<ValueSource>,
    pub(crate) loose_chapters: Option<ValueSource>,
}

#[derive(Clone, Copy, Debug, Default)]
struct SourceTally {
    folder_name: u32,
    file_name: u32,
    files: u32,
}

impl SeriesNumbering {
    pub(crate) fn from_placed(placed: &[Numbering]) -> (Self, NumberSources) {
        let mut volumes = Vec::new();
        let mut loose_chapters = Vec::new();
        for numbering in placed {
            if let Some(held) = volumes_held(numbering) {
                volumes.push(Sourced {
                    value: held.value.into(),
                    source: held.source,
                });
            } else if let Numbering::Chapter {
                volume: None,
                number: Some(chapter),
            } = numbering
            {
                loose_chapters.push(Sourced {
                    value: chapter.value.into(),
                    source: chapter.source,
                });
            }
        }
        let (volumes, volume_source) = NumberRangeSummary::summed(volumes);
        let (loose_chapters, chapter_source) = NumberRangeSummary::summed(loose_chapters);
        (
            Self {
                volumes,
                loose_chapters,
            },
            NumberSources {
                volumes: volume_source,
                loose_chapters: chapter_source,
            },
        )
    }
}

impl SourceTally {
    const fn count(&mut self, source: ValueSource) {
        let counted = match source {
            ValueSource::FolderName => &mut self.folder_name,
            ValueSource::FileName => &mut self.file_name,
            ValueSource::Files => &mut self.files,
        };
        *counted = counted.saturating_add(1);
    }

    fn most_shared(self) -> Option<ValueSource> {
        [
            (ValueSource::FolderName, self.folder_name),
            (ValueSource::FileName, self.file_name),
            (ValueSource::Files, self.files),
        ]
        .into_iter()
        .filter(|&(_, count)| count > 0)
        .max_by_key(|&(source, count)| (count, precedence(source)))
        .map(|(source, _)| source)
    }
}

/// The order a book's own numbers win in when its sources compete, as `number_book` applies it: the files over the file name over the folder name.
const fn precedence(source: ValueSource) -> u8 {
    match source {
        ValueSource::FolderName => 0,
        ValueSource::FileName => 1,
        ValueSource::Files => 2,
    }
}

impl NumberRangeSummary {
    /// Merges the held numbers into runs and names the source most distinct numbers share, each number voting once with the source most of the books holding it share.
    fn summed(mut held: Vec<Sourced<NumberRange>>) -> (Self, Option<ValueSource>) {
        held.sort_unstable_by_key(|held| (held.value.first, held.value.last));
        let mut summary = Self::default();
        let mut votes = SourceTally::default();
        let mut run: Option<NumberRange> = None;
        let mut number: Option<(NumberRange, SourceTally)> = None;
        for Sourced { value, source } in held {
            match &mut number {
                Some((counted, books)) if *counted == value => books.count(source),
                _ => {
                    if let Some(vote) = number.and_then(|(_, books)| books.most_shared()) {
                        votes.count(vote);
                    }
                    let mut books = SourceTally::default();
                    books.count(source);
                    number = Some((value, books));
                }
            }
            run = match run {
                Some(current) if touches(current, value) => Some(NumberRange {
                    first: current.first,
                    last: current.last.max(value.last),
                }),
                Some(current) => {
                    summary.push(current);
                    Some(value)
                }
                None => Some(value),
            };
        }
        if let Some(vote) = number.and_then(|(_, books)| books.most_shared()) {
            votes.count(vote);
        }
        if let Some(current) = run {
            summary.push(current);
        }
        (summary, votes.most_shared())
    }

    fn push(&mut self, range: NumberRange) {
        if self.ranges.len() < DISPLAYED_RANGES {
            self.ranges.push(range);
        } else {
            self.more_ranges = self.more_ranges.saturating_add(1);
        }
    }
}

fn touches(current: NumberRange, next: NumberRange) -> bool {
    next.first <= current.last
        || (current.last.0.is_multiple_of(THOUSANDTHS_PER_NUMBER)
            && current.last.0.checked_add(THOUSANDTHS_PER_NUMBER) == Some(next.first.0))
}
