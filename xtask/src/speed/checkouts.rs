use std::{
    collections::BTreeSet,
    fs,
    io::{self, BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
};

use anyhow::Context;
use omnileaf_testkit::BUDGET_SLACK_VARIABLE;
use serde_json::Value;

use super::{Bench, Side, Timed};
use crate::{check::Step, process::command_in_workspace};

/// Lets a test over its budget go on and print what it took, since the comparison judges it afterwards.
const MEASURE_ONLY_SLACK: &str = "1000";
const TARGET_FOLDER: &str = "CARGO_TARGET_DIR";
/// Set by `rustup` for what `cargo` starts, which would build main with this branch's toolchain.
const TOOLCHAIN: &str = "RUSTUP_TOOLCHAIN";
/// What a browser job sets to leave the speed project out of a shard.
const SHARD_VARIABLES: [&str; 2] = ["PLAYWRIGHT_GROUP", "PLAYWRIGHT_SHARD"];
const NEXTEST: &str = "nextest";

#[derive(Debug)]
pub(super) struct Checkouts {
    branch: PathBuf,
    main: PathBuf,
}

impl Checkouts {
    pub(super) fn new(branch: PathBuf, main: &Path) -> anyhow::Result<Self> {
        let main = fs::canonicalize(main)
            .ok()
            .filter(|main| main.join("Cargo.toml").is_file())
            .with_context(|| format!("there is no checkout of main at {}", main.display()))?;
        anyhow::ensure!(
            fs::canonicalize(&branch).is_ok_and(|branch| branch != main),
            "{} is this checkout and not main's",
            main.display()
        );
        Ok(Self { branch, main })
    }

    fn folder(&self, side: Side) -> &Path {
        match side {
            Side::Branch => &self.branch,
            Side::Main => &self.main,
        }
    }

    fn command(&self, side: Side, step: &Step, tests: &BTreeSet<String>) -> Command {
        let folder = self.folder(side);
        let mut command = command_in_workspace(folder, &step.program);
        command
            .args(step.args)
            .current_dir(folder)
            .env(BUDGET_SLACK_VARIABLE, MEASURE_ONLY_SLACK);
        for name in SHARD_VARIABLES {
            command.env_remove(name);
        }
        if side == Side::Main {
            command
                .env(TARGET_FOLDER, folder.join("target"))
                .env_remove(TOOLCHAIN);
        }
        if is_nextest(step) && !tests.is_empty() {
            command.arg("-E").arg(only(tests));
        }
        command
    }
}

impl Bench for Checkouts {
    fn has(&self, side: Side, step: &Step) -> anyhow::Result<bool> {
        if !is_nextest(step) {
            return Ok(true);
        }
        let folder = self.folder(side);
        let output = Command::new("cargo")
            .args(["metadata", "--no-deps", "--format-version", "1"])
            .current_dir(folder)
            .env_remove(TOOLCHAIN)
            .stderr(Stdio::inherit())
            .output()?;
        anyhow::ensure!(
            output.status.success(),
            "cargo metadata failed in {}",
            folder.display()
        );
        Ok(has_test(&serde_json::from_slice(&output.stdout)?, step))
    }

    fn can_time_one_test(&self, step: &Step) -> bool {
        is_nextest(step)
    }

    fn tell(&self, line: &str) -> io::Result<()> {
        echo_line(line)
    }

    fn time(&self, side: Side, step: &Step, tests: &BTreeSet<String>) -> anyhow::Result<Timed> {
        echo_line(&format!("==> {} on {side}", step.name))?;
        let mut child = self
            .command(side, step, tests)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()?;
        let (stdout, stderr) = (child.stdout.take(), child.stderr.take());
        let printed = thread::scope(|scope| {
            let stderr = scope.spawn(|| echo(stderr));
            let stdout = echo(stdout)?;
            let stderr = stderr
                .join()
                .map_err(|_| io::Error::other("reading what it printed stopped"))??;
            io::Result::Ok([stdout, stderr].concat())
        })?;
        Ok(Timed {
            passed: child.wait()?.success(),
            printed,
        })
    }
}

fn is_nextest(step: &Step) -> bool {
    step.args.first() == Some(&NEXTEST)
}

/// Writes the nextest filter for the tests, each known by its binary and its name.
fn only(tests: &BTreeSet<String>) -> String {
    let names: Vec<String> = tests
        .iter()
        .filter_map(|test| test.split_whitespace().last())
        .map(|name| format!("test(={name})"))
        .collect();
    names.join(" + ")
}

fn argument_of(step: &Step, option: &str) -> Option<&'static str> {
    step.args
        .iter()
        .skip_while(|argument| **argument != option)
        .nth(1)
        .copied()
}

fn has_test(metadata: &Value, step: &Step) -> bool {
    let (package, test) = (argument_of(step, "--package"), argument_of(step, "--test"));
    let listed = |value: &Value, key: &str| value.get(key).and_then(Value::as_array).cloned();
    listed(metadata, "packages")
        .unwrap_or_default()
        .iter()
        .filter(|one| one.get("name").and_then(Value::as_str) == package)
        .flat_map(|one| listed(one, "targets").unwrap_or_default())
        .any(|target| {
            target.get("name").and_then(Value::as_str) == test
                && target.get("kind") == Some(&serde_json::json!(["test"]))
        })
}

fn echo(stream: Option<impl Read>) -> io::Result<String> {
    let mut printed = String::new();
    let Some(stream) = stream else {
        return Ok(printed);
    };
    for line in BufReader::new(stream).split(b'\n') {
        let line = String::from_utf8_lossy(&line?).into_owned();
        echo_line(&line)?;
        printed.push_str(&line);
        printed.push('\n');
    }
    Ok(printed)
}

fn echo_line(line: &str) -> io::Result<()> {
    writeln!(io::stdout().lock(), "{line}")
}

#[cfg(test)]
mod tests {
    use std::{collections::BTreeMap, env, ffi::OsStr};

    use omnileaf_testkit::ScratchFolder;

    use super::*;
    use crate::{
        check::{Group, Program, STEPS},
        speed::INTERFACE,
    };

    fn checkouts() -> (ScratchFolder, Checkouts) {
        let folder = ScratchFolder::new("speed-checkouts");
        for side in ["branch", "main"] {
            let side = folder.path().join(side);
            fs::create_dir(&side).unwrap();
            fs::write(side.join("Cargo.toml"), "").unwrap();
        }
        let checkouts =
            Checkouts::new(folder.path().join("branch"), &folder.path().join("main")).unwrap();
        (folder, checkouts)
    }

    fn filter_speed() -> &'static Step {
        STEPS
            .iter()
            .find(|step| step.name == "library filter speed")
            .unwrap()
    }

    fn variables(command: &Command) -> BTreeMap<String, Option<PathBuf>> {
        command
            .get_envs()
            .map(|(name, value)| (name.to_str().unwrap().to_owned(), value.map(PathBuf::from)))
            .collect()
    }

    fn named(tests: &[&str]) -> BTreeSet<String> {
        tests.iter().map(|test| (*test).to_owned()).collect()
    }

    #[test]
    fn refuses_a_checkout_of_main_that_is_not_there() {
        let (folder, _) = checkouts();
        let empty = folder.path().join("empty");
        fs::create_dir(&empty).unwrap();

        for missing in [folder.path().join("missing"), empty] {
            let refused = Checkouts::new(folder.path().join("branch"), &missing).unwrap_err();

            assert_eq!(
                refused.to_string(),
                format!("there is no checkout of main at {}", missing.display())
            );
        }
    }

    #[test]
    fn refuses_to_compare_a_checkout_with_itself() {
        let (folder, _) = checkouts();
        let branch = folder.path().join("branch");

        let refused = Checkouts::new(branch.clone(), &branch.join("../branch")).unwrap_err();

        assert!(
            refused
                .to_string()
                .ends_with("is this checkout and not main's"),
            "{refused}"
        );
    }

    #[test]
    fn builds_main_in_its_own_folder_with_its_own_toolchain() {
        let (_folder, checkouts) = checkouts();

        let main = checkouts.command(Side::Main, filter_speed(), &BTreeSet::new());
        let branch = checkouts.command(Side::Branch, filter_speed(), &BTreeSet::new());

        assert_eq!(main.get_current_dir(), Some(checkouts.main.as_path()));
        assert_eq!(
            variables(&main).get(TARGET_FOLDER),
            Some(&Some(checkouts.main.join("target")))
        );
        assert_eq!(variables(&main).get(TOOLCHAIN), Some(&None));
        assert_eq!(branch.get_current_dir(), Some(checkouts.branch.as_path()));
        assert_eq!(variables(&branch).get(TARGET_FOLDER), None);
    }

    #[test]
    fn measures_both_sides_the_same_way_without_stopping_at_a_budget() {
        let (_folder, checkouts) = checkouts();

        for side in [Side::Main, Side::Branch] {
            for step in [filter_speed(), &INTERFACE] {
                let command = checkouts.command(side, step, &BTreeSet::new());

                assert_eq!(
                    variables(&command).get(BUDGET_SLACK_VARIABLE),
                    Some(&Some(MEASURE_ONLY_SLACK.into()))
                );
                assert_eq!(variables(&command).get("PLAYWRIGHT_GROUP"), Some(&None));
                assert!(command.get_args().eq(step.args.iter().map(OsStr::new)));
            }
        }
    }

    #[test]
    fn measures_only_the_named_rust_tests_again() {
        let (_folder, checkouts) = checkouts();
        let tests = named(&["db::speed reads_a_page", "db::speed counts"]);

        let rust = checkouts.command(Side::Branch, filter_speed(), &tests);
        let interface = checkouts.command(Side::Branch, &INTERFACE, &tests);

        assert_eq!(
            rust.get_args().last(),
            Some(OsStr::new("test(=counts) + test(=reads_a_page)"))
        );
        assert!(
            interface
                .get_args()
                .eq(INTERFACE.args.iter().map(OsStr::new))
        );
    }

    #[test]
    fn finds_a_speed_test_by_its_package_and_its_name() {
        let metadata = |package: &str, test: &str, kind: &str| {
            serde_json::json!({"packages": [
                {"name": "omnileaf-engine", "targets": []},
                {"name": package, "targets": [{"name": test, "kind": [kind]}]},
            ]})
        };

        for (package, test, kind, has) in [
            ("omnileaf-db", "library_filter_speed", "test", true),
            ("omnileaf-db", "library_search_speed", "test", false),
            ("omnileaf-formats", "library_filter_speed", "test", false),
            ("omnileaf-db", "library_filter_speed", "lib", false),
        ] {
            assert_eq!(
                has_test(&metadata(package, test, kind), filter_speed()),
                has,
                "{package} {test} {kind}"
            );
        }
    }

    #[test]
    fn finds_every_speed_test_in_this_checkout() {
        let (folder, _) = checkouts();
        let checkouts = Checkouts {
            branch: crate::workspace::root(),
            main: folder.path().to_owned(),
        };

        for step in STEPS.iter().filter(|step| step.name.ends_with("speed")) {
            assert!(checkouts.has(Side::Branch, step).unwrap(), "{}", step.name);
        }
    }

    #[test]
    fn gives_back_what_both_streams_printed_and_whether_it_passed() {
        let (_folder, checkouts) = checkouts();
        let step = Step {
            name: "cargo",
            group: Group::Rust,
            program: Program::OnPath("cargo"),
            args: &["no-such-command"],
        };

        let timed = checkouts
            .time(Side::Branch, &step, &BTreeSet::new())
            .unwrap();

        assert!(!timed.passed);
        assert!(
            timed.printed.contains("no-such-command"),
            "{}",
            timed.printed
        );
        assert!(env::var_os(BUDGET_SLACK_VARIABLE).is_none());
    }
}
