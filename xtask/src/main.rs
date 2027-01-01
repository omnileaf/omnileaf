macro_rules! libarchive_version {
    () => {
        "3.8.10"
    };
}

macro_rules! wry_version {
    () => {
        "0.58.2"
    };
}

mod advisories;
mod android;
mod apple;
mod changelog;
mod changes;
mod check;
mod coverage;
mod dev;
mod device_choice;
mod devices;
mod doctor;
mod files;
mod fixtures;
mod fresh;
mod fuzz_seeds;
mod icons;
mod json;
mod licence_catalogue;
mod licences;
mod lint_comments;
mod lint_sync;
mod policy;
mod port_forward;
mod pre_push;
mod process;
mod published_release;
mod rar_fixtures;
mod release_apk;
mod sample;
mod screenshot;
mod speed;
mod test_device;
mod vendor;
mod vendor_manifest;
mod visual;
mod workspace;

use std::{
    fmt::Display,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::Context;
use clap::{Args, Parser, Subcommand};

use crate::{
    policy::RepositoryFile,
    process::Process,
    test_device::{ALLOW_PHYSICAL_FLAG, PhysicalDevices},
};

const SCREENSHOTS: &str = "target/screenshots";
const DEV_EXAMPLES: &str = "\
Examples:
  cargo xtask dev                                         desktop and every phone platform
  cargo xtask dev --ios-device iphone-18-pro-max          one iOS Simulator or iPhone
  cargo xtask dev --android-device pixel-9-pro            one Android phone or emulator
  cargo xtask dev --platform desktop,ios                  only these platforms
  cargo xtask dev --android-device pixel-9-pro --fresh    start without the app's data

Names ignore case, spaces and dashes. cargo xtask devices lists them.";

#[derive(Parser)]
#[command(about = "Repository automation for Omnileaf")]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(clap::Args)]
struct Narrowing {
    /// Run only this check, by the name it prints; repeat it for more.
    #[arg(long = "step", value_name = "NAME")]
    steps: Vec<String>,
    /// Leave out this check, by the name it prints; repeat it for more.
    #[arg(long, value_name = "NAME")]
    skip: Vec<String>,
    /// Run only this part of the tests, such as `hash:1/3` of the Rust tests or `1/2` of the Android ones.
    #[arg(long)]
    partition: Option<String>,
}

impl Narrowing {
    fn apply(
        &self,
        selected: Vec<&'static check::Step>,
    ) -> anyhow::Result<Vec<&'static check::Step>> {
        let steps = check::narrow(selected, &self.steps, &self.skip)?;
        anyhow::ensure!(
            self.partition.is_none()
                || steps
                    .iter()
                    .any(|step| check::partition_option(step).is_some()),
            "--partition only applies when the test or android tests step runs"
        );
        Ok(steps)
    }
}

#[derive(clap::Args)]
struct Visual {
    /// Run only this surface's checks; every surface when left out.
    #[arg(long, value_enum)]
    surface: Option<visual::Surface>,
    /// Rewrite the baselines that differ, for a deliberate change to how the interface looks.
    #[arg(long)]
    update: bool,
    /// The CPUs the container may use, as Docker's `--cpus` takes them, with at most a Playwright worker for each whole one; `OMNILEAF_VISUAL_CPUS` or 4 when left out.
    #[arg(long)]
    cpus: Option<String>,
    /// The memory the container may use, as Docker's `--memory` takes it, with 2g kept for the servers and at most a Playwright worker for each gigabyte beyond; `OMNILEAF_VISUAL_MEMORY` or 6g when left out.
    #[arg(long)]
    memory: Option<String>,
    /// Arguments for Playwright, after `--`, such as `-- --project ios`.
    #[arg(last = true)]
    playwright_args: Vec<String>,
}

impl Visual {
    fn into_request(self) -> anyhow::Result<visual::Request> {
        Ok(visual::Request {
            surfaces: visual::Surface::chosen(self.surface, &self.playwright_args)?,
            baselines: if self.update {
                visual::Baselines::Update
            } else {
                visual::Baselines::Compare
            },
            limits: visual::Limits::resolve(self.cpus, self.memory, |name| {
                std::env::var(name).ok()
            })?,
            playwright_args: self.playwright_args,
        })
    }
}

#[derive(Args)]
struct Coverage {
    /// Each part's lcov file, as `cargo llvm-cov --lcov` writes it.
    #[arg(required = true)]
    parts: Vec<PathBuf>,
    /// Leave out the files inside a folder of this name, at any depth; repeat it for more.
    #[arg(long, value_name = "FOLDER")]
    leave_out: Vec<String>,
    /// Fail when less than this percentage of the lines ran.
    #[arg(long, value_name = "PERCENT")]
    fail_under_lines: Option<u64>,
}

#[derive(Subcommand)]
enum Fragments {
    /// Check every fragment in `.changes`, every archive in `.changes/released` and that CHANGELOG.md holds each archive's section.
    Check,
    /// Fail when the change since a commit touches what people see and adds no fragment.
    Require {
        /// The commit the change starts from; its merge base with this branch is used.
        #[arg(long)]
        base: String,
        /// Pass without a fragment, for a pull request labelled `no-changelog`.
        #[arg(long)]
        skip: bool,
    },
    /// Print the release notes under a one-line headline, reading a full release from its archive in `.changes/released` and a pre-release or the unreleased notes from the fragments.
    Notes {
        /// The version the notes are for, such as 1.2.0 or 1.2.0-rc.1; the unreleased notes when left out.
        #[arg(long)]
        version: Option<String>,
        /// What to print: markdown for the release page, json for the app's What's new notice.
        #[arg(long, value_enum, default_value = "markdown")]
        format: changelog::Format,
    },
    /// Release a version: archive its notes in `.changes/released`, add them to the top of CHANGELOG.md and remove the fragments it used.
    Release {
        /// The full release version, such as 1.2.0; a pre-release is refused.
        #[arg(long)]
        version: String,
    },
    /// Rewrite each released version's section of CHANGELOG.md from its archive in `.changes/released`, with the headings and type order in `.changes/config.json`.
    Changelog,
}

#[derive(Args)]
struct PullRequestArgs {
    /// The branch a pull request asks to merge into; only one into `main` leaves jobs out.
    #[arg(long)]
    base_branch: Option<String>,
    /// The pull request's labels as a JSON list of names.
    #[arg(long)]
    labels: Option<String>,
}

#[derive(Subcommand)]
enum Command {
    /// Print which areas a change touches since a commit, as `area=true` or `area=false` lines for CI to choose its jobs from, and what a pull request that changes only tests can leave out; every area when no commit is given or the diff cannot be read. Or work with the changelog fragments in `.changes`.
    #[command(args_conflicts_with_subcommands = true)]
    Changes {
        /// The commit the change starts from.
        #[arg(long)]
        base: Option<String>,
        #[command(flatten)]
        pull_request: PullRequestArgs,
        #[command(subcommand)]
        fragments: Option<Fragments>,
    },
    /// Run the checks CI runs on every pull request.
    Check {
        /// Run only this group of checks.
        #[arg(long, value_enum)]
        only: Option<check::Group>,
        #[command(flatten)]
        narrowing: Narrowing,
        /// The Android emulator `--only android` tests on, by name; it picks a running one, or boots one, when left out. A phone is named by its serial and needs `--allow-physical-device` too.
        #[arg(long)]
        android_device: Option<String>,
        /// Let `--only android` install on and test a physical phone named by its serial with `--android-device`; the tests are written for emulators.
        #[arg(long)]
        allow_physical_device: bool,
        /// Start the Android app tests with the test app `app.omnileaf.e2e` cleared; the `app.omnileaf` app is left alone.
        #[arg(long)]
        fresh: bool,
        /// The iOS Simulator `--only ios` tests on, by name; it picks one when left out.
        #[arg(long)]
        ios_device: Option<String>,
    },
    /// Regenerate the interface's TypeScript bindings from the app's commands.
    Bindings,
    /// Add up the line coverage measured in parts and print it by file.
    Coverage(Coverage),
    /// Run the app on the desktop and phones at once, sharing one dev server.
    #[command(after_help = DEV_EXAMPLES)]
    Dev {
        /// The platforms to run; every one this machine can build for when left out.
        #[arg(long = "platform", value_enum, num_args = 1.., value_delimiter = ',')]
        platforms: Vec<dev::Platform>,
        /// The iOS Simulator or device to run on, by name.
        #[arg(long)]
        ios_device: Option<String>,
        /// The Android device or emulator to run on, by name.
        #[arg(long)]
        android_device: Option<String>,
        /// Start the app with no data: remove `app.omnileaf` from the phones, emulators and Simulators, and give the desktop app a new data folder under `target/dev-data`.
        #[arg(long)]
        fresh: bool,
        /// Let `--fresh` remove the app from a physical Android phone named by its serial with `--android-device`, which deletes its data.
        #[arg(long, requires = "fresh")]
        allow_physical_device: bool,
    },
    /// List the phones, emulators and Simulators `dev` can run the app on.
    #[command(
        after_help = "Prints a ready-to-run `cargo xtask dev` line for each kind of device it finds."
    )]
    Devices,
    /// Check that this machine has the tools the repository needs.
    Doctor,
    /// Generate the test fixtures, replacing any from an earlier run.
    Fixtures {
        /// The folder to write them into, relative to the workspace root.
        #[arg(long, default_value = "target/fixtures")]
        out: PathBuf,
    },
    /// Write the fuzz targets' seed inputs into `fuzz/corpus`.
    FuzzSeeds,
    /// Regenerate the app icons from `branding/icon.json`.
    Icons,
    /// Regenerate the licences the app's licences page lists, from the crates it ships.
    Licences {
        /// Only check that the committed licences are current.
        #[arg(long)]
        check: bool,
    },
    /// Make the committed RAR fixtures with RARLAB's `rar`, replacing the earlier ones.
    RarFixtures {
        /// RAR 7 or later, which writes the RAR 5 fixtures.
        #[arg(long)]
        rar5: PathBuf,
        /// RAR 6, which writes the RAR 4 fixtures with `-ma4`.
        #[arg(long)]
        rar4: PathBuf,
    },
    /// Print a release APK's size for each ABI and fail over the 25 MB budget, then start it on an emulator if asked.
    ReleaseApk {
        /// The APK to check.
        apk: PathBuf,
        /// Also install it on an emulator, wait for the first screen, look for crashes in the log, and remove it again.
        #[arg(long)]
        start: bool,
        /// The Android emulator `--start` uses, by name; it picks a running one, or boots one, when left out.
        #[arg(long, requires = "start")]
        android_device: Option<String>,
    },
    /// Check that comments hold no plain notes, warning words or references, and that doc comments stay short and don't restate their item.
    LintComments,
    /// Check that only the write path writes synced state and the projections built from it.
    LintSync,
    /// Check the repository's files against its content rules.
    Policy,
    /// Run the quick checks for what a push changes; git calls this from `.githooks/pre-push`.
    PrePush {
        /// The remote git is pushing to.
        remote: String,
        /// The remote's address, which git passes after its name.
        url: Option<String>,
    },
    /// Have git run the repository's hooks, so a push is checked before it leaves.
    InstallHooks,
    /// Serve the interface in a browser on the sample library, drawn as a platform if one is given.
    Sample {
        /// The platform the page draws, as `?platform=` in the address would choose it.
        #[arg(long, value_enum)]
        platform: Option<sample::Platform>,
        /// Open the kit page, which shows every phone part, instead of the library.
        #[arg(long)]
        kit: bool,
    },
    /// Save what a running phone, emulator or Simulator shows into `target/screenshots`.
    Screenshot {
        /// The device to capture, by name; the only running one when left out.
        #[arg(long)]
        device: Option<String>,
    },
    /// Time the speed checks here and on main, one after the other on this machine, and fail on what is over its budget because of the change and not of the machine.
    Speed(speed::Request),
    /// Compare the interface with its screenshot baselines in the pinned Playwright container, the only place they are taken.
    Visual(Visual),
    /// Print the image the visual checks run in and its digest as GitHub step outputs, refusing one not pinned by a sha256 digest.
    VisualImage,
    /// Check that the vendored files match their MANIFESTs, offline unless asked to compare with upstream.
    VendorCheck {
        /// Also download the pinned upstream tarballs and check the vendored files against them.
        #[arg(long)]
        upstream: bool,
    },
    /// Check every crate for open security advisories, the vendored copies of published crates included.
    Advisories,
}

fn main() -> anyhow::Result<()> {
    match Cli::parse().command {
        Command::Changes {
            fragments: Some(fragments),
            ..
        } => work_with_fragments(fragments)?,
        Command::Changes {
            base,
            pull_request,
            fragments: None,
        } => print_changed_areas(base.as_deref(), &pull_request),
        Command::Check {
            only,
            narrowing,
            android_device,
            allow_physical_device,
            fresh,
            ios_device,
        } => {
            let steps = narrowing.apply(check::select(check::STEPS, only))?;
            let process = process_for_check(
                only,
                android_device.as_deref(),
                PhysicalDevices::from(allow_physical_device),
                fresh,
                ios_device.as_deref(),
            )?
            .with_test_partition(narrowing.partition);
            check::run_all(steps, &process)?;
        }
        Command::Bindings => regenerate_bindings()?,
        Command::Coverage(request) => report_coverage(&request)?,
        Command::Speed(request) => time_against_main(&request)?,
        Command::Dev {
            platforms,
            ios_device,
            android_device,
            fresh,
            allow_physical_device,
        } => run_dev(
            &platforms,
            &dev::Devices {
                ios: ios_device,
                android: android_device,
            },
            fresh.then(|| PhysicalDevices::from(allow_physical_device)),
        )?,
        Command::Devices => list_devices()?,
        Command::Doctor => check_tools()?,
        Command::Fixtures { out } => {
            let out = workspace::root().join(out);
            let written = fixtures::generate(&out)?;
            print_lines(&[format!(
                "wrote {} fixture files to {}",
                written.len(),
                out.display()
            )]);
        }
        Command::FuzzSeeds => write_fuzz_seeds()?,
        Command::Icons => icons::regenerate(&workspace::root())?,
        Command::Licences { check } => {
            let mode = if check {
                licences::Mode::Check
            } else {
                licences::Mode::Write
            };
            licences::regenerate(&workspace::root(), mode)?;
        }
        Command::RarFixtures { rar5, rar4 } => write_rar_fixtures(rar5, rar4)?,
        Command::ReleaseApk {
            apk,
            start,
            android_device,
        } => check_release_apk(&apk, start, android_device.as_deref())?,
        Command::LintComments => lint_comments()?,
        Command::LintSync => lint_sync()?,
        Command::Policy => enforce_policy()?,
        Command::PrePush { remote, .. } => check_push(&remote)?,
        Command::InstallHooks => pre_push::install_hooks(&workspace::root())?,
        Command::Sample { platform, kit } => sample::serve(sample::page(kit), platform)?,
        Command::Screenshot { device } => take_screenshot(device.as_deref())?,
        Command::VendorCheck { upstream } => check_vendored(comparison_for(upstream))?,
        Command::Advisories => advisories::check(&workspace::root())?,
        Command::Visual(visual) => run_visual_checks(&visual.into_request()?)?,
        Command::VisualImage => {
            print_lines(&visual::pinned_image(&workspace::root())?.step_outputs());
        }
    }
    Ok(())
}

fn report_coverage(request: &Coverage) -> anyhow::Result<()> {
    let mut hits = coverage::LineHits::default();
    for part in &request.parts {
        let lcov = std::fs::read_to_string(part)
            .with_context(|| format!("read the coverage in {}", part.display()))?;
        hits.add_part(&lcov)
            .with_context(|| format!("add up the coverage in {}", part.display()))?;
    }
    let root = workspace::root()
        .canonicalize()
        .context("find the checkout")?;
    let hits = hits.within(&root).without_folders(&request.leave_out);
    print_lines(&hits.report());
    if let Some(floor) = request.fail_under_lines {
        hits.total().hold_to_floor(floor)?;
    }
    Ok(())
}

fn time_against_main(request: &speed::Request) -> anyhow::Result<()> {
    let report = speed::run(request)?;
    print_lines(&report.lines());
    report.add_to_job_summary()?;
    anyhow::ensure!(!report.has_failed(), "a speed check failed");
    Ok(())
}

fn check_tools() -> anyhow::Result<()> {
    let os = std::env::consts::OS;
    let android = android::Toolchain::locate(|key| std::env::var_os(key), os);
    let pinned_ndk = android::pinned_ndk(&workspace::root())?;
    let host = doctor::Host {
        os,
        android: android.as_ref(),
        pinned_ndk: &pinned_ndk,
    };
    let report = doctor::render(doctor::REQUIREMENTS, &Process::in_workspace(), &host);
    print_lines(&report.lines);
    if report.missing_for_phones > 0 {
        print_lines(&[format!(
            "{} phone tool(s) missing, which only Android and iOS work needs",
            report.missing_for_phones
        )]);
    }
    anyhow::ensure!(report.missing == 0, "{} tool(s) missing", report.missing);
    Ok(())
}

fn run_visual_checks(request: &visual::Request) -> anyhow::Result<()> {
    let code = visual::run(&workspace::root(), request)?;
    if code != 0 {
        std::process::exit(code);
    }
    Ok(())
}

fn regenerate_bindings() -> anyhow::Result<()> {
    let status = std::process::Command::new("cargo")
        .args([
            "test",
            "--quiet",
            "--locked",
            "--package",
            "omnileaf-app",
            "--lib",
            "commands::tests::committed_bindings_match_the_commands",
        ])
        .env("UPDATE_BINDINGS", "1")
        .current_dir(workspace::root())
        .status()
        .context("run the bindings test")?;
    anyhow::ensure!(status.success(), "regenerating the bindings failed");
    Ok(())
}

fn run_dev(
    platforms: &[dev::Platform],
    chosen: &dev::Devices,
    fresh: Option<PhysicalDevices>,
) -> anyhow::Result<()> {
    let platforms = dev::platforms_to_run(platforms, chosen, std::env::consts::OS)?;
    let devices = dev::settle_devices(&platforms, chosen, &Process::in_workspace())?;
    let root = workspace::root();
    let mut desktop_data = None;
    if let Some(physical) = fresh {
        fresh::clear_phones(&root, &platforms, &devices, chosen, physical)?;
        if platforms.contains(&dev::Platform::Desktop) {
            desktop_data = Some(fresh::start_desktop_data(&root)?);
        }
    }
    let session = dev::Session {
        platforms,
        devices,
        desktop_data,
    };
    dev::run(&root, &session)
}

fn process_for_check(
    only: Option<check::Group>,
    android_device: Option<&str>,
    physical: PhysicalDevices,
    fresh: bool,
    ios_device: Option<&str>,
) -> anyhow::Result<Process> {
    anyhow::ensure!(
        android_device.is_none() || only == Some(check::Group::Android),
        "--android-device only applies with --only android"
    );
    anyhow::ensure!(
        physical == PhysicalDevices::Refused || only == Some(check::Group::Android),
        "{ALLOW_PHYSICAL_FLAG} only applies with --only android"
    );
    anyhow::ensure!(
        ios_device.is_none() || only == Some(check::Group::Ios),
        "--ios-device only applies with --only ios"
    );
    anyhow::ensure!(
        !fresh || only == Some(check::Group::Android),
        "--fresh only applies with --only android"
    );
    match only {
        Some(check::Group::Android) => ready_for_android_tests(android_device, physical, fresh),
        Some(check::Group::Ios) => ready_for_ios_tests(ios_device),
        Some(
            check::Group::Rust
            | check::Group::Portable
            | check::Group::Interface
            | check::Group::Browser
            | check::Group::App,
        )
        | None => Ok(Process::in_workspace()),
    }
}

fn ready_for_ios_tests(chosen: Option<&str>) -> anyhow::Result<Process> {
    let process = Process::in_workspace();
    let udid = test_device::ready_simulator(&process, chosen)?;
    Ok(process.with_step_env(test_device::SIMULATOR_UDID, udid))
}

fn ready_for_android_tests(
    chosen: Option<&str>,
    physical: PhysicalDevices,
    fresh: bool,
) -> anyhow::Result<Process> {
    let process = Process::in_workspace();
    let (os, arch) = (std::env::consts::OS, std::env::consts::ARCH);
    let toolchain = android::Toolchain::locate(|key| std::env::var_os(key), os)
        .context("find the Android SDK; cargo xtask doctor shows how to install it")?;
    let android::NdkSearch::Found(ndk) = &toolchain.ndk else {
        anyhow::bail!("find the Android NDK; cargo xtask doctor shows how to install it");
    };
    let compilers = ndk.lint_compilers(os, arch).with_context(|| {
        format!("find the NDK's clang for this {arch} {os} host; the NDK ships it only for x86_64 Linux, macOS and Windows")
    })?;
    let device = test_device::ready_android(&process, &toolchain, chosen, physical, fresh)?;
    let root = workspace::root();
    test_device::build_android_app(&root, device.target)?;
    Ok(process
        .with_step_envs(test_device::session_env(device.kind, &device.serial, fresh))
        .with_step_env(android::ANDROID_HOME, toolchain.sdk)
        .with_step_env(android::LINT_CC, compilers.cc)
        .with_step_env(android::LINT_AR, compilers.ar))
}

fn check_release_apk(apk: &Path, start: bool, chosen: Option<&str>) -> anyhow::Result<()> {
    let apk_sizes = release_apk::sizes(apk)?;
    let sizes = apk_sizes.for_each_abi();
    print_lines(&sizes);
    print_lines(apk_sizes.published().as_slice());
    if start {
        let toolchain =
            android::Toolchain::locate(|key| std::env::var_os(key), std::env::consts::OS)
                .context("find the Android SDK; cargo xtask doctor shows how to install it")?;
        release_apk::start(
            &Process::in_workspace(),
            &toolchain,
            &workspace::root(),
            apk,
            chosen,
            release_apk::FIRST_SCREEN,
        )?;
        print_lines(&["the first screen was drawn, with no crash in the log"]);
    }
    release_apk::ensure_within_budget(&sizes)
}

fn take_screenshot(chosen: Option<&str>) -> anyhow::Result<()> {
    let os = std::env::consts::OS;
    let android = android::Toolchain::locate(|key| std::env::var_os(key), os);
    let devices = devices::discover(&Process::in_workspace(), android.as_ref(), os)?;
    let device = screenshot::pick_running(&devices, chosen)?;
    let taken_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .context("read the clock")?
        .as_secs();
    let root = workspace::root();
    let path = screenshot::capture(device, android.as_ref(), &root.join(SCREENSHOTS), taken_at)?;
    print_lines(&[path.strip_prefix(&root).unwrap_or(&path).display()]);
    Ok(())
}

fn list_devices() -> anyhow::Result<()> {
    let os = std::env::consts::OS;
    let android = android::Toolchain::locate(|key| std::env::var_os(key), os);
    let devices = devices::discover(&Process::in_workspace(), android.as_ref(), os)?;
    if devices.is_empty() {
        print_lines(&[
            "no phones, emulators or Simulators found; cargo xtask doctor shows what's missing",
        ]);
        return Ok(());
    }
    print_lines(&devices::render(&devices));
    let examples = devices::examples(&devices);
    if !examples.is_empty() {
        print_lines(&["", "run on one with:"]);
        print_lines(&examples);
    }
    Ok(())
}

fn enforce_policy() -> anyhow::Result<()> {
    let root = workspace::root();
    let rules = workspace::policy(&root).context("read the policy lists")?;
    let violations = check_repository(&root, |files| policy::check(files, &rules))?;
    report(&violations, "policy")
}

fn comparison_for(upstream: bool) -> vendor::Comparison {
    if upstream {
        vendor::Comparison::WithUpstream
    } else {
        vendor::Comparison::Offline
    }
}

fn check_vendored(comparison: vendor::Comparison) -> anyhow::Result<()> {
    let problems = vendor::check(&workspace::root(), comparison)?;
    report(&problems, "vendored source")
}

fn lint_comments() -> anyhow::Result<()> {
    let violations = check_repository(&workspace::root(), lint_comments::check)?;
    report(&violations, "comment rule")
}

fn lint_sync() -> anyhow::Result<()> {
    let violations = check_repository(&workspace::root(), lint_sync::check)?;
    report(&violations, "sync rule")
}

fn check_repository<V>(
    root: &Path,
    check: impl FnOnce(&[RepositoryFile<'_>]) -> Vec<V>,
) -> anyhow::Result<Vec<V>> {
    let files = workspace::repository_files(root).context("read the repository files")?;
    let repository: Vec<RepositoryFile<'_>> = files
        .iter()
        .map(|(path, bytes)| RepositoryFile { path, bytes })
        .collect();
    Ok(check(&repository))
}

fn report(violations: &[impl Display], rule: &str) -> anyhow::Result<()> {
    print_lines(violations);
    anyhow::ensure!(
        violations.is_empty(),
        "{} {rule} violation(s)",
        violations.len()
    );
    Ok(())
}

fn check_push(remote: &str) -> anyhow::Result<()> {
    let pushed = std::io::read_to_string(std::io::stdin()).context("read the pushed refs")?;
    pre_push::run(
        &workspace::root(),
        remote,
        &pushed,
        &Process::in_workspace(),
    )
}

fn print_changed_areas(base: Option<&str>, pull_request: &PullRequestArgs) {
    let change = changes::change_since(&workspace::root(), base);
    print_lines(&change.outputs(changes::PullRequest {
        base_branch: pull_request.base_branch.as_deref(),
        labels: pull_request.labels.as_deref(),
    }));
}

fn work_with_fragments(fragments: Fragments) -> anyhow::Result<()> {
    let root = workspace::root();
    match fragments {
        Fragments::Check => {
            let violations = changelog::check(&root)?;
            report(&violations, "changelog")
        }
        Fragments::Require { base, skip } => {
            let changed = changelog::changed_since_merge_base(&root, &base)?;
            changelog::require(&changed, skip).map_err(|missing| anyhow::anyhow!("{missing}"))
        }
        Fragments::Notes { version, format } => {
            let notes = changelog::notes(&root, version.as_deref(), format)?;
            print_text(&notes);
            Ok(())
        }
        Fragments::Release { version } => changelog::release(&root, &version),
        Fragments::Changelog => changelog::rewrite(&root),
    }
}

fn write_fuzz_seeds() -> anyhow::Result<()> {
    let root = workspace::root();
    let corpus = root.join(fuzz_seeds::CORPUS);
    let written = fuzz_seeds::generate(&corpus, &root.join(rar_fixtures::FIXTURES))?;
    print_lines(&[format!(
        "wrote {} seeds to {}",
        written.len(),
        corpus.display()
    )]);
    Ok(())
}

fn write_rar_fixtures(rar5: PathBuf, rar4: PathBuf) -> anyhow::Result<()> {
    let out = workspace::root().join(rar_fixtures::FIXTURES);
    let written = rar_fixtures::generate(&out, &rar_fixtures::InstalledRar { rar5, rar4 })?;
    print_lines(&[format!(
        "wrote {} files to {}",
        written.len(),
        out.display()
    )]);
    Ok(())
}

#[expect(clippy::print_stdout, reason = "the notes are the command's output")]
fn print_text(text: &str) {
    print!("{text}");
}

#[expect(clippy::print_stdout, reason = "the report is the command's output")]
fn print_lines(lines: &[impl Display]) {
    for line in lines {
        println!("{line}");
    }
}

#[cfg(test)]
mod tests {
    use clap::Parser;

    use super::{Cli, Command, Fragments, PullRequestArgs, process_for_check};
    use crate::changelog;
    use crate::check::Group;
    use crate::dev::Platform;
    use crate::test_device::PhysicalDevices;

    fn parsed_platforms(args: &[&str]) -> Vec<Platform> {
        let cli = Cli::try_parse_from(["xtask", "dev"].iter().chain(args)).unwrap();
        let Command::Dev { platforms, .. } = cli.command else {
            panic!("parsed a command other than dev");
        };
        platforms
    }

    #[test]
    fn takes_several_platforms_after_one_flag() {
        for args in [
            &["--platform", "ios", "android"][..],
            &["--platform", "ios,android"],
            &["--platform", "ios", "--platform", "android"],
        ] {
            assert_eq!(
                parsed_platforms(args),
                [Platform::Ios, Platform::Android],
                "{args:?}"
            );
        }
    }

    #[test]
    fn hands_playwright_the_arguments_after_the_visual_flags() {
        let cli = Cli::try_parse_from([
            "xtask",
            "visual",
            "--update",
            "--surface",
            "kit",
            "--",
            "--project",
            "ios",
            "--update",
        ])
        .unwrap();

        let Command::Visual(visual) = cli.command else {
            panic!("parsed a command other than visual");
        };
        let request = visual.into_request().unwrap();
        assert_eq!(request.baselines, crate::visual::Baselines::Update);
        assert_eq!(request.surfaces, [crate::visual::Surface::Kit]);
        assert_eq!(request.playwright_args, ["--project", "ios", "--update"]);
    }

    #[test]
    fn names_each_visual_surface_on_the_command_line() {
        for (name, surface) in [
            ("kit", crate::visual::Surface::Kit),
            ("kit-modes", crate::visual::Surface::KitModes),
            ("routes", crate::visual::Surface::Routes),
            ("routes-desktop", crate::visual::Surface::RoutesDesktop),
        ] {
            let cli = Cli::try_parse_from(["xtask", "visual", "--surface", name]).unwrap();

            let Command::Visual(visual) = cli.command else {
                panic!("parsed a command other than visual");
            };
            assert_eq!(visual.into_request().unwrap().surfaces, [surface], "{name}");
        }
    }

    #[test]
    fn narrows_the_visual_checks_to_the_surface_asked_for() {
        let cli = Cli::try_parse_from(["xtask", "visual", "--surface", "kit"]).unwrap();

        let Command::Visual(visual) = cli.command else {
            panic!("parsed a command other than visual");
        };
        assert_eq!(
            visual.into_request().unwrap().surfaces,
            [crate::visual::Surface::Kit]
        );
    }

    #[test]
    fn allows_a_physical_device_only_for_the_android_tests() {
        let refused = [None, Some(Group::Rust), Some(Group::Ios)].map(|only| {
            process_for_check(only, None, PhysicalDevices::Allowed, false, None).is_err()
        });

        assert_eq!(refused, [true; 3]);
    }

    #[test]
    fn each_fresh_flag_names_the_package_it_acts_on() {
        use clap::CommandFactory;

        let help_of = |subcommand: &str| {
            Cli::command()
                .find_subcommand_mut(subcommand)
                .unwrap()
                .render_long_help()
                .to_string()
        };

        let (check, dev) = (help_of("check"), help_of("dev"));

        assert_eq!(
            (
                check.contains("`app.omnileaf.e2e`"),
                dev.contains("remove `app.omnileaf`")
            ),
            (true, true)
        );
    }

    #[test]
    fn parses_fresh_for_android_app_tests() {
        let normal = Cli::try_parse_from(["xtask", "check", "--only", "android"]).unwrap();
        let fresh =
            Cli::try_parse_from(["xtask", "check", "--only", "android", "--fresh"]).unwrap();

        assert!(matches!(
            normal.command,
            Command::Check { fresh: false, .. }
        ));
        assert!(matches!(fresh.command, Command::Check { fresh: true, .. }));
        assert!(process_for_check(None, None, PhysicalDevices::Refused, true, None).is_err());
    }

    #[test]
    fn allows_a_physical_device_with_fresh_only() {
        let alone = Cli::try_parse_from(["xtask", "dev", "--allow-physical-device"]);
        let with_fresh =
            Cli::try_parse_from(["xtask", "dev", "--fresh", "--allow-physical-device"]);

        assert_eq!((alone.is_err(), with_fresh.is_ok()), (true, true));
    }

    #[test]
    fn takes_the_platform_to_preview_on_the_sample_library() {
        let cli = Cli::try_parse_from(["xtask", "sample", "--platform", "android"]).unwrap();

        let Command::Sample { platform, .. } = cli.command else {
            panic!("parsed a command other than sample");
        };
        assert_eq!(platform, Some(crate::sample::Platform::Android));
    }

    #[test]
    fn takes_the_kit_page_to_open_on_the_sample_library() {
        let cli = Cli::try_parse_from(["xtask", "sample", "--kit"]).unwrap();

        let Command::Sample { kit, .. } = cli.command else {
            panic!("parsed a command other than sample");
        };
        assert!(kit);
    }

    #[test]
    fn compares_the_vendored_files_with_upstream_only_when_asked() {
        let offline = Cli::try_parse_from(["xtask", "vendor-check"]).unwrap();
        let upstream = Cli::try_parse_from(["xtask", "vendor-check", "--upstream"]).unwrap();

        assert!(matches!(
            offline.command,
            Command::VendorCheck { upstream: false }
        ));
        assert!(matches!(
            upstream.command,
            Command::VendorCheck { upstream: true }
        ));
    }

    #[test]
    fn keeps_the_changed_areas_command_beside_the_fragment_commands() {
        let areas = Cli::try_parse_from(["xtask", "changes", "--base", "HEAD^1"]).unwrap();
        let check = Cli::try_parse_from(["xtask", "changes", "check"]).unwrap();
        let notes = Cli::try_parse_from([
            "xtask",
            "changes",
            "notes",
            "--version",
            "1.0.0",
            "--format",
            "json",
        ])
        .unwrap();

        assert!(matches!(
            areas.command,
            Command::Changes {
                base: Some(_),
                fragments: None,
                ..
            }
        ));
        assert!(matches!(
            check.command,
            Command::Changes {
                fragments: Some(Fragments::Check),
                ..
            }
        ));
        assert!(matches!(
            notes.command,
            Command::Changes {
                fragments: Some(Fragments::Notes {
                    format: changelog::Format::Json,
                    ..
                }),
                ..
            }
        ));
    }

    #[test]
    fn takes_the_pull_requests_base_branch_and_labels() {
        let areas = Cli::try_parse_from([
            "xtask",
            "changes",
            "--base",
            "HEAD^1",
            "--base-branch",
            "main",
            "--labels",
            r#"["mobile"]"#,
        ])
        .unwrap();

        assert!(matches!(
            areas.command,
            Command::Changes {
                pull_request: PullRequestArgs {
                    base_branch: Some(branch),
                    labels: Some(labels),
                },
                fragments: None,
                ..
            } if branch == "main" && labels == r#"["mobile"]"#
        ));
    }

    #[test]
    fn needs_a_version_to_release() {
        let release =
            Cli::try_parse_from(["xtask", "changes", "release", "--version", "1.2.0"]).unwrap();
        let no_version = Cli::try_parse_from(["xtask", "changes", "release"]);

        assert!(matches!(
            release.command,
            Command::Changes {
                fragments: Some(Fragments::Release { version }),
                ..
            } if version == "1.2.0"
        ));
        assert!(no_version.is_err());
    }

    #[test]
    fn takes_the_base_and_skip_to_require_a_fragment() {
        let require = Cli::try_parse_from([
            "xtask",
            "changes",
            "require",
            "--base",
            "origin/main",
            "--skip",
        ])
        .unwrap();
        let no_base = Cli::try_parse_from(["xtask", "changes", "require"]);

        assert!(matches!(
            require.command,
            Command::Changes {
                fragments: Some(Fragments::Require { skip: true, .. }),
                ..
            }
        ));
        assert!(no_base.is_err());
    }

    #[test]
    fn makes_the_rar_fixtures_only_with_both_tools_named() {
        let both =
            Cli::try_parse_from(["xtask", "rar-fixtures", "--rar5", "rar7", "--rar4", "rar6"]);
        let one = Cli::try_parse_from(["xtask", "rar-fixtures", "--rar5", "rar7"]);

        assert!(matches!(both.unwrap().command, Command::RarFixtures { .. }));
        assert!(one.is_err());
    }
}
