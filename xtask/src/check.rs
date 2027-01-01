use std::{error::Error, fmt, io};

#[derive(Clone, Copy, Debug, PartialEq, Eq, clap::ValueEnum)]
pub(crate) enum Group {
    Rust,
    /// Checks whose outcome is the same on every platform, so CI runs them once.
    Portable,
    Interface,
    Browser,
    App,
    Android,
    Ios,
}

impl Group {
    fn runs_without_a_device(self) -> bool {
        !matches!(self, Self::Android | Self::Ios)
    }
}

pub(crate) enum Program {
    OnPath(&'static str),
    InWorkspace(&'static str),
}

pub(crate) struct Step {
    pub(crate) name: &'static str,
    pub(crate) group: Group,
    pub(crate) program: Program,
    pub(crate) args: &'static [&'static str],
}

pub(crate) const TEST: &str = "test";
const ANDROID_TESTS: &str = "android tests";

pub(crate) const STEPS: &[Step] = &[
    Step {
        name: "format",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &["fmt", "--all", "--check"],
    },
    Step {
        name: "lint",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "clippy",
            "--workspace",
            "--all-targets",
            "--all-features",
            "--locked",
            "--",
            "-D",
            "warnings",
        ],
    },
    Step {
        name: "fuzz format",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &["fmt", "--manifest-path", "fuzz/Cargo.toml", "--check"],
    },
    Step {
        name: "fuzz lint",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &[
            "clippy",
            "--manifest-path",
            "fuzz/Cargo.toml",
            "--all-targets",
            "--locked",
            "--",
            "-D",
            "warnings",
        ],
    },
    Step {
        name: "engine lint without rar",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &[
            "clippy",
            "--package",
            "omnileaf-engine",
            "--all-targets",
            "--locked",
            "--",
            "-D",
            "warnings",
        ],
    },
    Step {
        name: "engine tests without rar",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &[
            "test",
            "--package",
            "omnileaf-engine",
            "--lib",
            "--test",
            "dropped_files",
            "--test",
            "hidden_files",
            "--test",
            "pages",
            "--test",
            "rescan",
            "--test",
            "scan",
            "--locked",
        ],
    },
    Step {
        name: TEST,
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--workspace",
            "--all-features",
            "--locked",
        ],
    },
    Step {
        name: "listing speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-formats",
            "--test",
            "listing_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "cb7 first page speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-formats",
            "--test",
            "cb7_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "rar first page speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-formats",
            "--features",
            "rar",
            "--test",
            "rar_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "stand-ins speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-db",
            "--test",
            "stand_ins_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "title page speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-db",
            "--test",
            "title_page_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "series books speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-db",
            "--test",
            "series_books_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "long series scan speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-db",
            "--test",
            "long_series_scan_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "missing long series speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-db",
            "--test",
            "missing_long_series_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--test-threads",
            "1",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "library filter speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-db",
            "--test",
            "library_filter_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "library search speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-db",
            "--test",
            "library_search_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "title re-key speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-db",
            "--test",
            "title_rekey_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "profile switch speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-db",
            "--test",
            "profile_switch_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "series carry speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-db",
            "--test",
            "series_carry",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "scan speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-engine",
            "--test",
            "scan_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "cover speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-engine",
            "--test",
            "cover_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "page speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-engine",
            "--test",
            "page_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "cropped page speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-engine",
            "--test",
            "cropped_page_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "next book speed",
        group: Group::Rust,
        program: Program::OnPath("cargo"),
        args: &[
            "nextest",
            "run",
            "--package",
            "omnileaf-engine",
            "--test",
            "next_book_speed",
            "--cargo-profile",
            "speed-gate",
            "--run-ignored",
            "only",
            "--test-threads",
            "1",
            "--no-capture",
            "--locked",
        ],
    },
    Step {
        name: "webassembly",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &[
            "build",
            "--package",
            "omnileaf-sync-proto",
            "--target",
            "wasm32-unknown-unknown",
            "--locked",
        ],
    },
    Step {
        name: "dependencies",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &["deny", "--locked", "check", "bans", "licenses", "sources"],
    },
    Step {
        name: "advisories",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &["xtask", "advisories"],
    },
    Step {
        name: "advisory match",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &[
            "test",
            "--package",
            "xtask",
            "--locked",
            "--",
            "--ignored",
            "--exact",
            "advisories::tests::an_advisory_for_the_release_behind_a_copy_fails_the_check",
        ],
    },
    Step {
        name: "policy",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &["xtask", "policy"],
    },
    Step {
        name: "licences",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &["xtask", "licences", "--check"],
    },
    Step {
        name: "vendored sources",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &["xtask", "vendor-check"],
    },
    Step {
        name: "sync rules",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &["xtask", "lint-sync"],
    },
    Step {
        name: "comment rules",
        group: Group::Portable,
        program: Program::OnPath("cargo"),
        args: &["xtask", "lint-comments"],
    },
    Step {
        name: "interface types",
        group: Group::Interface,
        program: Program::OnPath("pnpm"),
        args: &["--recursive", "run", "check"],
    },
    Step {
        name: "interface lint",
        group: Group::Interface,
        program: Program::OnPath("pnpm"),
        args: &["--recursive", "run", "lint"],
    },
    Step {
        name: "interface tests",
        group: Group::Interface,
        program: Program::OnPath("pnpm"),
        args: &["--recursive", "run", "test"],
    },
    Step {
        name: "interface build",
        group: Group::Interface,
        program: Program::OnPath("pnpm"),
        args: &["--recursive", "run", "build"],
    },
    Step {
        name: "browser tests",
        group: Group::Browser,
        program: Program::OnPath("pnpm"),
        args: &[
            "--recursive",
            "--workspace-concurrency=1",
            "run",
            "test:e2e",
        ],
    },
    Step {
        name: "kit page tests",
        group: Group::Browser,
        program: Program::OnPath("pnpm"),
        args: &["--recursive", "run", "test:kit"],
    },
    Step {
        name: "app tests",
        group: Group::App,
        program: Program::OnPath("pnpm"),
        args: &["--recursive", "run", "test:app"],
    },
    Step {
        name: "android rust lint",
        group: Group::Android,
        program: Program::OnPath("cargo"),
        args: &[
            "clippy",
            "--locked",
            "--package",
            "omnileaf-app",
            "--package",
            "omnileaf-backup-job",
            "--package",
            "omnileaf-folder-access",
            "--package",
            "omnileaf-formats",
            "--package",
            "omnileaf-engine",
            "--package",
            "omnileaf-libarchive",
            "--package",
            "omnileaf-panel-export",
            "--features",
            "omnileaf-formats/rar",
            "--all-targets",
            "--no-deps",
            "--target",
            "aarch64-linux-android",
            "--",
            "--deny",
            "warnings",
        ],
    },
    Step {
        name: "android lint",
        group: Group::Android,
        program: Program::InWorkspace("app/src-tauri/gen/android/gradlew"),
        args: &[
            "--project-dir",
            "app/src-tauri/gen/android",
            "spotlessCheck",
            "detekt",
            ":app:lintUniversalDebug",
            ":omnileaf-folder-access:lintDebug",
            "--stacktrace",
        ],
    },
    Step {
        name: "kotlin unit tests",
        group: Group::Android,
        program: Program::InWorkspace("app/src-tauri/gen/android/gradlew"),
        args: &[
            "--project-dir",
            "app/src-tauri/gen/android",
            ":app:testUniversalDebugUnitTest",
            ":omnileaf-folder-access:testDebugUnitTest",
        ],
    },
    Step {
        name: ANDROID_TESTS,
        group: Group::Android,
        program: Program::OnPath("pnpm"),
        args: &["--recursive", "run", "test:android"],
    },
    Step {
        name: "ios lint",
        group: Group::Ios,
        program: Program::OnPath("cargo"),
        args: &[
            "clippy",
            "--locked",
            "--package",
            "omnileaf-folder-access",
            "--package",
            "omnileaf-system-bars",
            "--package",
            "omnileaf-edge-swipe",
            "--package",
            "omnileaf-icon-actions",
            "--package",
            "omnileaf-screen-orientation",
            "--package",
            "omnileaf-app",
            "--target",
            "aarch64-apple-ios-sim",
            "--all-targets",
            "--",
            "--deny",
            "warnings",
        ],
    },
    Step {
        name: "folder bookmark tests",
        group: Group::Ios,
        program: Program::OnPath("swift"),
        args: &[
            "test",
            "--package-path",
            "crates/omnileaf-folder-access/ios/FolderBookmarks",
        ],
    },
    Step {
        name: "ios tests",
        group: Group::Ios,
        program: Program::OnPath("pnpm"),
        args: &["--recursive", "run", "test:ios"],
    },
];

pub(crate) trait Runner {
    fn run(&self, step: &Step) -> io::Result<bool>;
}

#[derive(Debug)]
pub(crate) enum CheckError {
    Failed {
        step: &'static str,
    },
    Spawn {
        step: &'static str,
        source: io::Error,
    },
}

impl fmt::Display for CheckError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Failed { step } => write!(f, "check `{step}` failed"),
            Self::Spawn { step, .. } => write!(f, "could not start check `{step}`"),
        }
    }
}

impl Error for CheckError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            Self::Failed { .. } => None,
            Self::Spawn { source, .. } => Some(source),
        }
    }
}

pub(crate) fn select(steps: &[Step], only: Option<Group>) -> Vec<&Step> {
    steps
        .iter()
        .filter(|step| {
            only.map_or_else(
                || step.group.runs_without_a_device(),
                |group| step.group == group,
            )
        })
        .collect()
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct UnknownStep(pub(crate) String);

impl fmt::Display for UnknownStep {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "no check named `{}` in the selected group", self.0)
    }
}

impl Error for UnknownStep {}

pub(crate) fn narrow<'a>(
    selected: Vec<&'a Step>,
    steps: &[String],
    skip: &[String],
) -> Result<Vec<&'a Step>, UnknownStep> {
    if let Some(unknown) = steps
        .iter()
        .chain(skip)
        .find(|name| !selected.iter().any(|step| step.name == name.as_str()))
    {
        return Err(UnknownStep(unknown.clone()));
    }
    Ok(selected
        .into_iter()
        .filter(|step| steps.is_empty() || steps.iter().any(|name| name == step.name))
        .filter(|step| !skip.iter().any(|name| name == step.name))
        .collect())
}

/// The option a step takes to run one part of its tests, if it can be split.
pub(crate) fn partition_option(step: &Step) -> Option<&'static str> {
    match step.name {
        TEST => Some("--partition"),
        ANDROID_TESTS => Some("--shard"),
        _ => None,
    }
}

pub(crate) fn args_with_partition<'a>(step: &'a Step, partition: Option<&'a str>) -> Vec<&'a str> {
    let mut args = step.args.to_vec();
    if let (Some(option), Some(partition)) = (partition_option(step), partition) {
        args.extend([option, partition]);
    }
    args
}

pub(crate) fn run_all<'a>(
    steps: impl IntoIterator<Item = &'a Step>,
    runner: &impl Runner,
) -> Result<(), CheckError> {
    for step in steps {
        let passed = runner.run(step).map_err(|source| CheckError::Spawn {
            step: step.name,
            source,
        })?;
        if !passed {
            return Err(CheckError::Failed { step: step.name });
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{lint_sync::SOURCE_ROOTS, workspace};
    use std::{
        cell::RefCell,
        collections::{BTreeMap, BTreeSet},
        ffi::OsStr,
        path::Path,
    };

    struct FakeRunner {
        failing: Option<&'static str>,
        unstartable: Option<&'static str>,
        ran: RefCell<Vec<&'static str>>,
    }

    impl FakeRunner {
        fn passing() -> Self {
            Self {
                failing: None,
                unstartable: None,
                ran: RefCell::new(Vec::new()),
            }
        }
    }

    impl Runner for FakeRunner {
        fn run(&self, step: &Step) -> io::Result<bool> {
            self.ran.borrow_mut().push(step.name);
            if self.unstartable == Some(step.name) {
                return Err(io::Error::from(io::ErrorKind::NotFound));
            }
            Ok(self.failing != Some(step.name))
        }
    }

    const THREE_STEPS: &[Step] = &[
        Step {
            name: "first",
            group: Group::Rust,
            program: Program::OnPath("true"),
            args: &[],
        },
        Step {
            name: "second",
            group: Group::Interface,
            program: Program::OnPath("true"),
            args: &[],
        },
        Step {
            name: "third",
            group: Group::Rust,
            program: Program::OnPath("true"),
            args: &[],
        },
    ];

    #[test]
    fn runs_every_step_in_order_when_all_pass() {
        let runner = FakeRunner::passing();

        let result = run_all(THREE_STEPS, &runner);

        assert!(result.is_ok());
        assert_eq!(*runner.ran.borrow(), ["first", "second", "third"]);
    }

    #[test]
    fn stops_at_the_first_failing_step() {
        let runner = FakeRunner {
            failing: Some("second"),
            ..FakeRunner::passing()
        };

        let result = run_all(THREE_STEPS, &runner);

        assert!(matches!(result, Err(CheckError::Failed { step: "second" })));
        assert_eq!(*runner.ran.borrow(), ["first", "second"]);
    }

    #[test]
    fn reports_a_step_that_cannot_start() {
        let runner = FakeRunner {
            unstartable: Some("first"),
            ..FakeRunner::passing()
        };

        let result = run_all(THREE_STEPS, &runner);

        assert!(matches!(
            result,
            Err(CheckError::Spawn { step: "first", .. })
        ));
        assert_eq!(*runner.ran.borrow(), ["first"]);
    }

    #[test]
    fn selects_every_default_step_without_a_filter() {
        let selected = select(THREE_STEPS, None);

        let names: Vec<&str> = selected.iter().map(|step| step.name).collect();
        assert_eq!(names, ["first", "second", "third"]);
    }

    const RUST_PORTABLE_AND_MOBILE: &[Step] = &[
        Step {
            name: "rust",
            group: Group::Rust,
            program: Program::OnPath("true"),
            args: &[],
        },
        Step {
            name: "portable",
            group: Group::Portable,
            program: Program::OnPath("true"),
            args: &[],
        },
        Step {
            name: "android",
            group: Group::Android,
            program: Program::OnPath("true"),
            args: &[],
        },
        Step {
            name: "ios",
            group: Group::Ios,
            program: Program::OnPath("true"),
            args: &[],
        },
    ];

    #[test]
    fn leaves_only_the_mobile_steps_out_without_a_filter() {
        let selected = select(RUST_PORTABLE_AND_MOBILE, None);

        let names: Vec<&str> = selected.iter().map(|step| step.name).collect();
        assert_eq!(names, ["rust", "portable"]);
    }

    #[test]
    fn selects_the_android_steps_when_asked() {
        let selected = select(RUST_PORTABLE_AND_MOBILE, Some(Group::Android));

        let names: Vec<&str> = selected.iter().map(|step| step.name).collect();
        assert_eq!(names, ["android"]);
    }

    fn names_in(group: Group) -> Vec<&'static str> {
        select(STEPS, Some(group))
            .iter()
            .map(|step| step.name)
            .collect()
    }

    #[test]
    fn the_rust_group_keeps_only_the_checks_that_depend_on_the_platform() {
        assert_eq!(
            names_in(Group::Rust),
            [
                "lint",
                "test",
                "listing speed",
                "cb7 first page speed",
                "rar first page speed",
                "stand-ins speed",
                "title page speed",
                "series books speed",
                "long series scan speed",
                "missing long series speed",
                "library filter speed",
                "library search speed",
                "title re-key speed",
                "profile switch speed",
                "series carry speed",
                "scan speed",
                "cover speed",
                "page speed",
                "cropped page speed",
                "next book speed",
            ]
        );
    }

    #[test]
    fn the_portable_group_holds_the_checks_that_answer_the_same_everywhere() {
        assert_eq!(
            names_in(Group::Portable),
            [
                "format",
                "fuzz format",
                "fuzz lint",
                "engine lint without rar",
                "engine tests without rar",
                "webassembly",
                "dependencies",
                "advisories",
                "advisory match",
                "policy",
                "licences",
                "vendored sources",
                "sync rules",
                "comment rules",
            ]
        );
    }

    #[test]
    fn every_speed_gate_builds_without_the_link_time_optimization_a_release_uses() {
        let manifest =
            std::fs::read_to_string(crate::workspace::root().join("Cargo.toml")).unwrap();
        let gate = manifest
            .split("\n[")
            .find_map(|table| table.strip_prefix("profile.speed-gate]\n"))
            .unwrap();

        assert!(gate.contains("inherits = \"release\""));
        assert!(gate.contains("lto = false"));
        for step in STEPS.iter().filter(|step| step.name.ends_with("speed")) {
            assert!(!step.args.contains(&"--release"), "{}", step.name);
            assert!(
                step.args
                    .windows(2)
                    .any(|pair| pair == ["--cargo-profile", "speed-gate"]),
                "{}",
                step.name
            );
        }
    }

    #[test]
    fn the_android_group_checks_and_unit_tests_the_kotlin_before_running_the_app() {
        assert_eq!(
            names_in(Group::Android),
            [
                "android rust lint",
                "android lint",
                "kotlin unit tests",
                "android tests"
            ]
        );
    }

    #[test]
    fn the_browser_group_runs_the_kit_page_tests_after_the_browser_tests() {
        assert_eq!(
            names_in(Group::Browser),
            ["browser tests", "kit page tests"]
        );
    }

    const ANDROID_CFG: &str = r#"target_os = "android""#;

    fn manifest_of<'a>(path: &str, manifests: &BTreeMap<&str, &'a [u8]>) -> Option<&'a [u8]> {
        if !SOURCE_ROOTS.iter().any(|root| path.starts_with(root)) {
            return None;
        }
        Path::new(path)
            .ancestors()
            .filter_map(Path::to_str)
            .find_map(|folder| manifests.get(folder).copied())
    }

    fn is_rust_with_android_cfg(path: &str, bytes: &[u8]) -> bool {
        let is_rust = Path::new(path).extension() == Some(OsStr::new("rs"));
        is_rust && String::from_utf8_lossy(bytes).contains(ANDROID_CFG)
    }

    fn package_name(manifest: &[u8]) -> String {
        String::from_utf8_lossy(manifest)
            .lines()
            .find_map(|line| line.strip_prefix("name = \"")?.strip_suffix('"'))
            .unwrap()
            .to_owned()
    }

    fn packages_with_android_cfg(files: &[(String, Vec<u8>)]) -> BTreeSet<String> {
        let manifests: BTreeMap<&str, &[u8]> = files
            .iter()
            .filter_map(|(path, bytes)| Some((path.strip_suffix("/Cargo.toml")?, bytes.as_slice())))
            .collect();
        files
            .iter()
            .filter(|(path, bytes)| is_rust_with_android_cfg(path, bytes))
            .filter_map(|(path, _)| manifest_of(path, &manifests))
            .map(package_name)
            .collect()
    }

    fn file(path: &str, contents: &str) -> (String, Vec<u8>) {
        (path.to_owned(), contents.as_bytes().to_vec())
    }

    fn manifest(folder: &str, package: &str) -> (String, Vec<u8>) {
        file(
            &format!("{folder}/Cargo.toml"),
            &format!("[package]\nname = \"{package}\"\n"),
        )
    }

    const ANDROID_ONLY_FUNCTION: &str = "#[cfg(target_os = \"android\")]\nfn on_android() {}\n";

    #[test]
    fn finds_an_android_cfg_in_any_target_of_a_crate() {
        let files = [
            manifest("crates/in-tests", "in-tests"),
            file("crates/in-tests/tests/watch.rs", ANDROID_ONLY_FUNCTION),
            manifest("crates/in-build-script", "in-build-script"),
            file("crates/in-build-script/build.rs", ANDROID_ONLY_FUNCTION),
            manifest("crates/outer/inner", "inner"),
            file("crates/outer/inner/src/lib.rs", ANDROID_ONLY_FUNCTION),
            manifest("app/src-tauri", "app"),
            file("app/src-tauri/benches/open.rs", ANDROID_ONLY_FUNCTION),
        ];

        let packages = packages_with_android_cfg(&files);

        assert_eq!(
            packages,
            BTreeSet::from(["app", "in-build-script", "in-tests", "inner"].map(String::from))
        );
    }

    #[test]
    fn leaves_out_android_cfgs_outside_the_source_roots() {
        let files = [
            manifest("xtask", "xtask"),
            file("xtask/src/check.rs", ANDROID_ONLY_FUNCTION),
        ];

        let packages = packages_with_android_cfg(&files);

        assert_eq!(packages, BTreeSet::new());
    }

    #[test]
    fn the_android_rust_lint_covers_every_crate_with_an_android_cfg() {
        let files = workspace::repository_files(&workspace::root()).unwrap();
        let android_crates = packages_with_android_cfg(&files);

        let linted: BTreeSet<String> = step(Group::Android, "android rust lint")
            .args
            .windows(2)
            .filter(|pair| pair[0] == "--package")
            .map(|pair| pair[1].to_owned())
            .collect();

        assert!(android_crates.contains("omnileaf-app"));
        let unlinted: Vec<&String> = android_crates.difference(&linted).collect();
        assert_eq!(unlinted, Vec::<&String>::new());
    }

    #[test]
    fn the_ios_group_checks_the_ios_only_code_before_running_the_app() {
        assert_eq!(
            names_in(Group::Ios),
            ["ios lint", "folder bookmark tests", "ios tests"]
        );
    }

    #[test]
    fn the_advisory_database_is_checked_apart_from_the_other_dependency_checks() {
        let dependencies = step(Group::Portable, "dependencies").args;
        let advisories = step(Group::Portable, "advisories").args;

        assert_eq!(
            dependencies.last_chunk(),
            Some(&["bans", "licenses", "sources"])
        );
        assert_eq!(advisories.last_chunk(), Some(&["advisories"]));
    }

    fn portable_group_runs_on_the_fuzz_crate(subcommand: &str) -> bool {
        select(STEPS, Some(Group::Portable)).iter().any(|step| {
            step.args.first() == Some(&subcommand)
                && step
                    .args
                    .windows(2)
                    .any(|pair| pair == ["--manifest-path", "fuzz/Cargo.toml"])
        })
    }

    #[test]
    fn the_portable_group_checks_the_fuzz_crate_formatting() {
        assert!(portable_group_runs_on_the_fuzz_crate("fmt"));
    }

    #[test]
    fn the_portable_group_lints_the_fuzz_crate() {
        assert!(portable_group_runs_on_the_fuzz_crate("clippy"));
    }

    #[test]
    fn selects_only_steps_in_the_requested_group() {
        let selected = select(THREE_STEPS, Some(Group::Rust));

        let names: Vec<&str> = selected.iter().map(|step| step.name).collect();
        assert_eq!(names, ["first", "third"]);
    }

    fn named(names: &[&str]) -> Vec<String> {
        names.iter().map(|name| (*name).to_owned()).collect()
    }

    fn narrowed_names(steps: &[&str], skip: &[&str]) -> Result<Vec<&'static str>, UnknownStep> {
        narrow(select(THREE_STEPS, None), &named(steps), &named(skip))
            .map(|narrowed| narrowed.iter().map(|step| step.name).collect())
    }

    #[test]
    fn keeps_every_selected_step_when_none_is_named_or_skipped() {
        assert_eq!(
            narrowed_names(&[], &[]),
            Ok(vec!["first", "second", "third"])
        );
    }

    #[test]
    fn keeps_only_the_named_steps_in_their_usual_order() {
        assert_eq!(
            narrowed_names(&["third", "first"], &[]),
            Ok(vec!["first", "third"])
        );
    }

    #[test]
    fn leaves_out_the_skipped_steps() {
        assert_eq!(narrowed_names(&[], &["second"]), Ok(vec!["first", "third"]));
    }

    #[test]
    fn refuses_to_run_a_step_that_is_not_selected() {
        assert_eq!(
            narrowed_names(&["fourth"], &[]),
            Err(UnknownStep("fourth".to_owned()))
        );
    }

    #[test]
    fn refuses_to_skip_a_step_that_is_not_selected() {
        assert_eq!(
            narrowed_names(&[], &["fourth"]),
            Err(UnknownStep("fourth".to_owned()))
        );
    }

    fn step(group: Group, name: &str) -> &'static Step {
        STEPS
            .iter()
            .find(|step| step.group == group && step.name == name)
            .unwrap()
    }

    #[test]
    fn runs_only_its_partition_of_the_tests() {
        let args = args_with_partition(step(Group::Rust, "test"), Some("hash:2/3"));

        assert_eq!(args.last_chunk(), Some(&["--partition", "hash:2/3"]));
    }

    #[test]
    fn runs_only_its_partition_of_the_android_tests() {
        let args = args_with_partition(step(Group::Android, "android tests"), Some("2/2"));

        assert_eq!(args.last_chunk(), Some(&["--shard", "2/2"]));
    }

    #[test]
    fn runs_every_test_without_a_partition() {
        let args = args_with_partition(step(Group::Rust, "test"), None);

        assert_eq!(args, step(Group::Rust, "test").args);
    }

    #[test]
    fn leaves_the_other_steps_whole_with_a_partition() {
        let args = args_with_partition(step(Group::Rust, "lint"), Some("hash:2/3"));

        assert_eq!(args, step(Group::Rust, "lint").args);
    }
}
