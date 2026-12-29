use std::path::Path;

use anyhow::Context;

use crate::{pre_push::changed_files, visual::PINNED_IMAGE_FILE};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each area is a separate yes or no that CI reads as its own output"
)]
pub(crate) struct Areas {
    pub(crate) native: bool,
    pub(crate) app: bool,
    pub(crate) site: bool,
    pub(crate) vendor: bool,
    pub(crate) admin: bool,
    pub(crate) dependencies: bool,
    pub(crate) browser_setup: bool,
}

impl Areas {
    pub(crate) const EVERYTHING: Self = Self {
        native: true,
        app: true,
        site: true,
        vendor: true,
        admin: true,
        dependencies: true,
        browser_setup: true,
    };

    fn union(self, other: Self) -> Self {
        Self {
            native: self.native || other.native,
            app: self.app || other.app,
            site: self.site || other.site,
            vendor: self.vendor || other.vendor,
            admin: self.admin || other.admin,
            dependencies: self.dependencies || other.dependencies,
            browser_setup: self.browser_setup || other.browser_setup,
        }
    }

    pub(crate) fn outputs(self) -> [String; 7] {
        [
            format!("native={}", self.native),
            format!("app={}", self.app),
            format!("site={}", self.site),
            format!("vendor={}", self.vendor),
            format!("admin={}", self.admin),
            format!("dependencies={}", self.dependencies),
            format!("browser-setup={}", self.browser_setup),
        ]
    }
}

const NOTHING: Areas = Areas {
    native: false,
    app: false,
    site: false,
    vendor: false,
    admin: false,
    dependencies: false,
    browser_setup: false,
};

const NATIVE: Areas = Areas {
    native: true,
    ..NOTHING
};
const ADMIN_SERVICE: Areas = Areas {
    native: true,
    admin: true,
    ..NOTHING
};
const ADMIN_BROWSER_CHECK: Areas = Areas {
    admin: true,
    ..NOTHING
};
const VENDORED: Areas = Areas {
    native: true,
    vendor: true,
    ..NOTHING
};
const BROWSER_SETUP: Areas = Areas {
    browser_setup: true,
    ..NOTHING
};
const DEPENDENCY_LIST: Areas = Areas {
    dependencies: true,
    ..NOTHING
};
const APP: Areas = Areas {
    app: true,
    ..NOTHING
};
const APP_READ_BY_NATIVE: Areas = Areas {
    native: true,
    app: true,
    ..NOTHING
};
const SITE: Areas = Areas {
    site: true,
    ..NOTHING
};
const BRANDING: Areas = Areas {
    app: true,
    site: true,
    ..NOTHING
};

const BROWSER_SETUP_FILES: &[&str] = &[
    "app/playwright.config.ts",
    "app/package.json",
    "app/vite.config.ts",
    "app/tsconfig.json",
];
const BROWSER_TEST_SCRIPTS: &str = "app/tests/";
const APP_DIR: &str = "app/";
const BROWSER_TESTS: &str = "app/tests/browser/";
const APP_TESTS: &str = "app/tests/app/";
const APP_TESTS_THE_BROWSER_SCRIPTS_IMPORT: &[&str] = &["app/tests/app/json.ts"];
const MAIN_BRANCH: &str = "main";
const EVERY_BROWSER_TEST_LABEL: &str = "full-browser-tests";
const DEVICE_JOBS_LABEL: &str = "mobile";

/// Files outside the native areas that still change how a phone app is built or tested.
const PHONE_APP_SETUP: &[&str] = &[APP_TESTS, "app/package.json", "app/vite.config.ts"];

/// What every page is made of, which the device tests find their way by.
const SHARED_PAGE_PARTS: &[&str] = &[
    "app/src/lib/page/",
    "app/src/lib/navigation/",
    "app/src/lib/notices/",
    "app/src/lib/screenshot-mode/CollectionHeading.svelte",
    "app/src/lib/series/SeriesBar.svelte",
    "app/src/lib/settings/SectionHeading.svelte",
    "app/src/lib/components/ui/context-menu/",
    "app/src/lib/components/ui/dialog/",
    "app/src/lib/components/ui/drawer/",
    "app/src/lib/components/ui/dropdown-menu/",
    "app/src/lib/components/ui/modal/",
    "app/src/lib/components/ui/popover/",
    "app/src/lib/components/ui/select-menu/",
    "app/src/lib/components/ui/sheet/",
    "app/src/lib/components/ui/sonner/",
    "app/src/lib/components/ui/MenuShield.svelte",
    "app/src/lib/components/ui/menu-closing-focus.ts",
    "app/src/lib/components/ui/menu-look.ts",
    "app/src/lib/components/ui/menu-resting-mouse.ts",
    "app/src/lib/components/ui/menu-reveal-taps.ts",
    "app/src/routes/+layout.svelte",
    "app/src/routes/(app)/+layout.svelte",
    "app/src/routes/(app)/settings/+layout.svelte",
];

/// Endings of the interface files that only its unit tests load.
const UNIT_TEST_ENDINGS: &[&str] = &[".test.ts", "Harness.svelte"];

/// Files of the native areas that change neither a phone build nor its native code.
const NOT_IN_PHONE_BUILDS: &[&str] = &[
    "crates/omnileaf-admin/",
    "crates/omnileaf-relay/",
    "crates/omnileaf-windows-probes/",
    "fuzz/",
    "deny.toml",
    "about.toml",
    "app/src/",
    PINNED_IMAGE_FILE,
];

const DEPENDENCY_LISTS: &[&str] = &["Cargo.toml", "Cargo.lock", "deny.toml"];

const RULES: &[(&str, Areas)] = &[
    ("crates/omnileaf-admin/", ADMIN_SERVICE),
    ("app/tests/admin/", ADMIN_BROWSER_CHECK),
    ("app/playwright.admin.config.ts", ADMIN_BROWSER_CHECK),
    ("admin-ui/", ADMIN_BROWSER_CHECK),
    ("app/src-tauri/", NATIVE),
    ("app/src/app.css", APP_READ_BY_NATIVE),
    ("app/src/lib/ipc/bindings.ts", APP_READ_BY_NATIVE),
    (PINNED_IMAGE_FILE, APP_READ_BY_NATIVE),
    ("app/", APP),
    ("site/", SITE),
    ("branding/", BRANDING),
    ("crates/", NATIVE),
    ("xtask/", NATIVE),
    ("fuzz/", NATIVE),
    ("vendor/", VENDORED),
    (".cargo/", NATIVE),
    ("Cargo.toml", NATIVE),
    ("Cargo.lock", NATIVE),
    ("rust-toolchain.toml", NATIVE),
    ("clippy.toml", NATIVE),
    ("deny.toml", NATIVE),
    ("about.toml", NATIVE),
    ("docs/", NOTHING),
    (".changes/", NOTHING),
    ("policy/", NOTHING),
    (".githooks/", NOTHING),
    ("README.md", NOTHING),
    ("CONTRIBUTING.md", NOTHING),
    ("CODE_OF_CONDUCT.md", NOTHING),
    ("SECURITY.md", NOTHING),
    ("TRADEMARKS.md", NOTHING),
    ("LICENSE", NOTHING),
    (".editorconfig", NOTHING),
    (".gitignore", NOTHING),
];

/// Set only when every changed path is a test file of one kind, so CI can leave out what those files cannot affect.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum TestsOnly {
    /// The changed spec files that still exist, named from `app/`.
    BrowserSpecs(Vec<String>),
    Browser,
    App,
    No,
}

/// The pull request CI runs for, as the workflow knows it; both are empty or absent outside one.
#[derive(Debug, Clone, Copy)]
pub(crate) struct PullRequest<'a> {
    pub(crate) base_branch: Option<&'a str>,
    /// The labels' names as a JSON list.
    pub(crate) labels: Option<&'a str>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum BrowserRun {
    /// However much the workflow would run without a narrowing.
    Usual,
    Specs(Vec<String>),
    Whole,
    Skipped,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Jobs {
    browser: BrowserRun,
    device_tests: bool,
    desktop_app: bool,
}

impl Jobs {
    const EVERY_ONE: Self = Self {
        browser: BrowserRun::Usual,
        device_tests: true,
        desktop_app: true,
    };
}

/// Only a pull request into `main` narrows for a change to tests alone, since the top of a stack is what proves the stack.
fn jobs_for(change: &Change, pull_request: PullRequest<'_>) -> Jobs {
    let labels = pull_request
        .labels
        .and_then(|labels| serde_json::from_str::<Vec<String>>(labels).ok());
    let Some(labels) = labels else {
        return Jobs::EVERY_ONE;
    };
    let is_labelled = |name: &str| labels.iter().any(|label| label == name);
    let narrowed_by = if pull_request.base_branch == Some(MAIN_BRANCH) {
        &change.tests_only
    } else {
        &TestsOnly::No
    };
    let mut jobs = match narrowed_by {
        TestsOnly::BrowserSpecs(specs) => Jobs {
            browser: BrowserRun::Specs(specs.clone()),
            desktop_app: false,
            ..Jobs::EVERY_ONE
        },
        TestsOnly::Browser => Jobs {
            browser: BrowserRun::Whole,
            desktop_app: false,
            ..Jobs::EVERY_ONE
        },
        TestsOnly::App => Jobs {
            browser: BrowserRun::Skipped,
            ..Jobs::EVERY_ONE
        },
        TestsOnly::No => Jobs::EVERY_ONE,
    };
    jobs.device_tests = change.reaches_phones || is_labelled(DEVICE_JOBS_LABEL);
    if is_labelled(EVERY_BROWSER_TEST_LABEL) {
        jobs.browser = BrowserRun::Usual;
    }
    jobs
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Change {
    areas: Areas,
    tests_only: TestsOnly,
    reaches_phones: bool,
}

impl Change {
    const EVERYTHING: Self = Self {
        areas: Areas::EVERYTHING,
        tests_only: TestsOnly::No,
        reaches_phones: true,
    };

    pub(crate) fn outputs(&self, pull_request: PullRequest<'_>) -> Vec<String> {
        let jobs = jobs_for(self, pull_request);
        let (run, specs) = match jobs.browser {
            BrowserRun::Usual => ("", String::new()),
            BrowserRun::Specs(specs) => ("specs", specs.join(" ")),
            BrowserRun::Whole => ("whole", String::new()),
            BrowserRun::Skipped => ("none", String::new()),
        };
        let mut lines = Vec::from(self.areas.outputs());
        lines.push(format!("browser-run={run}"));
        lines.push(format!("browser-specs={specs}"));
        lines.push(format!("device-tests={}", jobs.device_tests));
        lines.push(format!("desktop-app={}", jobs.desktop_app));
        lines
    }
}

pub(crate) fn change_since(root: &Path, base: Option<&str>) -> Change {
    let Some(base) = base else {
        return Change::EVERYTHING;
    };
    let changed =
        changed_files(root, base).with_context(|| format!("list the files changed since {base}"));
    change_for(changed, |path| root.join(path).is_file())
}

#[expect(
    clippy::print_stderr,
    reason = "CI shows the warning, so a run that does everything says why"
)]
fn change_for(changed: anyhow::Result<Vec<String>>, exists: impl Fn(&str) -> bool) -> Change {
    match changed {
        Ok(changed) => Change {
            areas: areas_for(&changed),
            tests_only: tests_only(&changed, exists),
            reaches_phones: changed.iter().any(|path| reaches_phones(path)),
        },
        Err(error) => {
            eprintln!("::warning::Running everything: {error:#}");
            Change::EVERYTHING
        }
    }
}

fn tests_only(changed: &[String], exists: impl Fn(&str) -> bool) -> TestsOnly {
    if changed.is_empty() {
        TestsOnly::No
    } else if changed.iter().all(|path| path.starts_with(BROWSER_TESTS)) {
        if changed.iter().all(|path| is_nameable_spec(path)) {
            TestsOnly::BrowserSpecs(
                changed
                    .iter()
                    .filter(|path| exists(path))
                    .filter_map(|path| path.strip_prefix(APP_DIR))
                    .map(str::to_owned)
                    .collect(),
            )
        } else {
            TestsOnly::Browser
        }
    } else if changed.iter().all(|path| is_app_test_alone(path)) {
        TestsOnly::App
    } else {
        TestsOnly::No
    }
}

/// CI splits the specs' names on spaces and matches each as a pattern, so only names that survive both are passed on.
fn is_nameable_spec(path: &str) -> bool {
    path.ends_with(".spec.ts")
        && path
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "/._-".contains(c))
}

fn is_app_test_alone(path: &str) -> bool {
    path.starts_with(APP_TESTS) && !APP_TESTS_THE_BROWSER_SCRIPTS_IMPORT.contains(&path)
}

/// Whether CI's Android and iOS jobs have something to prove about a change to `path`.
fn reaches_phones(path: &str) -> bool {
    let is_listed = |rules: &[&str]| rules.iter().any(|rule| covers(rule, path));
    let is_unit_test = UNIT_TEST_ENDINGS
        .iter()
        .any(|ending| path.ends_with(ending));
    is_listed(PHONE_APP_SETUP)
        || (is_listed(SHARED_PAGE_PARTS) && !is_unit_test)
        || (area_of(path).native && !is_listed(NOT_IN_PHONE_BUILDS))
}

fn areas_for(changed: &[String]) -> Areas {
    changed
        .iter()
        .map(|path| area_of(path))
        .fold(NOTHING, Areas::union)
}

fn area_of(path: &str) -> Areas {
    let areas = RULES
        .iter()
        .find(|(rule, _)| covers(rule, path))
        .map_or(Areas::EVERYTHING, |(_, areas)| *areas);
    let areas = if is_dependency_list(path) {
        areas.union(DEPENDENCY_LIST)
    } else {
        areas
    };
    if is_browser_setup(path) {
        areas.union(BROWSER_SETUP)
    } else {
        areas
    }
}

fn is_browser_setup(path: &str) -> bool {
    BROWSER_SETUP_FILES.contains(&path)
        || path
            .strip_prefix(BROWSER_TEST_SCRIPTS)
            .is_some_and(|rest| !rest.contains('/'))
}

fn is_dependency_list(path: &str) -> bool {
    let file_name = path.rsplit('/').next().unwrap_or(path);
    DEPENDENCY_LISTS.contains(&file_name)
}

fn covers(rule: &str, path: &str) -> bool {
    if rule.ends_with('/') {
        path.starts_with(rule)
    } else {
        path == rule
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NATIVE_DEPENDENCIES: Areas = Areas {
        dependencies: true,
        ..NATIVE
    };

    fn areas(paths: &[&str]) -> Areas {
        let changed: Vec<String> = paths.iter().map(|path| (*path).to_owned()).collect();
        areas_for(&changed)
    }

    #[test]
    fn sends_rust_sources_and_cargo_settings_to_the_native_jobs() {
        for path in [
            "crates/omnileaf-formats/src/lib.rs",
            "app/src-tauri/src/lib.rs",
            "xtask/src/check.rs",
            "fuzz/fuzz_targets/read_cb7.rs",
            ".cargo/config.toml",
            "rust-toolchain.toml",
            "clippy.toml",
            "about.toml",
        ] {
            assert_eq!(areas(&[path]), NATIVE, "{path}");
        }
    }

    #[test]
    fn sends_the_dependency_lists_to_the_native_jobs_and_the_advisory_check() {
        for path in [
            "Cargo.toml",
            "Cargo.lock",
            "deny.toml",
            "crates/omnileaf-db/Cargo.toml",
            "app/src-tauri/Cargo.toml",
            "xtask/Cargo.toml",
            "fuzz/Cargo.toml",
            "fuzz/Cargo.lock",
        ] {
            assert_eq!(areas(&[path]), NATIVE_DEPENDENCIES, "{path}");
        }
    }

    #[test]
    fn leaves_the_advisory_check_out_for_changes_that_keep_the_dependencies() {
        for path in [
            "crates/omnileaf-db/src/lib.rs",
            "fuzz/fuzz_targets/read_cb7.rs",
            "app/src/lib/library/add-folder.ts",
            "docs/code-standards.md",
            "site/src/routes/+page.svelte",
        ] {
            assert!(!areas(&[path]).dependencies, "{path}");
        }
    }

    #[test]
    fn sends_what_sets_up_the_browser_tests_to_every_browser_test() {
        for path in [
            "app/playwright.config.ts",
            "app/package.json",
            "app/vite.config.ts",
            "app/tsconfig.json",
            "app/tests/shard-matrix.ts",
            "app/tests/write-shard-test-list.ts",
            "app/tests/browser-timings.json",
            "package.json",
            "pnpm-lock.yaml",
            "pnpm-workspace.yaml",
            ".node-version",
            ".github/workflows/ci.yml",
            ".github/actions/playwright-browsers/action.yml",
        ] {
            assert!(areas(&[path]).browser_setup, "{path}");
        }
    }

    #[test]
    fn leaves_the_browser_setup_alone_for_specs_and_the_code_they_test() {
        for path in [
            "app/tests/browser/library.spec.ts",
            "app/tests/browser/helpers/open-series.ts",
            "app/tests/app/shard-matrix.test.ts",
            "app/src/lib/library/add-folder.ts",
            "app/src/app.css",
            "crates/omnileaf-db/src/lib.rs",
            "site/src/routes/+page.svelte",
            "docs/code-standards.md",
        ] {
            assert!(!areas(&[path]).browser_setup, "{path}");
        }
    }

    #[test]
    fn checks_the_advisories_when_a_path_is_one_no_rule_knows() {
        assert!(areas(&["server/src/main.rs"]).dependencies);
    }

    #[test]
    fn sends_vendored_sources_to_the_native_jobs_and_the_upstream_comparison() {
        let changed = areas(&["vendor/libarchive-3.8.10/libarchive/archive_read.c"]);

        assert_eq!(changed, VENDORED);
    }

    #[test]
    fn sends_the_interface_to_the_app_jobs() {
        let changed = areas(&["app/src/lib/library/add-folder.ts"]);

        assert_eq!(changed, APP);
    }

    #[test]
    fn sends_the_interface_files_rust_tests_read_to_the_native_jobs_too() {
        for path in ["app/src/app.css", "app/src/lib/ipc/bindings.ts"] {
            assert_eq!(areas(&[path]), APP_READ_BY_NATIVE, "{path}");
        }
    }

    #[test]
    fn sends_the_pinned_visual_image_to_the_rust_tests_that_check_it_too() {
        let changed = areas(&[PINNED_IMAGE_FILE]);

        assert_eq!(changed, APP_READ_BY_NATIVE);
    }

    #[test]
    fn sends_the_admin_service_to_the_native_jobs_and_the_browser_check() {
        let changed = areas(&["crates/omnileaf-admin/src/style.css"]);

        assert_eq!(changed, ADMIN_SERVICE);
    }

    #[test]
    fn sends_the_browser_check_files_to_its_own_job_only() {
        for path in [
            "app/tests/admin/dashboard.spec.ts",
            "app/playwright.admin.config.ts",
        ] {
            assert_eq!(areas(&[path]), ADMIN_BROWSER_CHECK, "{path}");
        }
    }

    #[test]
    fn sends_the_admin_interface_to_the_browser_check_only() {
        for path in ["admin-ui/src/app.css", "admin-ui/package.json"] {
            assert_eq!(areas(&[path]), ADMIN_BROWSER_CHECK, "{path}");
        }
    }

    #[test]
    fn sends_the_website_to_the_site_tests() {
        let changed = areas(&["site/src/routes/+page.svelte"]);

        assert_eq!(changed, SITE);
    }

    #[test]
    fn sends_branding_to_the_app_and_the_site() {
        let changed = areas(&["branding/icon.svg"]);

        assert_eq!(changed, BRANDING);
    }

    #[test]
    fn needs_no_heavy_job_for_docs_and_repository_rules() {
        for path in [
            "README.md",
            "SECURITY.md",
            "LICENSE",
            "docs/code-standards.md",
            ".changes/android-section-tabs.md",
            ".changes/config.json",
            "policy/allowed-hosts.txt",
            ".githooks/pre-push",
            ".editorconfig",
            ".gitignore",
        ] {
            assert_eq!(areas(&[path]), NOTHING, "{path}");
        }
    }

    #[test]
    fn runs_everything_for_ci_and_shared_dependencies() {
        for path in [
            ".github/workflows/ci.yml",
            ".github/actions/rust-gate/action.yml",
            "package.json",
            "pnpm-lock.yaml",
            "pnpm-workspace.yaml",
            ".node-version",
            ".gitattributes",
        ] {
            assert_eq!(areas(&[path]), Areas::EVERYTHING, "{path}");
        }
    }

    #[test]
    fn runs_everything_for_a_path_no_rule_knows() {
        let changed = areas(&["server/src/main.rs"]);

        assert_eq!(changed, Areas::EVERYTHING);
    }

    #[test]
    fn combines_the_areas_of_every_changed_path() {
        let changed = areas(&["site/src/app.css", "crates/omnileaf-db/Cargo.toml"]);

        assert_eq!(
            changed,
            Areas {
                native: true,
                app: false,
                site: true,
                vendor: false,
                admin: false,
                dependencies: true,
                browser_setup: false,
            }
        );
    }

    #[test]
    fn needs_nothing_when_nothing_changed() {
        let changed = areas(&[]);

        assert_eq!(changed, NOTHING);
    }

    fn change(paths: &[&str]) -> Change {
        change_with_deleted(paths, &[])
    }

    fn change_with_deleted(paths: &[&str], deleted: &[&str]) -> Change {
        let changed = paths.iter().map(|path| (*path).to_owned()).collect();
        change_for(Ok(changed), |path| !deleted.contains(&path))
    }

    fn specs(names: &[&str]) -> TestsOnly {
        TestsOnly::BrowserSpecs(names.iter().map(|name| (*name).to_owned()).collect())
    }

    #[test]
    fn names_the_specs_when_only_browser_specs_changed() {
        let changed = change(&[
            "app/tests/browser/library.spec.ts",
            "app/tests/browser/screen-checks.desktop.spec.ts",
        ]);

        assert_eq!(
            changed.tests_only,
            specs(&[
                "tests/browser/library.spec.ts",
                "tests/browser/screen-checks.desktop.spec.ts"
            ])
        );
        assert_eq!(changed.areas, APP);
    }

    #[test]
    fn leaves_a_deleted_spec_out_of_the_specs_to_run() {
        let changed = change_with_deleted(
            &[
                "app/tests/browser/library.spec.ts",
                "app/tests/browser/old.spec.ts",
            ],
            &["app/tests/browser/old.spec.ts"],
        );

        assert_eq!(
            changed.tests_only,
            specs(&["tests/browser/library.spec.ts"])
        );
    }

    #[test]
    fn names_no_spec_when_the_change_only_deletes_specs() {
        let changed = change_with_deleted(
            &["app/tests/browser/old.spec.ts"],
            &["app/tests/browser/old.spec.ts"],
        );

        assert_eq!(changed.tests_only, specs(&[]));
    }

    #[test]
    fn keeps_every_browser_test_when_a_file_specs_can_import_changed() {
        for path in [
            "app/tests/browser/fixtures.ts",
            "app/tests/browser/screen-checks.ts",
            "app/tests/browser/library.speed.ts",
            "app/tests/browser/a spec with spaces.spec.ts",
            "app/tests/browser/$(id).spec.ts",
        ] {
            let changed = change(&["app/tests/browser/library.spec.ts", path]);

            assert_eq!(changed.tests_only, TestsOnly::Browser, "{path}");
        }
    }

    #[test]
    fn keeps_every_browser_test_when_a_shared_file_is_deleted() {
        let changed = change_with_deleted(
            &["app/tests/browser/controls.ts"],
            &["app/tests/browser/controls.ts"],
        );

        assert_eq!(changed.tests_only, TestsOnly::Browser);
    }

    #[test]
    fn says_when_only_app_tests_changed() {
        let changed = change(&["app/tests/app/library.e2e.ts", "app/tests/app/webdriver.ts"]);

        assert_eq!(changed.tests_only, TestsOnly::App);
        assert_eq!(changed.areas, APP);
    }

    #[test]
    fn keeps_the_browser_tests_for_an_app_test_file_their_scripts_import() {
        let changed = change(&["app/tests/app/json.ts"]);

        assert_eq!(changed.tests_only, TestsOnly::No);
    }

    #[test]
    fn narrows_nothing_when_anything_else_changed_too() {
        for path in [
            "app/src/lib/library/add-folder.ts",
            "app/playwright.config.ts",
            "app/tests/browser-timings.json",
            "app/tests/visual/baselines/routes/library-ios.png",
            "app/tests/kit/kit-page.ts",
            "app/tests/app/library.e2e.ts",
            "docs/code-standards.md",
        ] {
            let changed = change(&["app/tests/browser/library.spec.ts", path]);

            assert_eq!(changed.tests_only, TestsOnly::No, "{path}");
        }
    }

    #[test]
    fn narrows_nothing_when_a_spec_is_renamed_out_of_the_test_folder() {
        let changed = change_with_deleted(
            &[
                "app/tests/browser/library.spec.ts",
                "app/src/lib/library/library.test.ts",
            ],
            &["app/tests/browser/library.spec.ts"],
        );

        assert_eq!(changed.tests_only, TestsOnly::No);
    }

    #[test]
    fn narrows_nothing_when_nothing_changed() {
        assert_eq!(change(&[]).tests_only, TestsOnly::No);
    }

    fn git_in(repository: &Path, args: &[&str]) {
        let status = std::process::Command::new("git")
            .args([
                "-c",
                "user.name=Test",
                "-c",
                "user.email=test@example.invalid",
            ])
            .args(args)
            .current_dir(repository)
            .env("GIT_CONFIG_GLOBAL", repository.join("no-global-config"))
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env_remove("GIT_DIR")
            .env_remove("GIT_WORK_TREE")
            .env_remove("GIT_INDEX_FILE")
            .status()
            .unwrap();
        assert!(status.success(), "git {args:?}");
    }

    #[test]
    fn runs_the_device_jobs_for_a_file_renamed_out_of_the_phone_code() {
        let repository = omnileaf_testkit::ScratchFolder::new("renamed");
        repository.write("crates/omnileaf-db/src/lib.rs", b"pub fn open() {}\n");
        repository.write("docs/README.md", b"# Docs\n");
        git_in(repository.path(), &["init", "--quiet"]);
        git_in(repository.path(), &["add", "crates", "docs"]);
        git_in(
            repository.path(),
            &["commit", "--quiet", "--message", "start"],
        );
        git_in(
            repository.path(),
            &["mv", "crates/omnileaf-db/src/lib.rs", "docs/lib.rs"],
        );
        git_in(
            repository.path(),
            &["commit", "--quiet", "--message", "move"],
        );

        let changed = change_since(repository.path(), Some("HEAD^1"));

        assert_ne!(changed, Change::EVERYTHING);
        assert!(jobs_for(&changed, INTO_MAIN).device_tests);
    }

    #[test]
    fn runs_everything_when_the_diff_cannot_be_read() {
        let changed = change_for(Err(anyhow::anyhow!("git diff failed")), |_| true);

        assert_eq!(changed, Change::EVERYTHING);
    }

    #[test]
    fn runs_everything_since_a_commit_this_checkout_does_not_have() {
        let changed = change_since(&crate::workspace::root(), Some("no-such-commit"));

        assert_eq!(changed, Change::EVERYTHING);
    }

    #[test]
    fn runs_everything_when_no_commit_is_named() {
        let changed = change_since(&crate::workspace::root(), None);

        assert_eq!(changed, Change::EVERYTHING);
    }

    const INTO_MAIN: PullRequest<'static> = PullRequest {
        base_branch: Some("main"),
        labels: Some("[]"),
    };

    const LABELLED_MOBILE: PullRequest<'static> = PullRequest {
        labels: Some(r#"["mobile"]"#),
        ..INTO_MAIN
    };

    const STACKED: PullRequest<'static> = PullRequest {
        base_branch: Some("feat/lower-layer"),
        ..INTO_MAIN
    };

    fn every_kind_of_tests_only() -> [Change; 3] {
        [
            change(&["app/tests/browser/library.spec.ts"]),
            change(&["app/tests/browser/controls.ts"]),
            change(&["app/tests/app/library.e2e.ts"]),
        ]
    }

    #[test]
    fn narrows_a_pull_request_into_main_that_changes_only_specs_to_those_specs() {
        let jobs = jobs_for(&change(&["app/tests/browser/library.spec.ts"]), INTO_MAIN);

        assert_eq!(
            jobs,
            Jobs {
                browser: BrowserRun::Specs(vec!["tests/browser/library.spec.ts".to_owned()]),
                device_tests: false,
                desktop_app: false,
            }
        );
    }

    #[test]
    fn runs_every_browser_test_and_no_app_job_when_a_browser_test_helper_changed() {
        let jobs = jobs_for(&change(&["app/tests/browser/controls.ts"]), INTO_MAIN);

        assert_eq!(
            jobs,
            Jobs {
                browser: BrowserRun::Whole,
                device_tests: false,
                desktop_app: false,
            }
        );
    }

    #[test]
    fn runs_the_app_jobs_and_no_browser_test_when_only_app_tests_changed() {
        let jobs = jobs_for(&change(&["app/tests/app/library.e2e.ts"]), INTO_MAIN);

        assert_eq!(
            jobs,
            Jobs {
                browser: BrowserRun::Skipped,
                device_tests: true,
                desktop_app: true,
            }
        );
    }

    fn assert_device_tests(paths: &[&str], pull_request: PullRequest<'_>, expected: bool) {
        for path in paths {
            let jobs = jobs_for(&change(&[path]), pull_request);

            assert_eq!(jobs.device_tests, expected, "{path} {pull_request:?}");
        }
    }

    const PHONE_CODE: &[&str] = &[
        "app/src-tauri/gen/android/app/src/main/java/app/omnileaf/MainActivity.kt",
        "app/src-tauri/gen/android/gradle/libs.versions.toml",
        "app/src-tauri/gen/apple/project.yml",
        "app/src-tauri/src/lib.rs",
        "app/src-tauri/tauri.conf.json",
        "app/src-tauri/build.rs",
        "crates/omnileaf-db/src/lib.rs",
        "crates/omnileaf-folder-access/android/src/main/java/app/omnileaf/Folders.kt",
        "crates/omnileaf-system-bars/ios/Sources/SystemBarsPlugin.swift",
        "vendor/libarchive-3.8.10/libarchive/archive_read.c",
        ".cargo/config.toml",
        "Cargo.toml",
        "Cargo.lock",
        "rust-toolchain.toml",
        "clippy.toml",
        "app/package.json",
        "app/vite.config.ts",
        "pnpm-lock.yaml",
    ];

    const NOT_PHONE_CODE: &[&str] = &[
        "crates/omnileaf-admin/src/main.rs",
        "crates/omnileaf-relay/src/lib.rs",
        "crates/omnileaf-windows-probes/src/lib.rs",
        "fuzz/fuzz_targets/read_cb7.rs",
        "deny.toml",
        "about.toml",
    ];

    const INTERFACE_CODE: &[&str] = &[
        "app/src/lib/library/add-folder.ts",
        "app/src/lib/reader/PagedReader.svelte",
        "app/src/lib/components/ui/spinner/spinner.svelte",
        "app/src/lib/settings/panes.ts",
        "app/src/lib/screenshot-mode/ShortcutDialog.svelte",
        "app/src/routes/(app)/history/+page.svelte",
        "app/src/app.css",
        "app/src/lib/ipc/bindings.ts",
        "app/messages/en.json",
        "app/tests/visual/container-image.txt",
        "branding/icon.svg",
    ];

    #[test]
    fn runs_the_device_jobs_for_what_goes_into_a_phone_build() {
        assert_device_tests(PHONE_CODE, INTO_MAIN, true);
    }

    #[test]
    fn runs_the_device_jobs_for_any_file_among_the_device_tests() {
        let paths = [
            "app/tests/app/library.e2e.ts",
            "app/tests/app/library.ios.e2e.ts",
            "app/tests/app/json.ts",
        ];

        assert_device_tests(&paths, INTO_MAIN, true);
    }

    #[test]
    fn runs_the_device_jobs_for_the_crate_that_makes_the_device_tests_sample_library() {
        assert_device_tests(&["crates/omnileaf-testkit/src/lib.rs"], INTO_MAIN, true);
    }

    #[test]
    fn runs_the_device_jobs_for_the_tooling_that_runs_the_device_tests() {
        let paths = [
            "xtask/src/check.rs",
            "xtask/src/fixtures.rs",
            "xtask/src/test_device.rs",
        ];

        assert_device_tests(&paths, INTO_MAIN, true);
    }

    #[test]
    fn runs_the_device_jobs_for_ci_and_for_a_path_no_rule_knows() {
        let paths = [".github/workflows/ci.yml", "server/src/main.rs"];

        assert_device_tests(&paths, INTO_MAIN, true);
    }

    #[test]
    fn leaves_the_device_jobs_out_for_code_the_phones_never_build() {
        assert_device_tests(NOT_PHONE_CODE, INTO_MAIN, false);
    }

    /// Every file of the change that folded large titles into the top bar, which broke six device tests on `main`.
    const FOLDED_TITLES: &[&str] = &[
        ".changes/android-large-text-titles.md",
        ".changes/android-title-under-bar.md",
        "app/src/app.css",
        "app/src/lib/components/cn.ts",
        "app/src/lib/page/AndroidTopAppBar.svelte",
        "app/src/lib/page/android-top-app-bar-look.test.ts",
        "app/src/lib/page/title-fold.svelte.ts",
        "app/src/lib/page/title-under-bar.test.ts",
        "app/src/lib/page/title-under-bar.ts",
        "app/src/lib/page/top-bar.ts",
        "app/src/lib/reader/reading-settings-look.ts",
        "app/src/lib/screenshot-mode/CollectionHeading.svelte",
        "app/src/lib/series/SeriesBar.svelte",
        "app/src/lib/theme/android-type-tracking.test.ts",
        "app/src/lib/theme/title-growth.test.ts",
        "app/src/routes/(app)/settings/+page.svelte",
        "app/tests/browser/android-title-fold.spec.ts",
    ];

    #[test]
    fn runs_the_device_jobs_for_the_change_that_folded_titles_into_the_top_bar() {
        assert!(jobs_for(&change(FOLDED_TITLES), INTO_MAIN).device_tests);
    }

    #[test]
    fn runs_the_device_jobs_for_the_page_parts_every_device_test_reads() {
        let paths = [
            "app/src/lib/page/PageHeading.svelte",
            "app/src/lib/screenshot-mode/CollectionHeading.svelte",
            "app/src/lib/settings/SectionHeading.svelte",
            "app/src/lib/series/SeriesBar.svelte",
            "app/src/lib/page/AndroidTopAppBar.svelte",
            "app/src/lib/navigation/AppNavigation.svelte",
            "app/src/lib/components/ui/dialog/dialog-content.svelte",
            "app/src/lib/components/ui/drawer/sheet-bar.svelte",
            "app/src/lib/components/ui/dropdown-menu/dropdown-menu-content.svelte",
            "app/src/lib/components/ui/MenuShield.svelte",
            "app/src/lib/notices/ToastCard.svelte",
            "app/src/routes/+layout.svelte",
            "app/src/routes/(app)/+layout.svelte",
            "app/src/routes/(app)/settings/+layout.svelte",
        ];

        assert_device_tests(&paths, INTO_MAIN, true);
        assert_device_tests(&paths, STACKED, true);
    }

    #[test]
    fn leaves_the_device_jobs_out_for_the_shared_page_parts_own_unit_tests() {
        let paths = [
            "app/src/lib/page/title-under-bar.test.ts",
            "app/src/lib/navigation/screen-transition.svelte.test.ts",
            "app/src/lib/notices/NoticeOverSheetHarness.svelte",
            "app/src/lib/components/ui/sheet/SheetHarness.svelte",
        ];

        assert_device_tests(&paths, INTO_MAIN, false);
        assert_device_tests(&paths, LABELLED_MOBILE, true);
    }

    #[test]
    fn names_only_shared_page_parts_that_exist() {
        let root = crate::workspace::root();

        for part in SHARED_PAGE_PARTS {
            let path = root.join(part);

            assert!(
                if part.ends_with('/') {
                    path.is_dir()
                } else {
                    path.is_file()
                },
                "{part}"
            );
        }
    }

    #[test]
    fn leaves_the_device_jobs_out_for_the_interface_the_website_and_docs() {
        assert_device_tests(INTERFACE_CODE, INTO_MAIN, false);
        assert_device_tests(
            &[
                "docs/code-standards.md",
                "README.md",
                ".changes/android-section-tabs.md",
                "site/src/routes/+page.svelte",
                "admin-ui/src/app.css",
                "app/tests/browser/library.spec.ts",
            ],
            INTO_MAIN,
            false,
        );
    }

    #[test]
    fn runs_the_device_jobs_for_a_change_that_holds_one_file_for_the_phones() {
        let changed = change(&["docs/code-standards.md", "app/tests/app/library.e2e.ts"]);

        assert!(jobs_for(&changed, INTO_MAIN).device_tests);
    }

    #[test]
    fn runs_the_device_jobs_for_any_change_labelled_mobile() {
        assert_device_tests(NOT_PHONE_CODE, LABELLED_MOBILE, true);
        assert_device_tests(INTERFACE_CODE, LABELLED_MOBILE, true);
        assert_device_tests(
            &[
                "docs/code-standards.md",
                "app/tests/browser/library.spec.ts",
            ],
            LABELLED_MOBILE,
            true,
        );
    }

    #[test]
    fn decides_the_device_jobs_the_same_way_under_another_pull_request() {
        assert_device_tests(PHONE_CODE, STACKED, true);
        assert_device_tests(INTERFACE_CODE, STACKED, false);
    }

    #[test]
    fn narrows_no_other_job_when_the_base_is_not_main() {
        for base_branch in [Some("feat/lower-layer"), Some("mainline"), Some(""), None] {
            for changed in every_kind_of_tests_only() {
                let pull_request = PullRequest {
                    base_branch,
                    ..INTO_MAIN
                };

                let jobs = jobs_for(&changed, pull_request);

                assert_eq!(
                    (jobs.browser, jobs.desktop_app),
                    (BrowserRun::Usual, true),
                    "{base_branch:?} {changed:?}"
                );
            }
        }
    }

    #[test]
    fn leaves_the_browser_tests_as_they_are_when_the_label_asks_for_every_one() {
        let labelled = PullRequest {
            labels: Some(r#"["full-browser-tests"]"#),
            ..INTO_MAIN
        };

        for changed in every_kind_of_tests_only() {
            let jobs = jobs_for(&changed, labelled);

            assert_eq!(jobs.browser, BrowserRun::Usual, "{changed:?}");
            assert_eq!(
                jobs.device_tests,
                changed.tests_only == TestsOnly::App,
                "{changed:?}"
            );
        }
    }

    #[test]
    fn narrows_nothing_when_the_labels_cannot_be_read() {
        for labels in [None, Some(""), Some("mobile"), Some("{}"), Some("[1]")] {
            for changed in every_kind_of_tests_only() {
                let pull_request = PullRequest {
                    labels,
                    ..INTO_MAIN
                };

                let jobs = jobs_for(&changed, pull_request);

                assert_eq!(jobs, Jobs::EVERY_ONE, "{labels:?} {changed:?}");
            }
        }
    }

    #[test]
    fn the_workflow_leaves_a_job_out_only_on_the_value_that_asks_for_it() {
        const PASSED_ON: &[&str] = &[
            "browser-run: ${{ steps.areas.outputs.browser-run }}",
            "BROWSER_RUN: ${{ steps.areas.outputs.browser-run }}",
            "BROWSER_RUN: ${{ needs.changes.outputs.browser-run }}",
            "device-tests: ${{ steps.areas.outputs.device-tests }}",
            "desktop-app: ${{ steps.areas.outputs.desktop-app }}",
        ];
        let path = crate::workspace::root().join(".github/workflows/ci.yml");
        let workflow = std::fs::read_to_string(path).unwrap();

        for (output, comparison) in [
            ("browser-run", " != 'none'"),
            ("device-tests", " != 'false'"),
            ("desktop-app", " != 'false'"),
        ] {
            let read = format!(".outputs.{output}");
            let mut comparisons = 0;
            for line in workflow.lines().map(str::trim) {
                if PASSED_ON.contains(&line) {
                    continue;
                }
                for after in line.split(&read).skip(1) {
                    assert!(after.starts_with(comparison), "{line}");
                    comparisons += 1;
                }
            }
            assert!(comparisons > 0, "no job reads {output}");
        }
    }

    fn ci_workflow() -> String {
        let path = crate::workspace::root().join(".github/workflows/ci.yml");
        std::fs::read_to_string(path).unwrap()
    }

    fn condition_of<'a>(workflow: &'a str, job: &str) -> &'a str {
        let body = workflow.split_once(&format!("\n  {job}:\n")).unwrap().1;
        body.lines()
            .find_map(|line| line.strip_prefix("    if: "))
            .unwrap()
    }

    #[test]
    fn the_workflow_runs_the_device_jobs_on_a_pull_request_whenever_the_change_asks_for_them() {
        const CONDITION: &str = "${{ !cancelled() && (github.event_name == 'push' || github.event_name == 'schedule' || needs.changes.outputs.labels == '' || (github.event_name == 'pull_request' && needs.changes.outputs.device-tests != 'false')) }}";
        let workflow = ci_workflow();

        for job in ["android", "ios"] {
            assert_eq!(condition_of(&workflow, job), CONDITION, "{job}");
        }
    }

    #[test]
    fn the_workflow_runs_the_macos_jobs_when_the_labels_are_missing() {
        let workflow = ci_workflow();

        for job in ["rust-macos", "fixtures-macos", "app-macos"] {
            let condition = condition_of(&workflow, job);

            assert!(
                condition.contains("needs.changes.outputs.labels == '' || contains("),
                "{job}: {condition}"
            );
        }
    }

    #[test]
    fn the_workflow_never_parses_missing_labels() {
        let workflow = ci_workflow();
        let mut readers = 0;

        for after in workflow
            .split("fromJSON(needs.changes.outputs.labels")
            .skip(1)
        {
            assert!(after.starts_with(" || '[]')"), "{after:.60}");
            readers += 1;
        }

        assert!(readers > 0, "no job reads the labels");
    }

    #[test]
    fn writes_the_jobs_after_the_areas() {
        let lines = change(&[
            "app/tests/browser/about.spec.ts",
            "app/tests/browser/library.spec.ts",
        ])
        .outputs(INTO_MAIN);

        assert_eq!(
            lines[7..],
            [
                "browser-run=specs",
                "browser-specs=tests/browser/about.spec.ts tests/browser/library.spec.ts",
                "device-tests=false",
                "desktop-app=false"
            ]
        );
        assert_eq!(
            Change::EVERYTHING.outputs(INTO_MAIN)[7..],
            [
                "browser-run=",
                "browser-specs=",
                "device-tests=true",
                "desktop-app=true"
            ]
        );
    }

    const DESKTOP_ONLY_TARGETS: &[&str] = &[
        "cfg(windows)",
        "cfg(target_os = \"linux\")",
        "cfg(target_os = \"macos\")",
        "cfg(not(any(target_os = \"android\", target_os = \"ios\")))",
    ];

    fn workspace_metadata() -> serde_json::Value {
        let output = std::process::Command::new(env!("CARGO"))
            .args(["metadata", "--format-version=1", "--no-deps", "--locked"])
            .current_dir(crate::workspace::root())
            .output()
            .unwrap();
        serde_json::from_slice(&output.stdout).unwrap()
    }

    fn folder_of(metadata: &serde_json::Value, package: &serde_json::Value) -> String {
        let manifest = Path::new(package["manifest_path"].as_str().unwrap());
        let root = metadata["workspace_root"].as_str().unwrap();
        let folder = manifest.parent().unwrap().strip_prefix(root).unwrap();
        format!("{}/", folder.to_str().unwrap().replace('\\', "/"))
    }

    fn is_built_into_a_phone(dependency: &serde_json::Value) -> bool {
        dependency["kind"] != "dev"
            && !dependency["target"]
                .as_str()
                .is_some_and(|target| DESKTOP_ONLY_TARGETS.contains(&target))
    }

    #[test]
    fn leaves_out_of_the_device_jobs_only_the_crates_no_phone_build_links() {
        let metadata = workspace_metadata();
        let packages = metadata["packages"].as_array().unwrap();
        let mut linked = std::collections::BTreeSet::new();
        let mut waiting = vec!["omnileaf-app"];
        while let Some(name) = waiting.pop() {
            let Some(package) = packages.iter().find(|package| package["name"] == name) else {
                continue;
            };
            if linked.insert(folder_of(&metadata, package)) {
                waiting.extend(
                    package["dependencies"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .filter(|dependency| is_built_into_a_phone(dependency))
                        .map(|dependency| dependency["name"].as_str().unwrap()),
                );
            }
        }

        let mut unlinked: std::collections::BTreeSet<String> = packages
            .iter()
            .map(|package| folder_of(&metadata, package))
            .filter(|folder| !linked.contains(folder))
            .collect();
        let left_out: std::collections::BTreeSet<String> = NOT_IN_PHONE_BUILDS
            .iter()
            .filter(|rule| rule.starts_with("crates/"))
            .map(|rule| (*rule).to_owned())
            .collect();

        assert!(linked.contains("crates/omnileaf-db/"));
        assert!(unlinked.remove("crates/omnileaf-testkit/"));
        assert!(unlinked.remove("xtask/"));
        assert_eq!(left_out, unlinked);
    }

    #[test]
    fn writes_one_github_output_line_per_area() {
        let lines = SITE.outputs();

        assert_eq!(
            lines,
            [
                "native=false",
                "app=false",
                "site=true",
                "vendor=false",
                "admin=false",
                "dependencies=false",
                "browser-setup=false"
            ]
        );
    }
}
