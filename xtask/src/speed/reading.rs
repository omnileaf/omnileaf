const TRIAL_VERDICTS: [&str; 2] = ["within the ", "over the "];
const BUDGET: &str = ", budget ";
const ESCAPE: char = '\u{1b}';
const COLOR_END: char = 'm';
const MILLISECONDS_PER_UNIT: [(&str, f64); 4] =
    [("ns", 1e-6), ("µs", 1e-3), ("ms", 1.0), ("s", 1e3)];
const FAILED: [&str; 2] = ["FAIL [", "✘"];
const FRAMES: &str = "frames";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Unit {
    Milliseconds,
    Frames,
}

impl Unit {
    pub(super) const fn name(self) -> &'static str {
        match self {
            Self::Milliseconds => "ms",
            Self::Frames => FRAMES,
        }
    }
}

/// What one case of a speed test took: the figure its budget holds and the middle of all it measured.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Reading {
    pub(super) case: String,
    pub(super) figure: f64,
    pub(super) middle: f64,
    pub(super) budget: f64,
    pub(super) unit: Unit,
}

#[derive(Clone, Debug, PartialEq)]
pub(super) struct TimedTest {
    pub(super) name: String,
    pub(super) readings: Vec<Reading>,
}

/// The tests that passed in what nextest or Playwright printed, each with the readings printed before it was done.
pub(super) fn timed_tests(printed: &str) -> Vec<TimedTest> {
    let mut tests = Vec::new();
    let mut readings = Vec::new();
    for line in printed.lines().map(without_colors) {
        let line = line.trim();
        if let Some(reading) = trial_reading(line).or_else(|| interface_reading(line)) {
            readings.push(reading);
        } else if let Some(name) = passed_rust_test(line).or_else(|| passed_interface_test(line)) {
            tests.push(TimedTest {
                name,
                readings: std::mem::take(&mut readings),
            });
        } else if FAILED.iter().any(|mark| line.starts_with(mark)) {
            readings.clear();
        }
    }
    tests
}

fn without_colors(line: &str) -> String {
    let mut plain = String::with_capacity(line.len());
    let mut in_color = false;
    for character in line.chars() {
        if in_color {
            in_color = character != COLOR_END;
        } else if character == ESCAPE {
            in_color = true;
        } else {
            plain.push(character);
        }
    }
    plain
}

fn passed_rust_test(line: &str) -> Option<String> {
    let (_, test) = line.strip_prefix("PASS [")?.split_once(']')?;
    let (_, test) = test.split_once(") ")?;
    Some(test.trim().to_owned())
}

fn passed_interface_test(line: &str) -> Option<String> {
    let (_, test) = line.strip_prefix('✓')?.split_once("] › ")?;
    let (title, _took) = test.split_once(" › ")?.1.rsplit_once(" (")?;
    Some(title.to_owned())
}

/// Reads the line the testkit's `TrialOutcome` prints.
fn trial_reading(line: &str) -> Option<Reading> {
    let (trial, verdict) = line.rsplit_once("), ")?;
    let (budget, _) = TRIAL_VERDICTS
        .iter()
        .find_map(|start| verdict.strip_prefix(start))?
        .split_once(" budget")?;
    let (summary, passes) = trial.rsplit_once(" (pass 1: ")?;
    let (figure, _) = summary.rsplit_once(" in the fastest of ")?;
    let (case, figure) = figure.rsplit_once(": ")?;
    let middles = passes
        .split("; ")
        .map(|pass| duration(last_word(pass.split(", ").next()?)))
        .collect::<Option<Vec<f64>>>()?;
    Some(Reading {
        case: case.to_owned(),
        figure: duration(last_word(figure))?,
        middle: middle(middles)?,
        budget: duration(budget)?,
        unit: Unit::Milliseconds,
    })
}

/// Reads the line the browser specs' `holdToBudget` prints.
fn interface_reading(line: &str) -> Option<Reading> {
    let (taken, budget) = line.rsplit_once(BUDGET)?;
    let (case, taken) = taken.split_once(": ")?;
    let (figure, unit) = quantity(taken.split_once(' ')?.1)?;
    let (budget, budget_unit) = quantity(budget)?;
    (unit == budget_unit).then(|| Reading {
        case: case.to_owned(),
        figure,
        middle: figure,
        budget,
        unit,
    })
}

fn quantity(text: &str) -> Option<(f64, Unit)> {
    let mut words = text.split([' ', ',']);
    let amount = words.next()?.parse().ok()?;
    let name = words.next()?;
    [Unit::Milliseconds, Unit::Frames]
        .into_iter()
        .find(|unit| unit.name() == name)
        .map(|unit| (amount, unit))
}

fn last_word(text: &str) -> &str {
    text.rsplit(' ').next().unwrap_or(text)
}

/// Reads a duration as `{:?}` prints it, in milliseconds.
fn duration(text: &str) -> Option<f64> {
    MILLISECONDS_PER_UNIT.iter().find_map(|(unit, scale)| {
        let amount: f64 = text.strip_suffix(unit)?.parse().ok()?;
        Some(amount * scale)
    })
}

pub(super) fn middle(mut values: Vec<f64>) -> Option<f64> {
    values.sort_by(f64::total_cmp);
    values.get(values.len() / 2).copied()
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use omnileaf_testkit::{Sampling, SpeedTrial, Statistic, TimingBudget, TrialOutcome};

    use super::*;

    fn only(printed: &str) -> TimedTest {
        let tests = timed_tests(printed);
        assert_eq!(tests.len(), 1, "{tests:?}");
        tests.into_iter().next().unwrap()
    }

    fn close(one: f64, other: f64) -> bool {
        (one - other).abs() < 1e-9
    }

    fn printed_by(sampling: Sampling, slack: Option<&str>) -> String {
        let trial = SpeedTrial {
            measured: "a page: every filter (both ways)",
            sampling,
            budget: TimingBudget::with_slack(Duration::from_millis(2), slack).unwrap(),
        };
        let samples = match sampling {
            Sampling::Once => 1,
            Sampling::Repeated { samples, .. } => u32::try_from(samples.get()).unwrap(),
        };
        let passes = [1_200, 900, 1_500]
            .map(|micros| {
                (0..samples)
                    .map(|sample| Duration::from_micros(micros + u64::from(sample)))
                    .collect()
            })
            .to_vec();
        TrialOutcome::from_passes(trial, passes).to_string()
    }

    const DONE: &str =
        "        PASS [   1.234s] ( 2/13) omnileaf-db::library_filter_speed reads_each_page";

    #[test]
    fn reads_what_a_speed_trial_prints() {
        let sampling = Sampling::Repeated {
            samples: 3.try_into().unwrap(),
            statistic: Statistic::Slowest,
        };
        for slack in [None, Some("1000")] {
            let printed = format!("running 1 test\n{}\n{DONE}\n", printed_by(sampling, slack));

            let test = only(&printed);

            assert_eq!(
                test.name,
                "omnileaf-db::library_filter_speed reads_each_page"
            );
            let [reading] = test.readings.as_slice() else {
                panic!("{test:?}");
            };
            assert_eq!(reading.case, "a page: every filter (both ways)");
            assert!(close(reading.figure, 0.902), "{reading:?}");
            assert!(close(reading.middle, 1.201), "{reading:?}");
            assert!(close(reading.budget, 2.0), "{reading:?}");
            assert_eq!(reading.unit, Unit::Milliseconds);
        }
    }

    #[test]
    fn reads_a_trial_that_times_each_pass_once() {
        let printed = format!("{}\n{DONE}", printed_by(Sampling::Once, None));

        let test = only(&printed);

        let [reading] = test.readings.as_slice() else {
            panic!("{test:?}");
        };
        assert!(close(reading.figure, 0.9), "{reading:?}");
        assert!(close(reading.middle, 1.2), "{reading:?}");
    }

    #[test]
    fn reads_every_unit_a_duration_prints_in() {
        for (text, milliseconds) in [
            ("830ns", 0.00083),
            ("570.563µs", 0.570_563),
            ("2.25ms", 2.25),
            ("1.5s", 1500.0),
        ] {
            assert!(close(duration(text).unwrap(), milliseconds), "{text}");
        }
    }

    #[test]
    fn reads_what_the_browser_specs_print() {
        let printed = "\
first grid paint: median 117.800 ms of 119.7 ms, 117.8 ms, budget 200 ms
  ✓  2 [speed] › tests/browser/library-first-paint.speed.ts:68:1 › paints the first rows (of ten thousand) (4.4s)
scrolling the grid: fewest 2 frames dropped of 300, every pass dropped 2, 3, 4, budget 5 frames
  ✓  3 [speed] › tests/browser/library-scroll.speed.ts:207:3 › scrolls the grid (21.7s)
";

        let tests = timed_tests(printed);

        let [paint, scroll] = tests.as_slice() else {
            panic!("{tests:?}");
        };
        assert_eq!(paint.name, "paints the first rows (of ten thousand)");
        assert_eq!(
            paint.readings,
            [Reading {
                case: "first grid paint".to_owned(),
                figure: 117.8,
                middle: 117.8,
                budget: 200.0,
                unit: Unit::Milliseconds,
            }]
        );
        assert_eq!(
            scroll.readings,
            [Reading {
                case: "scrolling the grid".to_owned(),
                figure: 2.0,
                middle: 2.0,
                budget: 5.0,
                unit: Unit::Frames,
            }]
        );
    }

    #[test]
    fn reads_colored_output() {
        let printed = "\u{1b}[32;1m        PASS\u{1b}[0m [   1.234s] (1/1) \u{1b}[35mcrate::speed\u{1b}[0m \u{1b}[34mreads\u{1b}[0m";

        assert_eq!(only(printed).name, "crate::speed reads");
    }

    #[test]
    fn keeps_a_test_that_printed_no_reading() {
        assert_eq!(only(DONE).readings, []);
    }

    #[test]
    fn leaves_out_the_readings_of_a_test_that_did_not_pass() {
        for failed in [
            "        FAIL [   1.234s] (1/2) omnileaf-db::library_filter_speed counts",
            "  ✘  1 [speed] › tests/browser/library-scroll.speed.ts:207:3 › scrolls (21.7s)",
        ] {
            let printed = format!("{}\n{failed}\n{DONE}", printed_by(Sampling::Once, None));

            assert_eq!(only(&printed).readings, []);
        }
    }
}
