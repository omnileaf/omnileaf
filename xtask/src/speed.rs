mod checkouts;
mod comparison;
mod reading;

use std::{
    collections::BTreeSet,
    env,
    fmt::{self, Display, Formatter},
    fs::{self, OpenOptions},
    io::Write,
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

    /// Runs only the named tests, or every one of the step when none are named.
    fn time(&self, side: Side, step: &Step, tests: &BTreeSet<String>) -> anyhow::Result<Timed>;
}

/// One step's readings on both sides, and what went wrong while taking them.
#[derive(Default)]
struct Measurements {
    branch: Readings,
    main: Readings,
    problems: BTreeSet<String>,
}

impl Measurements {
    fn take(&mut self, bench: &impl Bench, side: Side, step: &Step, tests: &BTreeSet<String>) {
        let name = step.name;
        let (readings, nothing_to_compare) = match side {
            Side::Branch => (&mut self.branch, ""),
            Side::Main => (&mut self.main, NOTHING_TO_COMPARE),
        };
        let timed = match bench.time(side, step, tests) {
            Ok(timed) => timed,
            Err(error) => {
                self.problems.insert(format!(
                    "{nothing_to_compare}{name} did not build or pass on {side}: {error:#}"
                ));
                return;
            }
        };
        let tests = timed_tests(&timed.printed);
        let silent: Vec<&str> = tests
            .iter()
            .filter(|test| test.readings.is_empty())
            .map(|test| test.name.as_str())
            .collect();
        let is_all_silent = silent.len() == tests.len();
        if !timed.passed {
            self.problems.insert(format!(
                "{nothing_to_compare}{name} did not build or pass on {side}"
            ));
        } else if tests.is_empty() || (is_all_silent && side == Side::Main) {
            self.problems.insert(format!(
                "{nothing_to_compare}{name} printed no reading on {side}"
            ));
        } else if side == Side::Branch {
            self.problems.extend(
                silent
                    .iter()
                    .map(|test| format!("{test} printed no reading on {side}")),
            );
        }
        readings.add(tests);
    }

    fn comparison<'a>(&'a self, processor: &'a Processor) -> Comparison<'a> {
        Comparison {
            branch: &self.branch,
            main: &self.main,
            processor,
        }
    }
}

fn compare(bench: &impl Bench, step: &Step, processor: &Processor) -> Verdict {
    let every_test = BTreeSet::new();
    let mut measured = Measurements::default();
    let mut notes = Vec::new();
    match bench.has(Side::Main, step) {
        Ok(true) => measured.take(bench, Side::Main, step, &every_test),
        Ok(false) => notes.push(format!(
            "{}: main has no such check, so its budgets alone hold it",
            step.name
        )),
        Err(error) => {
            measured.problems.insert(format!(
                "{NOTHING_TO_COMPARE}{} cannot be looked up on main: {error:#}",
                step.name
            ));
        }
    }
    measured.take(bench, Side::Branch, step, &every_test);
    let doubtful = measured.comparison(processor).doubtful_tests();
    if !doubtful.is_empty() {
        measured.take(bench, Side::Branch, step, &doubtful);
        measured.take(bench, Side::Main, step, &doubtful);
    }
    let mut verdict = measured.comparison(processor).verdict();
    verdict.red.splice(0..0, measured.problems);
    verdict.compared.extend(notes);
    verdict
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
                verdict.add(compare(&bench, step, &processor));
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
        let Verdict {
            red,
            slow_machine,
            reported,
            ..
        } = &self.verdict;
        let passed = red
            .is_empty()
            .then(|| "every speed check passed".to_owned());
        [slow_machine, reported, red]
            .into_iter()
            .flatten()
            .cloned()
            .chain(passed)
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

    enum Answer {
        Took(f64),
        Silent,
        NothingRan,
        Failed,
        CannotStart,
    }

    struct FakeBench {
        branch: Vec<Answer>,
        main: Vec<Answer>,
        main_has_it: anyhow::Result<bool>,
        asked: RefCell<Vec<(Side, Vec<String>)>>,
    }

    impl FakeBench {
        fn new(branch: Vec<Answer>, main: Vec<Answer>) -> Self {
            Self {
                branch,
                main,
                main_has_it: Ok(true),
                asked: RefCell::default(),
            }
        }

        fn verdict(&self) -> Verdict {
            compare(self, &STEP, &Processor::from_cpuinfo(Some(SLOW)))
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

        fn time(&self, side: Side, _: &Step, tests: &BTreeSet<String>) -> anyhow::Result<Timed> {
            let earlier = self.sides().iter().filter(|asked| **asked == side).count();
            self.asked
                .borrow_mut()
                .push((side, tests.iter().cloned().collect()));
            let answers = match side {
                Side::Branch => &self.branch,
                Side::Main => &self.main,
            };
            let done = "PASS [   0.1s] (1/1) db::speed pages";
            let (passed, printed) = match &answers[earlier] {
                Answer::Took(ms) => (
                    true,
                    format!(
                        "a page: p95 {ms:?}ms in the fastest of 1 passes of 1 samples (pass 1: median {ms:?}ms, p95 {ms:?}ms, slowest {ms:?}ms), over the 4ms budget\n{done}"
                    ),
                ),
                Answer::Silent => (true, done.to_owned()),
                Answer::NothingRan => (true, String::new()),
                Answer::Failed => (false, "error: could not compile".to_owned()),
                Answer::CannotStart => anyhow::bail!("No such file or directory"),
            };
            Ok(Timed { passed, printed })
        }
    }

    fn red(verdict: &Verdict) -> &str {
        assert_eq!(verdict.red.len(), 1, "{verdict:?}");
        &verdict.red[0]
    }

    #[test]
    fn measures_main_first_and_the_branch_after_it() {
        let bench = FakeBench::new(vec![Answer::Took(5.0)], vec![Answer::Took(5.0)]);

        let verdict = bench.verdict();

        assert!(verdict.red.is_empty(), "{verdict:?}");
        assert_eq!(verdict.slow_machine.len(), 1);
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
    fn measures_a_doubtful_test_once_more_on_both_sides_and_counts_all_four() {
        let bench = FakeBench::new(
            vec![Answer::Took(6.0), Answer::Took(6.2)],
            vec![Answer::Took(5.0), Answer::Took(5.2)],
        );

        let verdict = bench.verdict();

        assert!(
            red(&verdict).contains("took 6.000 ms and 6.200 ms"),
            "{verdict:?}"
        );
        assert!(
            red(&verdict).contains("main took 5.000 ms and 5.200 ms here, 1.20 times main"),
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
                (Side::Main, named),
            ]
        );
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

    #[derive(clap::Parser)]
    struct Parsed {
        #[command(flatten)]
        request: Request,
    }

    #[test]
    fn the_linux_jobs_time_every_speed_check_once() {
        let path = workspace::root().join(".github/workflows/ci.yml");
        let workflow = fs::read_to_string(path).unwrap();
        let job = workflow.split_once("\n  rust-budgets:\n").unwrap().1;
        let job = job.split_once("\n  rust-linux-gate:\n").unwrap().0;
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
