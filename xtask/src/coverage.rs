use std::{collections::BTreeMap, path::Path};

use anyhow::Context;

const FILE_START: &str = "SF:";
const LINE_HITS: &str = "DA:";
const FILE_END: &str = "end_of_record";
const FILE_HEADING: &str = "file";
const TOTAL: &str = "TOTAL";

/// How often the tests ran each line, by file, added up over the parts they were measured in.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct LineHits {
    files: BTreeMap<String, BTreeMap<u32, u64>>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Tally {
    pub(crate) lines: u64,
    pub(crate) missed: u64,
}

impl LineHits {
    pub(crate) fn add_part(&mut self, lcov: &str) -> anyhow::Result<()> {
        let mut file: Option<&str> = None;
        let mut lists_lines = false;
        for (index, text) in lcov.lines().enumerate() {
            if let Some(path) = text.strip_prefix(FILE_START) {
                file = Some(path);
            } else if text == FILE_END {
                file = None;
            } else if let Some(record) = text.strip_prefix(LINE_HITS) {
                let (path, (line, count)) =
                    file.zip(line_and_count(record)).with_context(|| {
                        format!("coverage line {} is not readable: {text}", index + 1)
                    })?;
                let hits = self
                    .files
                    .entry(path.to_owned())
                    .or_default()
                    .entry(line)
                    .or_default();
                *hits = hits.saturating_add(count);
                lists_lines = true;
            }
        }
        if let Some(path) = file {
            anyhow::bail!("the coverage data ends inside {path}");
        }
        anyhow::ensure!(lists_lines, "the coverage data lists no lines");
        Ok(())
    }

    pub(crate) fn within(self, root: &Path) -> Self {
        let files = self
            .files
            .into_iter()
            .map(|(path, lines)| {
                let named = Path::new(&path)
                    .strip_prefix(root)
                    .map(|inside| inside.display().to_string());
                (named.unwrap_or(path), lines)
            })
            .collect();
        Self { files }
    }

    pub(crate) fn without_folders(mut self, folders: &[String]) -> Self {
        self.files.retain(|path, _| {
            !Path::new(path)
                .parent()
                .into_iter()
                .flat_map(Path::components)
                .any(|component| {
                    folders
                        .iter()
                        .any(|folder| component.as_os_str() == folder.as_str())
                })
        });
        self
    }

    pub(crate) fn total(&self) -> Tally {
        Tally::of(self.files.values().flat_map(BTreeMap::values))
    }

    pub(crate) fn report(&self) -> Vec<String> {
        let width = self
            .files
            .keys()
            .map(String::len)
            .chain([FILE_HEADING.len(), TOTAL.len()])
            .max()
            .unwrap_or_default();
        let row = |name: &str, tally: Tally| {
            format!(
                "{name:width$}  {:>5}  {:>6}  {:>7}",
                tally.lines,
                tally.missed,
                tally.cover()
            )
        };
        let mut report = vec![format!(
            "{FILE_HEADING:width$}  {:>5}  {:>6}  {:>7}",
            "lines", "missed", "cover"
        )];
        report.extend(
            self.files
                .iter()
                .map(|(path, lines)| row(path, Tally::of(lines.values()))),
        );
        report.push(row(TOTAL, self.total()));
        report
    }
}

impl Tally {
    fn of<'a>(counts: impl Iterator<Item = &'a u64>) -> Self {
        counts.fold(Self::default(), |tally, count| Self {
            lines: tally.lines + 1,
            missed: tally.missed + u64::from(*count == 0),
        })
    }

    fn covered(self) -> u64 {
        self.lines - self.missed
    }

    fn cover(self) -> String {
        let hundredths = (self.covered() * 10_000)
            .checked_div(self.lines)
            .unwrap_or_default();
        format!("{}.{:02}%", hundredths / 100, hundredths % 100)
    }

    pub(crate) fn hold_to_floor(self, percent: u64) -> anyhow::Result<()> {
        anyhow::ensure!(self.lines > 0, "no measured lines to hold to a floor");
        anyhow::ensure!(
            self.covered() * 100 >= self.lines * percent,
            "line coverage is {}, under the floor of {percent}%",
            self.cover()
        );
        Ok(())
    }
}

fn line_and_count(record: &str) -> Option<(u32, u64)> {
    let mut fields = record.split(',');
    Some((fields.next()?.parse().ok()?, fields.next()?.parse().ok()?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sum_of(parts: &[&str]) -> LineHits {
        let mut hits = LineHits::default();
        for part in parts {
            hits.add_part(part).unwrap();
        }
        hits
    }

    fn hits(files: &[(&str, &[(u32, u64)])]) -> LineHits {
        LineHits {
            files: files
                .iter()
                .map(|(path, lines)| ((*path).to_owned(), lines.iter().copied().collect()))
                .collect(),
        }
    }

    #[test]
    fn adds_up_the_hits_of_lines_both_parts_list() {
        let sum = sum_of(&[
            "SF:/work/pages.rs\nDA:1,2\nDA:2,0\nDA:3,0\nend_of_record\n",
            "SF:/work/pages.rs\nDA:1,3\nDA:2,4\nDA:3,0\nend_of_record\n",
        ]);

        assert_eq!(sum, hits(&[("/work/pages.rs", &[(1, 5), (2, 4), (3, 0)])]));
        assert_eq!(
            sum.total(),
            Tally {
                lines: 3,
                missed: 1
            }
        );
    }

    #[test]
    fn keeps_the_lines_only_one_part_lists() {
        let sum = sum_of(&[
            "SF:/work/pages.rs\nDA:1,1\nend_of_record\n",
            "SF:/work/pages.rs\nDA:7,0\nend_of_record\n",
        ]);

        assert_eq!(sum, hits(&[("/work/pages.rs", &[(1, 1), (7, 0)])]));
    }

    #[test]
    fn keeps_the_files_only_one_part_lists() {
        let sum = sum_of(&[
            "SF:/work/pages.rs\nDA:1,1\nend_of_record\n",
            "SF:/work/covers.rs\nDA:1,0\nend_of_record\n",
        ]);

        assert_eq!(
            sum,
            hits(&[
                ("/work/covers.rs", &[(1, 0)]),
                ("/work/pages.rs", &[(1, 1)])
            ])
        );
    }

    #[test]
    fn gives_the_same_sum_whichever_part_comes_first() {
        let first = "SF:/work/pages.rs\nDA:1,1\nDA:2,0\nend_of_record\n";
        let second = "SF:/work/pages.rs\nDA:2,1\nend_of_record\n";

        assert_eq!(sum_of(&[first, second]), sum_of(&[second, first]));
    }

    #[test]
    fn reads_past_the_function_branch_and_summary_lines() {
        let sum = sum_of(&[
            "TN:\nSF:/work/pages.rs\nFN:1,turn\nFNDA:4,turn\nFNF:1\nFNH:1\nDA:1,4,checksum\nBRDA:1,0,0,1\nBRF:1\nBRH:1\nLF:9\nLH:9\nend_of_record\n",
        ]);

        assert_eq!(sum, hits(&[("/work/pages.rs", &[(1, 4)])]));
    }

    #[test]
    fn refuses_a_part_cut_off_inside_a_file() {
        let error = LineHits::default()
            .add_part("SF:/work/pages.rs\nDA:1,1\n")
            .unwrap_err();

        assert_eq!(
            error.to_string(),
            "the coverage data ends inside /work/pages.rs"
        );
    }

    #[test]
    fn refuses_a_part_that_measured_nothing() {
        let error = LineHits::default().add_part("").unwrap_err();

        assert_eq!(error.to_string(), "the coverage data lists no lines");
    }

    #[test]
    fn refuses_a_line_it_cannot_read_and_names_it() {
        for unreadable in ["DA:one,1", "DA:1", "DA:1,many"] {
            let error = LineHits::default()
                .add_part(&format!("SF:/work/pages.rs\n{unreadable}\nend_of_record\n"))
                .unwrap_err();

            assert_eq!(
                error.to_string(),
                format!("coverage line 2 is not readable: {unreadable}")
            );
        }
    }

    #[test]
    fn refuses_hits_that_belong_to_no_file() {
        let error = LineHits::default()
            .add_part("DA:1,1\nend_of_record\n")
            .unwrap_err();

        assert_eq!(error.to_string(), "coverage line 1 is not readable: DA:1,1");
    }

    #[test]
    fn names_the_files_from_the_checkout() {
        let named = hits(&[
            ("/work/crates/pages.rs", &[(1, 1)]),
            ("/other.rs", &[(1, 1)]),
        ])
        .within(Path::new("/work"));

        assert_eq!(
            named,
            hits(&[("/other.rs", &[(1, 1)]), ("crates/pages.rs", &[(1, 1)])])
        );
    }

    #[test]
    fn leaves_out_the_files_inside_a_named_folder_at_any_depth() {
        let kept = hits(&[
            ("app/src-tauri/src/lib.rs", &[(1, 1)]),
            ("crates/pages/src/app.rs", &[(1, 1)]),
            ("crates/pages/src/app/tabs.rs", &[(1, 1)]),
            ("crates/xtask-pages/src/lib.rs", &[(1, 1)]),
            ("xtask/src/main.rs", &[(1, 1)]),
        ])
        .without_folders(&["app".to_owned(), "xtask".to_owned()]);

        assert_eq!(
            kept,
            hits(&[
                ("crates/pages/src/app.rs", &[(1, 1)]),
                ("crates/xtask-pages/src/lib.rs", &[(1, 1)]),
            ])
        );
    }

    #[test]
    fn reports_each_file_and_the_total() {
        let report = hits(&[
            ("crates/covers.rs", &[(1, 1), (2, 1)]),
            ("crates/pages.rs", &[(1, 1), (2, 0), (3, 1)]),
        ])
        .report();

        assert_eq!(
            report,
            [
                "file              lines  missed    cover",
                "crates/covers.rs      2       0  100.00%",
                "crates/pages.rs       3       1   66.66%",
                "TOTAL                 5       1   80.00%",
            ]
        );
    }

    #[test]
    fn holds_when_the_cover_is_exactly_the_floor() {
        let tally = Tally {
            lines: 100,
            missed: 24,
        };

        assert!(tally.hold_to_floor(76).is_ok());
    }

    #[test]
    fn fails_when_the_cover_is_a_line_under_the_floor() {
        let error = Tally {
            lines: 10_000,
            missed: 2_401,
        }
        .hold_to_floor(76)
        .unwrap_err();

        assert_eq!(
            error.to_string(),
            "line coverage is 75.99%, under the floor of 76%"
        );
    }

    #[test]
    fn fails_when_no_lines_are_left_to_hold() {
        let error = Tally::default().hold_to_floor(76).unwrap_err();

        assert_eq!(error.to_string(), "no measured lines to hold to a floor");
    }
}
