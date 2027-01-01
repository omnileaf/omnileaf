mod checkouts;
mod comparison;
mod reading;

use std::{
    collections::BTreeSet,
    env,
    fmt::{self, Display, Formatter},
    fs::{self, OpenOptions},
    io::{self, Write},
    path::PathBuf,
};

use anyhow::Context;

use crate::{
    check::{self, Group, Program, STEPS, Step},
    speed::{
        checkouts::Checkouts,
        comparison::{Comparison, Processor, Readings, Verdict},
        reading::timed_tests,
    },
    workspace,
};

const SPEED_STEP: &str = "speed";
const CPUINFO: &str = "/proc/cpuinfo";
const NOTHING_TO_COMPARE: &str = "nothing to compare with: ";
const SUMMARY_FILE: &str = "GITHUB_STEP_SUMMARY";
/// Enough failed tests, or slower ones within their budgets, to show what a change slowed down. Measuring all the rest again could run into the job's time limit.
const TESTS_THAT_SETTLE_A_STEP: usize = 3;

const INTERFACE: Step = Step {
    name: "interface speed",
    group: Group::Browser,
    program: Program::OnPath("pnpm"),
    args: &[
        "--dir",
        "app",
        "test:e2e",
        "--project",
        "speed",
        "--no-deps",
    ],
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Side {
    Branch,
    Main,
}

impl Display for Side {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::Branch => "this branch",
            Self::Main => "main",
        })
    }
}

struct Timed {
    passed: bool,
    printed: String,
}

/// Times a step on either side without holding it to its budgets, so that a test fails only when something else is wrong.
trait Bench {
    fn has(&self, side: Side, step: &Step) -> anyhow::Result<bool>;

    fn can_time_one_test(&self, step: &Step) -> bool;

    /// Says what is known already, so that the log names it even if the job is stopped.
    fn tell(&self, line: &str) -> io::Result<()>;

    /// Runs only the named tests, or every one of the step when none are named.
    fn time(&self, side: Side, step: &Step, tests: &BTreeSet<String>) -> anyhow::Result<Timed>;
}

/// One step being timed on both sides, each of its tests judged as soon as it has been measured often enough.
struct Comparing<'a, B> {
    bench: &'a B,
    step: &'a Step,
    processor: &'a Processor,
    branch: Readings,
    main: Readings,
    verdict: Verdict,
    red_tests: usize,
}

impl<B: Bench> Comparing<'_, B> {
    fn comparison(&self) -> Comparison<'_> {
        Comparison {
            branch: &self.branch,
            main: &self.main,
            processor: self.processor,
        }
    }

    fn learn(&mut self, verdict: Verdict) -> io::Result<()> {
        for line in verdict.told() {
            self.bench.tell(line)?;
        }
        self.verdict.add(verdict);
        Ok(())
    }

    fn fail(&mut self, problem: String) -> io::Result<()> {
        if self.verdict.red.contains(&problem) {
            return Ok(());
        }
        self.learn(Verdict {
            red: vec![problem],
            ..Verdict::default()
        })
    }

    /// A named test that prints no reading, or not the cases it printed before, fails the step, as the readings it gave before would otherwise settle it.
    fn measure(&mut self, side: Side, named: &BTreeSet<String>) -> io::Result<()> {
        let name = self.step.name;
        let nothing_to_compare = match side {
            Side::Branch => "",
            Side::Main => NOTHING_TO_COMPARE,
        };
        let timed = match self.bench.time(side, self.step, named) {
            Ok(timed) => timed,
            Err(error) => {
                return self.fail(format!(
                    "{nothing_to_compare}{name} did not build or pass on {side}: {error:#}"
                ));
            }
        };
        let tests = timed_tests(&timed.printed);
        let with_a_reading: BTreeSet<&str> = tests
            .iter()
            .filter(|test| !test.readings.is_empty())
            .map(|test| test.name.as_str())
            .collect();
        let printed = tests.iter().map(|test| test.name.as_str());
        let expected: BTreeSet<&str> = match side {
            Side::Branch => named.iter().map(String::as_str).chain(printed).collect(),
            Side::Main => named.iter().map(String::as_str).collect(),
        };
        let silent = &expected - &with_a_reading;
        let before = match side {
            Side::Branch => &self.branch,
            Side::Main => &self.main,
        };
        let mut again = Readings::default();
        again.add(tests.clone());
        let changed: Vec<&String> = named
            .iter()
            .filter(|test| with_a_reading.contains(test.as_str()))
            .filter(|test| again.cases_of(test) != before.cases_of(test))
            .collect();
        let has_nothing_to_judge =
            tests.is_empty() || (with_a_reading.is_empty() && side == Side::Main);
        if !timed.passed {
            self.fail(format!(
                "{nothing_to_compare}{name} did not build or pass on {side}"
            ))?;
        } else if has_nothing_to_judge {
            self.fail(format!(
                "{nothing_to_compare}{name} printed no reading on {side}"
            ))?;
        } else {
            for test in silent {
                self.fail(format!(
                    "{nothing_to_compare}{test} printed no reading on {side}"
                ))?;
            }
            for test in changed {
                self.fail(format!(
                    "{nothing_to_compare}{test} printed other cases than the first time on {side}"
                ))?;
            }
        }
        match side {
            Side::Branch => self.branch.add(tests),
            Side::Main => self.main.add(tests),
        }
        Ok(())
    }

    fn judge(&mut self, tests: &BTreeSet<String>) -> io::Result<()> {
        for test in tests {
            let verdict = self.comparison().verdict_of(test);
            self.red_tests += usize::from(!verdict.red.is_empty());
            self.learn(verdict)?;
        }
        Ok(())
    }

    fn is_worth_a_third_time(&self, test: &str) -> bool {
        !self.processor.holds_budgets() && !self.comparison().verdict_of(test).red.is_empty()
    }

    /// The side that went first goes second the next time, so that neither always runs later on a machine that is warming up.
    fn measure_again(&mut self, tests: &BTreeSet<String>) -> io::Result<()> {
        self.measure(Side::Branch, tests)?;
        self.measure(Side::Main, tests)?;
        let (red, settled): (BTreeSet<String>, BTreeSet<String>) = tests
            .iter()
            .cloned()
            .partition(|test| self.is_worth_a_third_time(test));
        self.judge(&settled)?;
        if !red.is_empty() {
            self.measure(Side::Main, &red)?;
            self.measure(Side::Branch, &red)?;
            self.judge(&red)?;
        }
        Ok(())
    }

    fn leave_unsettled(&mut self, tests: &BTreeSet<String>) -> io::Result<()> {
        for test in tests {
            let compared = self.comparison().verdict_of(test).compared;
            self.learn(Verdict {
                reported: vec![format!(
                    "may be slower too, but not measured again to save time: {test}"
                )],
                compared,
                ..Verdict::default()
            })?;
        }
        Ok(())
    }
}

fn compare(bench: &impl Bench, step: &Step, processor: &Processor) -> io::Result<Verdict> {
    let every_test = BTreeSet::new();
    let mut comparing = Comparing {
        bench,
        step,
        processor,
        branch: Readings::default(),
        main: Readings::default(),
        verdict: Verdict::default(),
        red_tests: 0,
    };
    match bench.has(Side::Main, step) {
        Ok(true) => comparing.measure(Side::Main, &every_test)?,
        Ok(false) => comparing.verdict.compared.push(format!(
            "{}: main has no such check, so its budgets alone hold it",
            step.name
        )),
        Err(error) => comparing.fail(format!(
            "{NOTHING_TO_COMPARE}{} cannot be looked up on main: {error:#}",
            step.name
        ))?,
    }
    comparing.measure(Side::Branch, &every_test)?;
    let over_budget = comparing.comparison().doubtful_over_budget();
    let slower = &comparing.comparison().doubtful_within_budget() - &over_budget;
    let doubtful = &over_budget | &slower;
    let settled = &comparing.comparison().tests() - &doubtful;
    comparing.judge(&settled)?;
    if !bench.can_time_one_test(step) {
        if !doubtful.is_empty() {
            comparing.measure_again(&doubtful)?;
        }
        return Ok(comparing.verdict);
    }
    let only_reported = slower
        .into_iter()
        .enumerate()
        .map(|(earlier, test)| (test, earlier < TESTS_THAT_SETTLE_A_STEP));
    for (test, is_worth_it) in over_budget
        .into_iter()
        .map(|test| (test, true))
        .chain(only_reported)
    {
        let test = BTreeSet::from([test]);
        if is_worth_it && comparing.red_tests < TESTS_THAT_SETTLE_A_STEP {
            comparing.measure_again(&test)?;
        } else {
            comparing.leave_unsettled(&test)?;
        }
    }
    Ok(comparing.verdict)
}

#[derive(clap::Args)]
pub(crate) struct Request {
    /// A checkout of the commit to compare with, such as one `git worktree add` made; its own build folder is used.
    #[arg(long, value_name = "FOLDER")]
    main: PathBuf,
    /// What that commit is, for the report's title.
    #[arg(long, value_name = "NAME", default_value = "main")]
    named: String,
    /// Time the interface in the browser instead of the Rust speed checks.
    #[arg(long)]
    interface: bool,
    /// Time only this speed check, by the name `check` prints; repeat it for more.
    #[arg(long = "step", value_name = "NAME", conflicts_with = "interface")]
    steps: Vec<String>,
    /// Leave out this speed check, by the name `check` prints; repeat it for more.
    #[arg(long, value_name = "NAME", conflicts_with = "interface")]
    skip: Vec<String>,
}

impl Request {
    fn steps(&self) -> Result<Vec<&'static Step>, check::UnknownStep> {
        if self.interface {
            return Ok(vec![&INTERFACE]);
        }
        let timed = STEPS
            .iter()
            .filter(|step| step.group == Group::Rust && step.name.ends_with(SPEED_STEP))
            .collect();
        check::narrow(timed, &self.steps, &self.skip)
    }
}

/// Times the speed checks here and on main, one check at a time so that both sides meet the same machine.
pub(crate) fn run(request: &Request) -> anyhow::Result<Report> {
    let steps = request.steps()?;
    let processor = Processor::from_cpuinfo(fs::read_to_string(CPUINFO).ok().as_deref());
    let mut verdict = Verdict::default();
    match Checkouts::new(workspace::root(), &request.main) {
        Ok(bench) => {
            for step in steps {
                verdict.add(compare(&bench, step, &processor)?);
            }
        }
        Err(error) => verdict.red.push(format!("{NOTHING_TO_COMPARE}{error:#}")),
    }
    let timed = if request.interface {
        "The interface's"
    } else {
        "The Rust"
    };
    Ok(Report {
        title: format!("{timed} speed against {}, on {processor}", request.named),
        verdict,
    })
}

pub(crate) struct Report {
    title: String,
    verdict: Verdict,
}

impl Report {
    pub(crate) fn lines(&self) -> Vec<String> {
        [vec![self.title.clone()], self.verdict.compared.clone()]
            .into_iter()
            .chain([self.told()])
            .flatten()
            .collect()
    }

    pub(crate) fn has_failed(&self) -> bool {
        !self.verdict.red.is_empty()
    }

    fn told(&self) -> Vec<String> {
        let passed = (!self.has_failed()).then_some("every speed check passed");
        self.verdict
            .told()
            .chain(passed)
            .map(str::to_owned)
            .collect()
    }

    fn summary(&self) -> String {
        format!("### {}\n\n- {}\n\n", self.title, self.told().join("\n- "))
    }

    /// Adds what there is to tell to the job's summary page when GitHub runs this.
    pub(crate) fn add_to_job_summary(&self) -> anyhow::Result<()> {
        let Some(path) = env::var_os(SUMMARY_FILE) else {
            return Ok(());
        };
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .and_then(|mut file| file.write_all(self.summary().as_bytes()))
            .with_context(|| format!("write the job summary to {}", path.display()))
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use super::*;

    const STEP: Step = Step {
        name: "page speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &["nextest", "run"],
    };
    const SLOW: &str = "model name : AMD EPYC 7763 64-Core Processor";
    const MAINS_MS: f64 = 5.0;

    enum Answer {
        Took(f64),
        TookButFailed(f64),
        Silent,
        NothingRan,
        Failed,
        CannotStart,
    }

    /// What one test leaves out of what it prints.
    #[derive(Clone, Copy, PartialEq)]
    enum Lost {
        Test,
        EveryReading,
        FirstReading,
    }

    struct FakeBench {
        branch: Vec<Answer>,
        main: Vec<Answer>,
        main_has_it: anyhow::Result<bool>,
        tests: Vec<&'static str>,
        loses: Option<(Side, usize, &'static str, Lost)>,
        cases: Vec<(&'static str, f64)>,
        times_one_test: bool,
        cleared_by_the_second_reading: Option<&'static str>,
        asked: RefCell<Vec<(Side, Vec<String>)>>,
        told: RefCell<Vec<(usize, String)>>,
    }

    impl FakeBench {
        fn new(branch: Vec<Answer>, main: Vec<Answer>) -> Self {
            Self {
                branch,
                main,
                main_has_it: Ok(true),
                tests: vec!["pages"],
                loses: None,
                cases: vec![("a page", 1.0)],
                times_one_test: true,
                cleared_by_the_second_reading: None,
                asked: RefCell::default(),
                told: RefCell::default(),
            }
        }

        fn verdict(&self) -> Verdict {
            compare(self, &STEP, &Processor::from_cpuinfo(Some(SLOW))).unwrap()
        }

        fn sides(&self) -> Vec<Side> {
            self.asked.borrow().iter().map(|(side, _)| *side).collect()
        }
    }

    impl Bench for FakeBench {
        fn has(&self, side: Side, _: &Step) -> anyhow::Result<bool> {
            assert_eq!(side, Side::Main);
            match &self.main_has_it {
                Ok(has) => Ok(*has),
                Err(error) => anyhow::bail!("{error}"),
            }
        }

        fn can_time_one_test(&self, _: &Step) -> bool {
            self.times_one_test
        }

        fn tell(&self, line: &str) -> io::Result<()> {
            let measured = self.asked.borrow().len();
            self.told.borrow_mut().push((measured, line.to_owned()));
            Ok(())
        }

        fn time(&self, side: Side, _: &Step, tests: &BTreeSet<String>) -> anyhow::Result<Timed> {
            let earlier = self.sides().iter().filter(|asked| **asked == side).count();
            self.asked
                .borrow_mut()
                .push((side, tests.iter().cloned().collect()));
            let answers = match side {
                Side::Branch => &self.branch,
                Side::Main => &self.main,
            };
            let ran = self
                .tests
                .iter()
                .filter(|name| tests.is_empty() || tests.contains(&format!("db::speed {name}")));
            let lost = |name: &str| {
                self.loses
                    .filter(|(loser, time, test, _)| {
                        (*loser, *time, *test) == (side, earlier + 1, name)
                    })
                    .map(|(_, _, _, lost)| lost)
            };
            let printed = |took: &dyn Fn(&str) -> Option<f64>| -> String {
                ran.filter(|name| lost(name) != Some(Lost::Test))
                    .map(|name| {
                        let left_out = match lost(name) {
                            Some(Lost::EveryReading) => self.cases.len(),
                            Some(Lost::FirstReading) => 1,
                            _ => 0,
                        };
                        let readings: String = took(name)
                            .into_iter()
                            .flat_map(|ms| {
                                self.cases
                                    .iter()
                                    .skip(left_out)
                                    .map(move |(case, times)| reading(case, ms * times))
                            })
                            .collect();
                        [&readings, "PASS [   0.1s] (1/1) db::speed ", name, "\n"].concat()
                    })
                    .collect()
            };
            let took = |name: &str, ms: f64| {
                let is_cleared = side == Side::Branch
                    && earlier > 0
                    && self.cleared_by_the_second_reading == Some(name);
                Some(if is_cleared { MAINS_MS } else { ms })
            };
            let (passed, printed) = match &answers[earlier.min(answers.len() - 1)] {
                Answer::Took(ms) => (true, printed(&|name| took(name, *ms))),
                Answer::TookButFailed(ms) => (false, printed(&|name| took(name, *ms))),
                Answer::Silent => (true, printed(&|_| None)),
                Answer::NothingRan => (true, String::new()),
                Answer::Failed => (false, "error: could not compile".to_owned()),
                Answer::CannotStart => anyhow::bail!("No such file or directory"),
            };
            Ok(Timed { passed, printed })
        }
    }

    fn reading(case: &str, ms: f64) -> String {
        format!(
            "{case}: p95 {ms:?}ms in the fastest of 1 passes of 1 samples (pass 1: median {ms:?}ms, p95 {ms:?}ms, slowest {ms:?}ms), over the 4ms budget\n"
        )
    }

    fn red(verdict: &Verdict) -> &str {
        assert_eq!(verdict.red.len(), 1, "{verdict:?}");
        &verdict.red[0]
    }

    #[test]
    fn measures_main_first_and_the_branch_after_it() {
        let bench = FakeBench::new(vec![Answer::Took(3.0)], vec![Answer::Took(3.0)]);

        let verdict = bench.verdict();

        assert!(verdict.red.is_empty(), "{verdict:?}");
        assert_eq!(bench.sides(), [Side::Main, Side::Branch]);
    }

    #[test]
    fn counts_what_main_took_when_main_is_over_the_budget_too() {
        for (branch, main, is_red) in [(5.0, 5.0, false), (5.75, 5.0, true), (3.9, 5.0, false)] {
            let bench = FakeBench::new(
                vec![Answer::Took(branch), Answer::Took(branch)],
                vec![Answer::Took(main), Answer::Took(main)],
            );

            let verdict = bench.verdict();

            assert_eq!(
                !verdict.red.is_empty(),
                is_red,
                "{branch} {main} {verdict:?}"
            );
            assert!(
                verdict
                    .red
                    .iter()
                    .all(|line| line.contains("1.15 times main")),
                "{verdict:?}"
            );
        }
    }

    #[test]
    fn measures_a_test_twice_more_on_both_sides_before_it_is_red_and_counts_all_six() {
        let bench = FakeBench::new(
            vec![Answer::Took(6.0), Answer::Took(6.2), Answer::Took(6.1)],
            vec![Answer::Took(5.0), Answer::Took(5.2), Answer::Took(5.1)],
        );

        let verdict = bench.verdict();

        assert!(
            red(&verdict).contains("took 6.000 ms, 6.200 ms and 6.100 ms"),
            "{verdict:?}"
        );
        assert!(
            red(&verdict)
                .contains("main took 5.000 ms, 5.200 ms and 5.100 ms here, 1.20 times main"),
            "{verdict:?}"
        );
        let asked = bench.asked.borrow();
        let named = vec!["db::speed pages".to_owned()];
        assert_eq!(
            *asked,
            [
                (Side::Main, vec![]),
                (Side::Branch, vec![]),
                (Side::Branch, named.clone()),
                (Side::Main, named.clone()),
                (Side::Main, named.clone()),
                (Side::Branch, named),
            ]
        );
    }

    #[test]
    fn clears_a_test_whose_second_or_third_reading_is_as_fast_as_mains() {
        for (branch, sides, says) in [
            (vec![6.0, 5.1], 4, "took 6.000 ms and 5.100 ms"),
            (
                vec![6.0, 6.2, 5.1],
                6,
                "took 6.000 ms, 6.200 ms and 5.100 ms, the budget is 4.000 ms, main took 5.000 ms, 5.000 ms and 5.000 ms here, 1.02 times main",
            ),
        ] {
            let bench = FakeBench::new(
                branch.into_iter().map(Answer::Took).collect(),
                vec![Answer::Took(MAINS_MS)],
            );

            let verdict = bench.verdict();

            assert!(verdict.red.is_empty(), "{verdict:?}");
            assert_eq!(verdict.slow_machine.len(), 1, "{verdict:?}");
            assert!(verdict.slow_machine[0].contains(says), "{verdict:?}");
            assert_eq!(bench.sides().len(), sides);
        }
    }

    #[test]
    fn fails_when_a_third_measurement_fails_or_prints_no_reading() {
        let red_twice = || vec![Answer::Took(6.0), Answer::Took(6.0)];
        let equal_twice = || vec![Answer::Took(5.0), Answer::Took(5.0)];
        for broken in [
            || Answer::Failed,
            || Answer::TookButFailed(5.0),
            || Answer::CannotStart,
            || Answer::Silent,
            || Answer::NothingRan,
        ] {
            let mut branch = FakeBench::new(red_twice(), vec![Answer::Took(5.0)]);
            branch.branch.push(broken());
            let mut main = FakeBench::new(red_twice(), equal_twice());
            main.branch.push(Answer::Took(5.0));
            main.main.push(broken());

            for (bench, side) in [(branch, "this branch"), (main, "main")] {
                let verdict = bench.verdict();

                assert_eq!(bench.sides().len(), 6);
                assert!(
                    verdict.red.iter().any(|line| line.contains(side)
                        && (line.contains("did not build or pass on")
                            || line.contains("printed no reading on"))),
                    "{verdict:?}"
                );
            }
        }
    }

    #[test]
    fn fails_when_one_of_several_tests_is_missing_or_prints_no_reading_the_third_time() {
        for (side, name) in [(Side::Main, "main"), (Side::Branch, "this branch")] {
            for lost in [Lost::Test, Lost::EveryReading] {
                let mut bench = FakeBench::new(
                    vec![Answer::Took(6.0), Answer::Took(6.0), Answer::Took(5.0)],
                    vec![Answer::Took(5.0)],
                );
                bench.tests = vec!["pages", "counts"];
                bench.times_one_test = false;
                bench.loses = Some((side, 3, "counts", lost));

                let verdict = bench.verdict();

                assert!(
                    verdict.red.iter().any(|line| line
                        .ends_with(&format!("db::speed counts printed no reading on {name}"))),
                    "{verdict:?}"
                );
            }
        }
    }

    #[test]
    fn fails_when_a_test_measured_again_leaves_out_one_of_mains_cases() {
        for time in [2, 3] {
            let mut bench = FakeBench::new(
                (1..time)
                    .map(|_| Answer::Took(6.0))
                    .chain([Answer::Took(5.4)])
                    .collect(),
                vec![Answer::Took(5.0)],
            );
            bench.cases = vec![("a page", 1.0), ("a count", 1.0)];
            bench.loses = Some((Side::Main, time, "pages", Lost::FirstReading));

            let verdict = bench.verdict();

            assert_eq!(
                red(&verdict),
                "nothing to compare with: db::speed pages printed other cases than the first time on main"
            );
        }
    }

    #[test]
    fn fails_when_a_test_measured_again_leaves_out_one_of_two_cases_of_the_same_name() {
        for time in [2, 3] {
            let mut bench = FakeBench::new(vec![Answer::Took(6.0)], vec![Answer::Took(5.0)]);
            bench.cases = vec![("a search", 1.0), ("a search", 0.1)];
            bench.loses = Some((Side::Branch, time, "pages", Lost::FirstReading));

            let verdict = bench.verdict();

            assert_eq!(
                red(&verdict),
                "db::speed pages printed other cases than the first time on this branch"
            );
        }
    }

    #[test]
    fn gives_no_third_chance_on_a_processor_the_budgets_hold_on() {
        let mut bench = FakeBench::new(
            vec![Answer::Took(6.0), Answer::Took(6.0), Answer::Took(3.0)],
            vec![Answer::Took(MAINS_MS)],
        );
        bench.cases = vec![("a page", 1.0); 12];
        let budget_processor = Processor::from_cpuinfo(Some("model name : AMD EPYC 9V74"));

        let verdict = compare(&bench, &STEP, &budget_processor).unwrap();

        assert!(!verdict.red.is_empty(), "{verdict:?}");
        assert_eq!(bench.sides().len(), 4);
    }

    #[test]
    fn measures_only_the_tests_still_red_a_third_time_and_says_the_others_before() {
        let mut bench = FakeBench::new(vec![Answer::Took(6.0)], vec![Answer::Took(5.0)]);
        bench.tests = vec!["pages", "counts"];
        bench.times_one_test = false;
        bench.cleared_by_the_second_reading = Some("counts");

        let verdict = bench.verdict();

        assert!(red(&verdict).contains("db::speed pages"), "{verdict:?}");
        let pages = vec!["db::speed pages".to_owned()];
        assert_eq!(
            bench.asked.borrow()[4..],
            [(Side::Main, pages.clone()), (Side::Branch, pages)]
        );
        let told = bench.told.borrow();
        let after: Vec<(usize, bool)> = told
            .iter()
            .map(|(measured, line)| (*measured, line.contains("db::speed counts")))
            .collect();
        assert_eq!(after, [(4, true), (6, false)], "{told:?}");
    }

    #[test]
    fn says_each_verdict_before_it_measures_the_next_test_again() {
        let mut bench = FakeBench::new(vec![Answer::Took(6.0)], vec![Answer::Took(5.0)]);
        bench.tests = vec!["pages", "counts"];

        bench.verdict();

        let told = bench.told.borrow();
        let after: Vec<(usize, bool)> = told
            .iter()
            .map(|(measured, line)| (*measured, line.starts_with("over budget: ")))
            .collect();
        assert_eq!(after, [(6, true), (10, true)], "{told:?}");
        assert!(told[0].1.contains("db::speed counts"), "{told:?}");
    }

    #[test]
    fn says_at_once_what_measuring_again_could_not_change() {
        let mut bench = FakeBench::new(vec![Answer::Took(5.0)], vec![Answer::Silent]);
        bench.tests = vec!["pages", "counts"];

        bench.verdict();

        let told = bench.told.borrow();
        let after: Vec<usize> = told.iter().map(|(measured, _)| *measured).collect();
        assert_eq!(after, [1, 2, 2], "{told:?}");
    }

    #[test]
    fn measures_no_further_test_again_once_three_are_proven_slower() {
        let mut bench = FakeBench::new(vec![Answer::Took(6.0)], vec![Answer::Took(5.0)]);
        bench.tests = vec!["a", "b", "c", "d", "e"];

        let verdict = bench.verdict();

        assert_eq!(bench.sides().len(), 2 + 3 * 4);
        assert_eq!(verdict.red.len(), 3, "{verdict:?}");
        assert_eq!(
            verdict.reported,
            ["d", "e"].map(|test| format!(
                "may be slower too, but not measured again to save time: db::speed {test}"
            ))
        );
    }

    #[test]
    fn measures_only_three_tests_again_that_are_slower_within_their_budgets() {
        let mut bench = FakeBench::new(vec![Answer::Took(3.0)], vec![Answer::Took(2.8)]);
        bench.tests = vec!["a", "b", "c", "d", "e"];
        bench.cases = vec![("a page", 1.0); 12];

        let verdict = bench.verdict();

        assert_eq!(bench.sides().len(), 2 + 3 * 2);
        assert!(verdict.red.is_empty(), "{verdict:?}");
        assert_eq!(verdict.reported.len(), 2, "{verdict:?}");
        assert_eq!(verdict.compared.len(), 5, "{verdict:?}");
    }

    #[test]
    fn measures_every_test_again_when_none_is_proven_slower() {
        let mut bench = FakeBench::new(vec![Answer::Took(5.0)], vec![Answer::Took(5.0)]);
        bench.tests = vec!["a", "b", "c", "d", "e"];

        let verdict = bench.verdict();

        assert_eq!(bench.sides().len(), 2 + 5 * 2);
        assert_eq!(verdict.slow_machine.len(), 5, "{verdict:?}");
    }

    #[test]
    fn measures_a_step_that_cannot_run_one_test_three_times_in_all() {
        let mut bench = FakeBench::new(vec![Answer::Took(6.0)], vec![Answer::Took(5.0)]);
        bench.tests = vec!["a", "b", "c", "d", "e"];
        bench.times_one_test = false;

        let verdict = bench.verdict();

        assert_eq!(bench.sides().len(), 6);
        assert_eq!(verdict.red.len(), 5, "{verdict:?}");
    }

    #[test]
    fn fails_when_mains_build_fails_even_if_the_branch_is_within_its_budget() {
        for broken in [Answer::Failed, Answer::CannotStart] {
            let bench = FakeBench::new(vec![Answer::Took(1.0)], vec![broken]);

            let verdict = bench.verdict();

            assert!(
                red(&verdict).starts_with(
                    "nothing to compare with: page speed did not build or pass on main"
                ),
                "{verdict:?}"
            );
        }
    }

    #[test]
    fn fails_when_main_prints_no_readings() {
        for silent in [Answer::Silent, Answer::NothingRan] {
            let bench = FakeBench::new(vec![Answer::Took(1.0)], vec![silent]);

            let verdict = bench.verdict();

            assert_eq!(
                red(&verdict),
                "nothing to compare with: page speed printed no reading on main"
            );
        }
    }

    #[test]
    fn fails_when_it_cannot_tell_whether_main_has_the_check() {
        let mut bench = FakeBench::new(vec![Answer::Took(1.0)], vec![]);
        bench.main_has_it = Err(anyhow::anyhow!("no Cargo.toml"));

        let verdict = bench.verdict();

        assert_eq!(
            red(&verdict),
            "nothing to compare with: page speed cannot be looked up on main: no Cargo.toml"
        );
    }

    #[test]
    fn fails_when_mains_second_measurement_fails() {
        let bench = FakeBench::new(
            vec![Answer::Took(5.4), Answer::Took(5.0)],
            vec![Answer::Took(5.0), Answer::Failed],
        );

        assert!(red(&bench.verdict()).starts_with("nothing to compare with: "));
    }

    #[test]
    fn fails_when_a_speed_test_fails_on_the_branch_for_another_reason() {
        let bench = FakeBench::new(vec![Answer::Failed], vec![Answer::Took(1.0)]);

        assert!(
            bench
                .verdict()
                .red
                .contains(&"page speed did not build or pass on this branch".to_owned())
        );
    }

    #[test]
    fn fails_when_a_speed_test_of_the_branch_prints_no_reading() {
        let silent = FakeBench::new(vec![Answer::Silent], vec![Answer::Took(1.0)]);
        let nothing = FakeBench::new(vec![Answer::NothingRan], vec![Answer::Took(1.0)]);

        assert_eq!(
            red(&silent.verdict()),
            "db::speed pages printed no reading on this branch"
        );
        assert_eq!(
            red(&nothing.verdict()),
            "page speed printed no reading on this branch"
        );
    }

    #[test]
    fn holds_a_check_main_does_not_have_to_its_budget_alone() {
        for (took, reds) in [(3.9, 0), (4.1, 1)] {
            let mut bench = FakeBench::new(vec![Answer::Took(took)], vec![]);
            bench.main_has_it = Ok(false);

            let verdict = bench.verdict();

            assert_eq!(verdict.red.len(), reds, "{verdict:?}");
            assert_eq!(bench.sides(), [Side::Branch]);
            assert_eq!(
                verdict.compared,
                ["page speed: main has no such check, so its budgets alone hold it"]
            );
        }
    }

    #[test]
    fn tells_every_red_line_in_the_log_and_in_the_job_summary() {
        let bench = FakeBench::new(
            vec![Answer::Took(6.0), Answer::Took(6.0)],
            vec![Answer::Took(5.0), Answer::Took(5.0)],
        );
        let report = Report {
            title: "The Rust speed against main".to_owned(),
            verdict: bench.verdict(),
        };
        let red = red(&report.verdict);

        assert!(report.has_failed());
        assert!(report.lines().iter().any(|line| line == red));
        assert_eq!(
            report.summary(),
            format!("### The Rust speed against main\n\n- {red}\n\n")
        );
    }

    #[test]
    fn tells_in_the_job_summary_what_is_no_longer_timed() {
        let report = Report {
            title: "The Rust speed against main".to_owned(),
            verdict: Verdict {
                no_longer_timed: vec!["no longer timed: 1 case".to_owned()],
                ..Verdict::default()
            },
        };

        assert!(!report.has_failed());
        assert!(report.summary().contains("- no longer timed: 1 case\n"));
    }

    #[test]
    fn says_that_every_check_passed_only_when_none_is_red() {
        let report = |verdict| Report {
            title: String::new(),
            verdict,
        };
        let failed = Verdict {
            red: vec!["over budget".to_owned()],
            ..Verdict::default()
        };

        assert_eq!(
            report(Verdict::default()).told(),
            ["every speed check passed"]
        );
        assert_eq!(report(failed).told(), ["over budget"]);
    }

    fn steps_of(steps: &[&str], skip: &[&str]) -> Vec<&'static str> {
        let owned = |names: &[&str]| names.iter().map(|name| (*name).to_owned()).collect();
        let request = Request {
            main: PathBuf::new(),
            named: String::new(),
            interface: false,
            steps: owned(steps),
            skip: owned(skip),
        };
        request
            .steps()
            .unwrap()
            .iter()
            .map(|step| step.name)
            .collect()
    }

    #[test]
    fn times_every_timing_budget_of_the_rust_gate() {
        let every_step = steps_of(&[], &[]);

        let timed = STEPS
            .iter()
            .filter(|step| step.args.contains(&"speed-gate"))
            .map(|step| step.name);
        assert!(timed.eq(every_step.iter().copied()), "{every_step:?}");
        assert!(!every_step.is_empty());
    }

    #[test]
    fn times_only_the_steps_it_is_asked_for() {
        assert_eq!(steps_of(&["page speed"], &[]), ["page speed"]);
        assert!(!steps_of(&[], &["page speed"]).contains(&"page speed"));
    }

    fn ci_workflow() -> String {
        fs::read_to_string(workspace::root().join(".github/workflows/ci.yml")).unwrap()
    }

    fn job<'a>(workflow: &'a str, name: &str) -> &'a str {
        let rest = workflow.split_once(&format!("\n  {name}:\n")).unwrap().1;
        let end = rest
            .match_indices("\n  ")
            .map(|(at, _)| at)
            .find(|at| !rest[at + 3..].starts_with(' '))
            .unwrap_or(rest.len());
        &rest[..end]
    }

    fn values<'a>(text: &'a str, key: &str) -> Vec<&'a str> {
        let key = format!("{key}: ");
        text.lines()
            .filter_map(|line| line.trim_start_matches([' ', '-']).strip_prefix(&key))
            .collect()
    }

    #[test]
    fn the_speed_jobs_compare_with_the_commit_the_change_starts_from() {
        const BASE: &str = "${{ github.event_name == 'pull_request' && 'HEAD^1' || github.event.merge_group.base_sha || github.event.before }}";
        let workflow = ci_workflow();

        for name in ["rust-budgets", "browser"] {
            let job = job(&workflow, name);

            assert!(values(job, "base").contains(&BASE), "{name}");
            assert_eq!(values(job, "fetch-depth"), ["2"], "{name}");
        }
    }

    #[test]
    fn each_part_of_the_linux_budgets_keeps_its_own_build_cache() {
        let workflow = ci_workflow();
        let job = job(&workflow, "rust-budgets");
        let mut caches = values(job, "cache");
        let parts = caches.len();
        caches.sort_unstable();
        caches.dedup();

        assert_eq!(parts, values(job, "check").len());
        assert_eq!(caches.len(), parts, "{caches:?}");
        assert_eq!(values(job, "cache-key"), ["${{ matrix.cache }}"]);
        assert!(caches.iter().all(|cache| cache.starts_with("budgets")));
    }

    #[cfg(unix)]
    #[test]
    fn the_linux_gate_passes_only_when_the_budgets_did_or_were_not_needed() {
        let workflow = ci_workflow();
        let job = job(&workflow, "rust-linux-gate");
        let script = job.split_once("run: |\n").unwrap().1;

        assert_eq!(values(job, "needs"), ["[rust, rust-budgets]"]);
        assert_eq!(values(job, "PARTS"), ["${{ needs.rust.result }}"]);
        assert_eq!(values(job, "BUDGETS"), ["${{ needs.rust-budgets.result }}"]);
        for (parts, budgets, passes) in [
            ("success", "success", true),
            ("skipped", "skipped", true),
            ("success", "failure", false),
            ("success", "cancelled", false),
            ("failure", "success", false),
        ] {
            let status = std::process::Command::new("bash")
                .args(["-e", "-c", script])
                .env("PARTS", parts)
                .env("BUDGETS", budgets)
                .status()
                .unwrap();

            assert_eq!(status.success(), passes, "{parts} {budgets}");
        }
    }

    #[test]
    fn only_the_testkit_holds_a_reading_to_its_budget() {
        fn sources(folder: &std::path::Path, found: &mut Vec<PathBuf>) {
            for entry in fs::read_dir(folder).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    sources(&path, found);
                } else if path.extension().is_some_and(|it| it == "rs") {
                    found.push(path);
                }
            }
        }
        let mut read = Vec::new();
        for krate in fs::read_dir(workspace::root().join("crates")).unwrap() {
            let krate = krate.unwrap().path();
            if !krate.ends_with("omnileaf-testkit") && krate.join("tests").is_dir() {
                sources(&krate.join("tests"), &mut read);
            }
        }

        let quiet: Vec<PathBuf> = read
            .iter()
            .filter(|path| {
                let text = fs::read_to_string(path).unwrap();
                ["is_within_budget", ".allows(", ".enforced(", ".fastest()"]
                    .iter()
                    .any(|check| text.contains(check))
            })
            .cloned()
            .collect();

        assert!(!read.is_empty());
        assert_eq!(quiet, Vec::<PathBuf>::new());
    }

    #[derive(clap::Parser)]
    struct Parsed {
        #[command(flatten)]
        request: Request,
    }

    #[test]
    fn the_linux_jobs_time_every_speed_check_once() {
        let workflow = ci_workflow();
        let job = job(&workflow, "rust-budgets");
        let mut timed: Vec<&str> = job
            .lines()
            .filter_map(|line| line.trim().strip_prefix("check: "))
            .flat_map(|arguments| {
                let words = arguments.split('"').filter_map(|part| match part.trim() {
                    "" => None,
                    word => Some(word),
                });
                let parsed = <Parsed as clap::Parser>::parse_from(
                    ["speed", "--main", "main"].into_iter().chain(words),
                );
                parsed.request.steps().unwrap()
            })
            .map(|step| step.name)
            .collect();
        timed.sort_unstable();

        let mut every_step = steps_of(&[], &[]);
        every_step.sort_unstable();
        assert_eq!(timed, every_step);
    }
}
