use omnileaf_db::catalog::Numbering;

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

impl SeriesNumbering {
    pub(crate) fn from_placed(placed: &[Numbering]) -> Self {
        let mut volumes = Vec::new();
        let mut loose_chapters = Vec::new();
        for numbering in placed {
            if let Some((first, last)) = volumes_held(numbering) {
                volumes.push(NumberRange {
                    first: first.into(),
                    last: last.into(),
                });
            } else if let Numbering::Chapter {
                volume: None,
                number: Some(chapter),
            } = numbering
            {
                loose_chapters.push(chapter.value.into());
            }
        }
        Self {
            volumes: NumberRangeSummary::from_ranges(volumes),
            loose_chapters: NumberRangeSummary::from_ranges(loose_chapters),
        }
    }
}

impl NumberRangeSummary {
    fn from_ranges(mut ranges: Vec<NumberRange>) -> Self {
        ranges.sort_unstable_by_key(|range| range.first);
        let mut sorted = ranges.into_iter();
        let mut summary = Self::default();
        let Some(mut current) = sorted.next() else {
            return summary;
        };
        for next in sorted {
            if touches(current, next) {
                current.last = current.last.max(next.last);
            } else {
                summary.push(current);
                current = next;
            }
        }
        summary.push(current);
        summary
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
