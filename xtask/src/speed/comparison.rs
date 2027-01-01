use std::{
    collections::{BTreeMap, BTreeSet},
    fmt::{self, Display, Formatter},
};

use super::reading::{TimedTest, Unit, middle};

/// How much longer than main's build a change may take before it, and not the machine, is to blame.
const MOST_TIMES_MAIN: f64 = 1.10;
/// How much slower the middle case looks before a test within its budget is measured again.
const DOUBTFUL_TIMES_MAIN: f64 = 1.05;
/// A test of fewer cases strays by more than the limit too often for the middle of them to be held to it.
const FEWEST_CASES_FOR_A_MIDDLE: usize = 10;
/// The processors the budgets were set on and one at least as fast, which a budget holds on whatever main takes.
const BUDGET_PROCESSORS: [&str; 3] = ["EPYC 9V45", "EPYC 9V74", "Xeon(R) 6973P"];
const UNNAMED_PROCESSOR: &str = "a processor that gives no name";

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Processor(Option<String>);

impl Processor {
    /// Reads the name from what Linux keeps in `/proc/cpuinfo`.
    pub(super) fn from_cpuinfo(cpuinfo: Option<&str>) -> Self {
        Self(
            cpuinfo
                .into_iter()
                .flat_map(str::lines)
                .filter_map(|line| line.split_once(':'))
                .find(|(key, _)| key.trim() == "model name")
                .map(|(_, name)| name.trim().to_owned()),
        )
    }

    pub(super) fn holds_budgets(&self) -> bool {
        self.0
            .as_ref()
            .is_some_and(|name| BUDGET_PROCESSORS.iter().any(|known| name.contains(known)))
    }
}

impl Display for Processor {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.0.as_deref().unwrap_or(UNNAMED_PROCESSOR))
    }
}

/// A case by its test, its name and how many cases of that name the test printed before it.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(super) struct Case {
    test: String,
    name: String,
    earlier: usize,
}

impl Display for Case {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}, {}", self.test, self.name)
    }
}

#[derive(Clone, Debug)]
struct Taken {
    figures: Vec<f64>,
    middles: Vec<f64>,
    budget: f64,
    unit: Unit,
}

impl Taken {
    fn is_over_budget(&self) -> bool {
        self.figures.iter().any(|figure| *figure > self.budget)
    }

    /// The fastest measurement, as a stall only ever adds time.
    fn fastest(&self) -> f64 {
        self.figures.iter().copied().fold(f64::INFINITY, f64::min)
    }

    fn is_slower_than(&self, main: &Self) -> bool {
        self.fastest() > main.fastest() * MOST_TIMES_MAIN
    }

    fn figures(&self) -> String {
        let amounts: Vec<String> = self
            .figures
            .iter()
            .map(|figure| amount(*figure, self.unit))
            .collect();
        match amounts.as_slice() {
            [earlier @ .., last] if !earlier.is_empty() => {
                format!("{} and {last}", earlier.join(", "))
            }
            _ => amounts.concat(),
        }
    }
}

fn amount(value: f64, unit: Unit) -> String {
    let decimals = match unit {
        Unit::Milliseconds => 3,
        Unit::Frames => 0,
    };
    format!("{value:.decimals$} {}", unit.name())
}

/// Every reading one side printed, a case measured again keeping them all.
#[derive(Clone, Debug, Default)]
pub(super) struct Readings {
    cases: BTreeMap<Case, Taken>,
}

impl Readings {
    pub(super) fn add(&mut self, tests: Vec<TimedTest>) {
        for TimedTest {
            name: test,
            readings,
        } in tests
        {
            let mut printed: BTreeMap<String, usize> = BTreeMap::new();
            for reading in readings {
                let count = printed.entry(reading.case.clone()).or_default();
                let case = Case {
                    test: test.clone(),
                    name: reading.case,
                    earlier: *count,
                };
                *count += 1;
                let taken = self.cases.entry(case).or_insert_with(|| Taken {
                    figures: Vec::new(),
                    middles: Vec::new(),
                    budget: reading.budget,
                    unit: reading.unit,
                });
                taken.figures.push(reading.figure);
                taken.middles.push(reading.middle);
            }
        }
    }

    pub(super) fn cases_of(&self, test: &str) -> BTreeSet<&Case> {
        self.cases.keys().filter(|case| case.test == test).collect()
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(super) struct Verdict {
    /// What fails the check, one line each.
    pub(super) red: Vec<String>,
    /// What is over its budget on a machine on which main is too.
    pub(super) slow_machine: Vec<String>,
    /// What would fail the check if being slower than main within the budget did.
    pub(super) reported: Vec<String>,
    /// What main times and the branch no longer does.
    pub(super) no_longer_timed: Vec<String>,
    /// How each test compares with main.
    pub(super) compared: Vec<String>,
}

impl Verdict {
    pub(super) fn add(&mut self, other: Self) {
        self.red.extend(other.red);
        self.slow_machine.extend(other.slow_machine);
        self.reported.extend(other.reported);
        self.no_longer_timed.extend(other.no_longer_timed);
        self.compared.extend(other.compared);
    }

    /// What a reader of the job's summary should know, what fails the check last.
    pub(super) fn told(&self) -> impl Iterator<Item = &str> {
        [
            &self.slow_machine,
            &self.reported,
            &self.no_longer_timed,
            &self.red,
        ]
        .into_iter()
        .flatten()
        .map(String::as_str)
    }
}

pub(super) struct Comparison<'a> {
    pub(super) branch: &'a Readings,
    pub(super) main: &'a Readings,
    pub(super) processor: &'a Processor,
}

impl Comparison<'_> {
    /// The tests to measure again before the machine or the change is blamed, since one stall can hide a slower change as well as look like one.
    pub(super) fn doubtful_over_budget(&self) -> BTreeSet<String> {
        self.over_budget()
            .filter(|(_, _, main)| !self.processor.holds_budgets() && main.is_some())
            .map(|(case, _, _)| case.test.clone())
            .collect()
    }

    /// The tests to measure once more before they are reported as slower.
    pub(super) fn doubtful_within_budget(&self) -> BTreeSet<String> {
        self.times_main_by_test()
            .into_iter()
            .filter(|(_, cases)| middle_of_many(cases).is_some_and(|it| it > DOUBTFUL_TIMES_MAIN))
            .map(|(test, _)| test.to_owned())
            .collect()
    }

    pub(super) fn tests(&self) -> BTreeSet<String> {
        let cases = self.branch.cases.keys().chain(self.main.cases.keys());
        cases.map(|case| case.test.clone()).collect()
    }

    pub(super) fn verdict_of(&self, test: &str) -> Verdict {
        let mut verdict = Verdict::default();
        for (case, branch, main) in self.over_budget().filter(|(case, _, _)| case.test == test) {
            let taken = self.taken(case, branch, main);
            let is_the_machines = !self.processor.holds_budgets()
                && main.is_some_and(|main| !branch.is_slower_than(main));
            if is_the_machines {
                verdict.slow_machine.push(format!("slow machine: {taken}"));
            } else {
                verdict.red.push(format!("over budget: {taken}"));
            }
        }
        if let Some(cases) = self.times_main_by_test().remove(test) {
            let count = cases.len();
            if let Some(times) = middle_of_many(&cases).filter(|times| *times > MOST_TIMES_MAIN) {
                verdict.reported.push(format!(
                    "slower than main, reported only: the middle of {count} cases usually takes {times:.2} times main, on {}: {test}",
                    self.processor
                ));
            }
            if let Some(times) = middle(cases) {
                verdict.compared.push(format!(
                    "{test}: usually {times:.2} times main over {}",
                    counted(count)
                ));
            }
        }
        verdict.no_longer_timed.extend(self.no_longer_timed(test));
        verdict
    }

    fn over_budget(&self) -> impl Iterator<Item = (&Case, &Taken, Option<&Taken>)> {
        self.branch
            .cases
            .iter()
            .filter(|(_, branch)| branch.is_over_budget())
            .map(|(case, branch)| (case, branch, self.main.cases.get(case)))
    }

    fn times_main_by_test(&self) -> BTreeMap<&str, Vec<f64>> {
        let mut tests: BTreeMap<&str, Vec<f64>> = BTreeMap::new();
        for (case, branch) in &self.branch.cases {
            let times = self
                .main
                .cases
                .get(case)
                .and_then(|main| times(mean(&branch.middles), mean(&main.middles)));
            if let Some(times) = times {
                tests.entry(&case.test).or_default().push(times);
            }
        }
        tests
    }

    fn no_longer_timed(&self, test: &str) -> Option<String> {
        let mains = self.main.cases.keys().filter(|case| case.test == test);
        let left_out = mains
            .filter(|case| !self.branch.cases.contains_key(case))
            .count();
        (left_out > 0).then(|| format!("no longer timed: {} of main's: {test}", counted(left_out)))
    }

    fn taken(&self, case: &Case, branch: &Taken, main: Option<&Taken>) -> String {
        let compared = match main {
            None => "main gave nothing to compare with".to_owned(),
            Some(main) => {
                let times = times(branch.fastest(), main.fastest())
                    .map(|times| format!(", {times:.2} times main"))
                    .unwrap_or_default();
                format!("main took {} here{times}", main.figures())
            }
        };
        format!(
            "took {}, the budget is {}, {compared}, on {}: {case}",
            branch.figures(),
            amount(branch.budget, branch.unit),
            self.processor
        )
    }
}

fn counted(cases: usize) -> String {
    format!("{cases} {}", if cases == 1 { "case" } else { "cases" })
}

fn middle_of_many(cases: &[f64]) -> Option<f64> {
    (cases.len() >= FEWEST_CASES_FOR_A_MIDDLE)
        .then(|| middle(cases.to_vec()))
        .flatten()
}

fn mean(values: &[f64]) -> f64 {
    let (sum, count) = values
        .iter()
        .fold((0.0, 0.0), |(sum, count), value| (sum + value, count + 1.0));
    sum / count
}

/// How many times the other value one is, unless the other is zero, as no dropped frames are.
fn times(one: f64, other: f64) -> Option<f64> {
    (other > 0.0).then(|| one / other)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::speed::reading::Reading;

    const BUDGET_MS: f64 = 4.0;
    const KNOWN_SLOW: &str = "AMD EPYC 7763 64-Core Processor";
    const BUDGETS_SET_ON: &str = "AMD EPYC 9V74 80-Core Processor";

    fn processor(name: &str) -> Processor {
        Processor::from_cpuinfo(Some(&format!(
            "processor\t: 0\nmodel\t\t: 1\nmodel name\t: {name}\nprocessor\t: 1\n"
        )))
    }

    fn test_of(name: &str, cases: &[f64]) -> Vec<TimedTest> {
        let readings = cases
            .iter()
            .enumerate()
            .map(|(index, took)| Reading {
                case: format!("case {index:03}"),
                figure: *took,
                middle: *took,
                budget: BUDGET_MS,
                unit: Unit::Milliseconds,
            })
            .collect();
        vec![TimedTest {
            name: name.to_owned(),
            readings,
        }]
    }

    fn readings(runs: &[&[f64]]) -> Readings {
        let mut readings = Readings::default();
        for cases in runs {
            readings.add(test_of("db::speed pages", cases));
        }
        readings
    }

    fn doubtful_tests(comparison: &Comparison<'_>) -> BTreeSet<String> {
        &comparison.doubtful_over_budget() | &comparison.doubtful_within_budget()
    }

    fn whole_verdict(comparison: &Comparison<'_>) -> Verdict {
        let mut verdict = Verdict::default();
        for test in comparison.tests() {
            verdict.add(comparison.verdict_of(&test));
        }
        verdict
    }

    fn judged(branch: &[&[f64]], main: &[&[f64]], processor: &Processor) -> (Vec<String>, Verdict) {
        let (branch, main) = (readings(branch), readings(main));
        let comparison = Comparison {
            branch: &branch,
            main: &main,
            processor,
        };
        (
            doubtful_tests(&comparison).into_iter().collect(),
            whole_verdict(&comparison),
        )
    }

    #[test]
    fn passes_equal_code_over_its_budget_on_a_slow_machine_and_says_what_main_took() {
        let (doubtful, verdict) = judged(&[&[5.0]], &[&[4.9]], &processor(KNOWN_SLOW));

        assert_eq!(doubtful, ["db::speed pages"]);
        assert!(verdict.red.is_empty(), "{verdict:?}");
        assert_eq!(
            verdict.slow_machine,
            [
                "slow machine: took 5.000 ms, the budget is 4.000 ms, main took 4.900 ms here, 1.02 times main, on AMD EPYC 7763 64-Core Processor: db::speed pages, case 000"
            ]
        );
    }

    #[test]
    fn measures_what_is_over_its_budget_again_when_main_looks_much_slower() {
        let slow = processor(KNOWN_SLOW);

        let (doubtful, _) = judged(&[&[6.0]], &[&[13.8]], &slow);
        let (_, settled) = judged(&[&[6.0], &[6.1]], &[&[13.8], &[5.0]], &slow);

        assert_eq!(doubtful, ["db::speed pages"]);
        assert_eq!(settled.red.len(), 1, "{settled:?}");
        assert!(settled.red[0].contains("1.20 times main"), "{settled:?}");
    }

    #[test]
    fn fails_a_change_that_adds_a_fifth_on_a_slow_machine() {
        let (doubtful, verdict) =
            judged(&[&[6.0], &[5.9]], &[&[5.0], &[4.9]], &processor(KNOWN_SLOW));

        assert_eq!(doubtful, ["db::speed pages"]);
        assert_eq!(
            verdict.red,
            [
                "over budget: took 6.000 ms and 5.900 ms, the budget is 4.000 ms, main took 5.000 ms and 4.900 ms here, 1.20 times main, on AMD EPYC 7763 64-Core Processor: db::speed pages, case 000"
            ]
        );
        assert!(verdict.slow_machine.is_empty(), "{verdict:?}");
    }

    #[test]
    fn fails_what_is_over_its_budget_on_a_processor_the_budgets_were_set_on_whatever_main_takes() {
        for name in [
            BUDGETS_SET_ON,
            "AMD EPYC 9V45 96-Core Processor",
            "Intel(R) Xeon(R) 6973P-C",
        ] {
            let (doubtful, verdict) = judged(&[&[4.1]], &[&[4.1]], &processor(name));

            assert!(doubtful.is_empty());
            assert_eq!(
                verdict.red,
                [format!(
                    "over budget: took 4.100 ms, the budget is 4.000 ms, main took 4.100 ms here, 1.00 times main, on {name}: db::speed pages, case 000"
                )]
            );
        }
    }

    #[test]
    fn lets_the_comparison_decide_on_an_unknown_processor() {
        for unknown in [
            processor("Some Processor Nobody Has Timed"),
            Processor::from_cpuinfo(Some("flags : none")),
            Processor::from_cpuinfo(None),
        ] {
            let (_, equal) = judged(&[&[5.0]], &[&[5.0]], &unknown);
            let (_, slower) = judged(&[&[6.0]], &[&[5.0]], &unknown);

            assert!(equal.red.is_empty(), "{equal:?}");
            assert_eq!(equal.slow_machine.len(), 1);
            assert_eq!(slower.red.len(), 1, "{slower:?}");
            assert!(
                slower
                    .red
                    .iter()
                    .all(|line| line.contains(&format!("on {unknown}: "))),
                "{slower:?}"
            );
        }
    }

    #[test]
    fn names_a_processor_it_cannot_read() {
        assert_eq!(
            Processor::from_cpuinfo(None).to_string(),
            "a processor that gives no name"
        );
    }

    #[test]
    fn fails_only_beyond_a_tenth_more_than_main() {
        let slow = processor(KNOWN_SLOW);

        assert!(judged(&[&[5.5]], &[&[5.0]], &slow).1.red.is_empty());
        assert_eq!(judged(&[&[5.51]], &[&[5.0]], &slow).1.red.len(), 1);
    }

    #[test]
    fn compares_the_faster_measurement_of_each_side() {
        let slow = processor(KNOWN_SLOW);

        let (_, stalled) = judged(&[&[9.0], &[5.0]], &[&[5.0], &[5.0]], &slow);
        let (_, still_slower) = judged(&[&[6.0], &[6.0]], &[&[5.0], &[9.0]], &slow);

        assert!(stalled.red.is_empty(), "{stalled:?}");
        assert_eq!(stalled.slow_machine.len(), 1);
        assert_eq!(still_slower.red.len(), 1, "{still_slower:?}");
    }

    #[test]
    fn holds_the_budget_to_every_measurement_on_a_processor_it_was_set_on() {
        let (_, verdict) = judged(
            &[&[3.9], &[4.1]],
            &[&[3.5], &[3.5]],
            &processor(BUDGETS_SET_ON),
        );

        assert_eq!(verdict.red.len(), 1, "{verdict:?}");
    }

    #[test]
    fn holds_a_case_main_does_not_have_to_its_budget_alone() {
        let (doubtful, verdict) = judged(&[&[3.0, 4.1]], &[&[3.0]], &processor(KNOWN_SLOW));

        assert!(doubtful.is_empty());
        assert_eq!(
            verdict.red,
            [
                "over budget: took 4.100 ms, the budget is 4.000 ms, main gave nothing to compare with, on AMD EPYC 7763 64-Core Processor: db::speed pages, case 001"
            ]
        );
    }

    #[test]
    fn says_when_main_times_what_the_branch_no_longer_does() {
        let (_, verdict) = judged(&[&[3.0]], &[&[3.0, 3.0, 3.0]], &processor(KNOWN_SLOW));

        assert!(verdict.red.is_empty());
        assert_eq!(
            verdict.no_longer_timed,
            ["no longer timed: 2 cases of main's: db::speed pages"]
        );
    }

    #[test]
    fn says_when_the_branch_has_lost_a_whole_test() {
        let (_, verdict) = judged(&[], &[&[3.0]], &processor(KNOWN_SLOW));

        assert_eq!(
            verdict.no_longer_timed,
            ["no longer timed: 1 case of main's: db::speed pages"]
        );
    }

    #[test]
    fn only_reports_a_test_of_many_cases_that_is_slower_within_its_budget() {
        let (doubtful, verdict) = judged(
            &[&[1.2; 12], &[1.2; 12]],
            &[&[1.0; 12], &[1.0; 12]],
            &processor(BUDGETS_SET_ON),
        );

        assert_eq!(doubtful, ["db::speed pages"]);
        assert!(verdict.red.is_empty(), "{verdict:?}");
        assert_eq!(
            verdict.reported,
            [
                "slower than main, reported only: the middle of 12 cases usually takes 1.20 times main, on AMD EPYC 9V74 80-Core Processor: db::speed pages"
            ]
        );
    }

    #[test]
    fn judges_a_test_of_many_cases_by_the_middle_of_them() {
        let mut few_slower = [1.0; 12];
        few_slower[..5].fill(1.5);

        let (doubtful, verdict) = judged(&[&few_slower], &[&[1.0; 12]], &processor(KNOWN_SLOW));

        assert!(doubtful.is_empty());
        assert!(verdict.reported.is_empty(), "{verdict:?}");
    }

    #[test]
    fn only_logs_how_a_test_of_few_cases_compares() {
        let (doubtful, verdict) = judged(&[&[1.3; 9]], &[&[1.0; 9]], &processor(KNOWN_SLOW));

        assert!(doubtful.is_empty());
        assert!(verdict.red.is_empty());
        assert!(verdict.reported.is_empty());
        assert_eq!(
            verdict.compared,
            ["db::speed pages: usually 1.30 times main over 9 cases"]
        );
    }

    #[test]
    fn tells_apart_cases_of_one_name_by_their_order() {
        let of = |took: [f64; 2]| {
            let mut tests = test_of("db::speed spelling", &took);
            for reading in &mut tests[0].readings {
                reading.case = "the same name".to_owned();
            }
            let mut readings = Readings::default();
            readings.add(tests);
            readings
        };
        let (branch, main) = (of([1.0, 6.0]), of([1.0, 5.0]));

        let verdict = whole_verdict(&Comparison {
            branch: &branch,
            main: &main,
            processor: &processor(KNOWN_SLOW),
        });

        assert_eq!(verdict.red.len(), 1, "{verdict:?}");
        assert!(verdict.red[0].contains("1.20 times main"), "{verdict:?}");
    }

    #[test]
    fn compares_dropped_frames_when_main_dropped_none() {
        let of = |dropped: f64| {
            let mut tests = test_of("scrolls", &[dropped]);
            for reading in &mut tests[0].readings {
                reading.unit = Unit::Frames;
            }
            let mut readings = Readings::default();
            readings.add(tests);
            readings
        };
        let (branch, main) = (of(6.0), of(0.0));

        let comparison = Comparison {
            branch: &branch,
            main: &main,
            processor: &processor(KNOWN_SLOW),
        };

        assert_eq!(doubtful_tests(&comparison).len(), 1);
        assert_eq!(
            whole_verdict(&comparison).red,
            [
                "over budget: took 6 frames, the budget is 4 frames, main took 0 frames here, on AMD EPYC 7763 64-Core Processor: scrolls, case 000"
            ]
        );
    }
}
