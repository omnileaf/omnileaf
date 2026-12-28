use std::{
    collections::BTreeMap,
    fmt,
    fs::{self, File},
    path::{self, Path},
    thread,
    time::{Duration, Instant},
};

use anyhow::Context;
use zip::ZipArchive;

use crate::{android, process::Machine, test_device};

const NATIVE_LIBRARIES: &str = "lib/";
/// The ABIs `release.yml` builds, all in one file.
const PUBLISHED_ABIS: &[&str] = &["arm64-v8a", "armeabi-v7a"];
const BYTES_PER_MB: u64 = 1_000_000;
const SIZE_BUDGET: u64 = 25 * BYTES_PER_MB;

const APP_ID: &str = "app.omnileaf";
const MAIN_SCREEN: &str = "app.omnileaf/.MainActivity";
const ENGLISH_MESSAGES: &str = "app/messages/en.json";
const FIRST_SCREEN_TITLE: &str = "first_launch_welcome_title";
const DUMP_SCREEN: &[&str] = &["exec-out", "uiautomator", "dump", "/dev/tty"];
const CRASH_LOG: &[&str] = &["logcat", "-b", "crash", "-d", "-v", "brief"];
/// What the app logs when R8 removed or renamed something that is looked up by name, which Tauri catches and turns into a failed command.
const MISSING_BY_NAME: &[&str] = &[
    "ClassNotFoundException",
    "NoClassDefFoundError",
    "NoSuchFieldError",
    "NoSuchMethodError",
    "NoSuchMethodException",
    "UnsatisfiedLinkError",
];

/// How a release build's log line starts for a failure in the app's own Rust code, which leaves out what failed.
const OWN_ERROR: &str = "ERROR omnileaf_";

/// How a panic in Rust code reaches the device log, where it leaves the app running when it unwinds off the main thread.
const PANIC: &str = "RustStdoutStderr: panic";

/// How long to wait for the first screen, and how often to look for it.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Patience {
    timeout: Duration,
    poll: Duration,
}

pub(crate) const FIRST_SCREEN: Patience = Patience {
    timeout: Duration::from_secs(60),
    poll: Duration::from_secs(1),
};

/// The package's size for phones of one ABI, as if it held no other ABI's native libraries.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct AbiSize {
    abi: String,
    bytes: u64,
}

impl AbiSize {
    fn is_over_budget(&self) -> bool {
        self.bytes > SIZE_BUDGET
    }
}

impl fmt::Display for AbiSize {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.abi, in_megabytes(self.bytes))
    }
}

fn in_megabytes(bytes: u64) -> String {
    let tenths = (bytes * 10).div_ceil(BYTES_PER_MB);
    format!("{}.{} MB", tenths / 10, tenths % 10)
}

/// What an APK holds for every phone, and the native libraries it holds for each ABI.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ApkSizes {
    shared: u64,
    libraries: BTreeMap<String, u64>,
}

impl ApkSizes {
    pub(crate) fn for_each_abi(&self) -> Vec<AbiSize> {
        self.libraries
            .iter()
            .map(|(abi, bytes)| AbiSize {
                abi: abi.clone(),
                bytes: self.shared + bytes,
            })
            .collect()
    }

    /// The size of the file a release publishes, unless the APK lacks one of its ABIs.
    pub(crate) fn published(&self) -> Option<String> {
        let libraries = PUBLISHED_ABIS
            .iter()
            .map(|abi| self.libraries.get(*abi))
            .sum::<Option<u64>>()?;
        Some(format!(
            "published file ({}): {}",
            PUBLISHED_ABIS.join(", "),
            in_megabytes(self.shared + libraries)
        ))
    }
}

pub(crate) fn sizes(apk: &Path) -> anyhow::Result<ApkSizes> {
    let file = File::open(apk).with_context(|| format!("open {}", apk.display()))?;
    let whole = file
        .metadata()
        .with_context(|| format!("read the size of {}", apk.display()))?
        .len();
    let mut archive =
        ZipArchive::new(file).with_context(|| format!("read {} as an APK", apk.display()))?;
    let mut libraries: BTreeMap<String, u64> = BTreeMap::new();
    for index in 0..archive.len() {
        let entry = archive.by_index_raw(index)?;
        let abi = entry
            .name()?
            .strip_prefix(NATIVE_LIBRARIES)
            .and_then(|path| path.split_once('/'))
            .map(|(abi, _)| abi.to_owned());
        if let Some(abi) = abi {
            *libraries.entry(abi).or_default() += entry.compressed_size();
        }
    }
    anyhow::ensure!(
        !libraries.is_empty(),
        "{} holds no native libraries",
        apk.display()
    );
    let shared = whole.saturating_sub(libraries.values().sum());
    Ok(ApkSizes { shared, libraries })
}

pub(crate) fn ensure_within_budget(sizes: &[AbiSize]) -> anyhow::Result<()> {
    let over: Vec<String> = sizes
        .iter()
        .filter(|size| size.is_over_budget())
        .map(ToString::to_string)
        .collect();
    anyhow::ensure!(
        over.is_empty(),
        "over the budget of {} for one ABI: {}",
        in_megabytes(SIZE_BUDGET),
        over.join(", ")
    );
    Ok(())
}

/// Installs the APK on an emulator with no data of its own, starts it, and fails unless the first screen is drawn and the log is free of crashes, of errors of its own and of lookups the shrinker broke.
pub(crate) fn start(
    machine: &impl Machine,
    toolchain: &android::Toolchain,
    root: &Path,
    apk: &Path,
    chosen: Option<&str>,
    patience: Patience,
) -> anyhow::Result<()> {
    let title = first_screen_title(root)?;
    let serial = test_device::ready_emulator(machine, toolchain, chosen)?;
    let adb = toolchain.adb();
    let on_device =
        |args: &[&str]| machine.output_of(adb.as_os_str(), &[&["-s", &serial], args].concat());
    let apk = path::absolute(apk).with_context(|| format!("find {}", apk.display()))?;
    let apk = apk
        .to_str()
        .with_context(|| format!("name {} to adb", apk.display()))?;
    let packages = on_device(&["shell", "pm", "list", "packages", APP_ID])
        .with_context(|| format!("list the apps on {serial}"))?;
    anyhow::ensure!(
        !is_installed(&packages),
        "{APP_ID} is already on {serial}; uninstall it first, because this check starts from a first launch and removes the app after"
    );
    on_device(&["install", apk]).with_context(|| format!("install the APK on {serial}"))?;
    let outcome = first_launch(on_device, &title, patience);
    on_device(&["uninstall", APP_ID]).with_context(|| format!("remove {APP_ID} from {serial}"))?;
    outcome
}

/// The listing also names every package whose name only starts with the app's.
fn is_installed(packages: &str) -> bool {
    packages
        .lines()
        .any(|line| line.trim().strip_prefix("package:") == Some(APP_ID))
}

fn first_screen_title(root: &Path) -> anyhow::Result<String> {
    let messages: BTreeMap<String, serde_json::Value> = serde_json::from_str(
        &fs::read_to_string(root.join(ENGLISH_MESSAGES)).context("read the English messages")?,
    )
    .context("parse the English messages")?;
    messages
        .get(FIRST_SCREEN_TITLE)
        .and_then(|message| message.as_str())
        .map(str::to_owned)
        .with_context(|| format!("find {FIRST_SCREEN_TITLE} in the English messages"))
}

fn first_launch(
    on_device: impl Fn(&[&str]) -> anyhow::Result<String>,
    title: &str,
    patience: Patience,
) -> anyhow::Result<()> {
    on_device(&["logcat", "-b", "all", "-c"]).context("clear the device log")?;
    on_device(&["shell", "am", "start", "-W", "-n", MAIN_SCREEN]).context("start the app")?;
    let deadline = Instant::now() + patience.timeout;
    let is_drawn = loop {
        if on_device(DUMP_SCREEN).is_ok_and(|screen| screen.contains(title)) {
            break true;
        }
        if Instant::now() >= deadline {
            break false;
        }
        thread::sleep(patience.poll);
    };
    let crash = on_device(CRASH_LOG).context("read the crash log")?;
    anyhow::ensure!(!crash.contains(APP_ID), "the app crashed:\n{crash}");
    let pid = on_device(&["shell", "pidof", APP_ID]).context("find the app's process")?;
    let log = on_device(&["logcat", "-d", "--pid", pid.trim()]).context("read the app's log")?;
    let missing = lines_with(&log, MISSING_BY_NAME);
    anyhow::ensure!(
        missing.is_empty(),
        "the app looked up something by name that is not in the APK; keep it in proguard-rules.pro:\n{}",
        missing.join("\n")
    );
    let panics = lines_with(&log, &[PANIC]);
    anyhow::ensure!(
        panics.is_empty(),
        "Rust code panicked:\n{}",
        panics.join("\n")
    );
    let failed = lines_with(&log, &[OWN_ERROR]);
    anyhow::ensure!(
        failed.is_empty(),
        "the app logged an error:\n{}",
        failed.join("\n")
    );
    anyhow::ensure!(
        is_drawn,
        "the first screen was not drawn within {:?}:\n{log}",
        patience.timeout
    );
    Ok(())
}

fn lines_with<'log>(log: &'log str, any_of: &[&str]) -> Vec<&'log str> {
    log.lines()
        .filter(|line| any_of.iter().any(|text| line.contains(text)))
        .collect()
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, env, ffi::OsStr, io::Write as _, path::PathBuf, process};

    use zip::{CompressionMethod, ZipWriter, write::SimpleFileOptions};

    use super::*;

    const EMULATOR: &str = "emulator-5554";
    const TITLE: &str = "Welcome";
    const ONE_LOOK: Patience = Patience {
        timeout: Duration::ZERO,
        poll: Duration::ZERO,
    };

    fn scratch(name: &str) -> PathBuf {
        let folder = env::temp_dir().join(format!("xtask-release-apk-{name}-{}", process::id()));
        fs::create_dir_all(&folder).unwrap();
        folder
    }

    fn apk_with(name: &str, entries: &[(&str, usize)]) -> PathBuf {
        let path = scratch(name).join("app.apk");
        let mut writer = ZipWriter::new(File::create(&path).unwrap());
        let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        for (entry, bytes) in entries {
            writer.start_file(*entry, stored).unwrap();
            writer.write_all(&vec![0; *bytes]).unwrap();
        }
        writer.finish().unwrap();
        path
    }

    fn remove(apk: &Path) {
        fs::remove_dir_all(apk.parent().unwrap()).unwrap();
    }

    #[test]
    fn counts_the_shared_files_and_only_its_own_libraries_for_each_abi() {
        let apk = apk_with(
            "sizes",
            &[
                ("classes.dex", 1_000),
                ("lib/arm64-v8a/libapp.so", 40_000),
                ("lib/armeabi-v7a/libapp.so", 20_000),
                ("lib/armeabi-v7a/libother.so", 5_000),
            ],
        );
        let whole = fs::metadata(&apk).unwrap().len();

        let sizes = sizes(&apk).unwrap().for_each_abi();

        remove(&apk);
        assert_eq!(
            sizes,
            [
                AbiSize {
                    abi: "arm64-v8a".to_owned(),
                    bytes: whole - 25_000,
                },
                AbiSize {
                    abi: "armeabi-v7a".to_owned(),
                    bytes: whole - 40_000,
                },
            ]
        );
    }

    fn apk_sizes(libraries: &[(&str, u64)]) -> ApkSizes {
        ApkSizes {
            shared: 2 * BYTES_PER_MB,
            libraries: libraries
                .iter()
                .map(|(abi, megabytes)| ((*abi).to_owned(), megabytes * BYTES_PER_MB))
                .collect(),
        }
    }

    #[test]
    fn counts_both_phone_abis_and_not_the_emulators_in_the_published_file() {
        let sizes = apk_sizes(&[("arm64-v8a", 14), ("armeabi-v7a", 13), ("x86_64", 15)]);

        assert_eq!(
            sizes.published().as_deref(),
            Some("published file (arm64-v8a, armeabi-v7a): 29.0 MB")
        );
    }

    #[test]
    fn names_no_published_file_for_an_apk_without_every_published_abi() {
        assert_eq!(apk_sizes(&[("x86_64", 15)]).published(), None);
    }

    #[test]
    fn refuses_an_apk_without_native_libraries() {
        let apk = apk_with("no-libraries", &[("classes.dex", 10)]);

        let sizes = sizes(&apk);

        remove(&apk);
        assert!(sizes.is_err());
    }

    fn of_bytes(bytes: u64) -> AbiSize {
        AbiSize {
            abi: "arm64-v8a".to_owned(),
            bytes,
        }
    }

    #[test]
    fn passes_a_package_of_exactly_the_budget() {
        assert!(ensure_within_budget(&[of_bytes(SIZE_BUDGET)]).is_ok());
    }

    #[test]
    fn names_each_abi_over_the_budget_with_its_size_rounded_up() {
        let over = ensure_within_budget(&[of_bytes(SIZE_BUDGET), of_bytes(SIZE_BUDGET + 1)]);

        assert_eq!(
            over.unwrap_err().to_string(),
            "over the budget of 25.0 MB for one ABI: arm64-v8a: 25.1 MB"
        );
    }

    struct FakeEmulator {
        qemu: &'static str,
        packages: Option<&'static str>,
        install_failure: Option<&'static str>,
        screen: &'static str,
        crash: &'static str,
        log: &'static str,
        calls: RefCell<Vec<String>>,
    }

    impl FakeEmulator {
        fn showing(screen: &'static str) -> Self {
            Self {
                qemu: "1\n",
                packages: Some("package:app.omnileaf.e2e\n"),
                install_failure: None,
                screen,
                crash: "",
                log: "",
                calls: RefCell::default(),
            }
        }

        fn has_run(&self, command: &str) -> bool {
            self.calls.borrow().iter().any(|call| call == command)
        }
    }

    impl Machine for FakeEmulator {
        fn stdout_of(&self, program: &OsStr, args: &[&str]) -> Option<String> {
            self.output_of(program, args).ok()
        }

        fn output_of(&self, _program: &OsStr, args: &[&str]) -> anyhow::Result<String> {
            if args == android::LIST_ATTACHED {
                return Ok(format!("List of devices attached\n{EMULATOR} device\n"));
            }
            let ["-s", serial, command @ ..] = args else {
                anyhow::bail!("not for a device: {args:?}");
            };
            assert_eq!(*serial, EMULATOR);
            self.calls.borrow_mut().push(command.join(" "));
            let output = match command {
                ["shell", "getprop", "ro.boot.qemu"] => self.qemu,
                ["shell", "getprop", "sys.boot_completed"] => "1",
                ["shell", "pm", "list", "packages", _] => {
                    self.packages.context("adb: device offline")?
                }
                ["install", _] if let Some(reason) = self.install_failure => {
                    anyhow::bail!(reason)
                }
                ["exec-out", "uiautomator", ..] => self.screen,
                ["logcat", "-b", "crash", ..] => self.crash,
                ["logcat", "-d", "--pid", "42"] => self.log,
                ["shell", "pidof", _] => "42\n",
                _ => "",
            };
            Ok(output.to_owned())
        }
    }

    fn install_command() -> String {
        format!("install {}", path::absolute("app.apk").unwrap().display())
    }

    fn start_on(emulator: &FakeEmulator, name: &str) -> anyhow::Result<()> {
        let root = scratch(name);
        let messages = root.join(ENGLISH_MESSAGES);
        fs::create_dir_all(messages.parent().unwrap()).unwrap();
        fs::write(
            &messages,
            format!(r#"{{"{FIRST_SCREEN_TITLE}": "{TITLE}"}}"#),
        )
        .unwrap();
        let toolchain = android::Toolchain {
            sdk: PathBuf::from("/sdk"),
            ndk: android::NdkSearch::NoneInstalled,
        };
        let started = start(
            emulator,
            &toolchain,
            &root,
            Path::new("app.apk"),
            None,
            ONE_LOOK,
        );
        fs::remove_dir_all(&root).unwrap();
        started
    }

    #[test]
    fn passes_once_the_first_screen_is_drawn_and_removes_the_app() {
        let emulator = FakeEmulator::showing(r#"<node text="Welcome" />"#);

        let started = start_on(&emulator, "drawn");

        assert!(started.is_ok(), "{started:?}");
        assert!(emulator.has_run(&install_command()));
        assert!(emulator.has_run("uninstall app.omnileaf"));
    }

    fn assert_not_drawn(screen: &'static str, name: &str) {
        let emulator = FakeEmulator::showing(screen);

        let started = start_on(&emulator, name);

        let failure = started.unwrap_err().to_string();
        assert!(failure.contains("was not drawn"), "{failure}");
        assert!(emulator.has_run("uninstall app.omnileaf"));
    }

    #[test]
    fn fails_when_the_screen_never_shows_the_title_and_still_removes_the_app() {
        assert_not_drawn(r#"<node text="Something went wrong" />"#, "other-screen");
    }

    #[test]
    fn counts_an_empty_dump_as_not_drawn() {
        assert_not_drawn("", "empty-dump");
    }

    #[test]
    fn fails_on_a_crash_of_the_app_and_still_removes_it() {
        let emulator = FakeEmulator {
            crash: "E/AndroidRuntime( 42): Process: app.omnileaf, PID: 42",
            ..FakeEmulator::showing(TITLE)
        };

        let started = start_on(&emulator, "crash");

        assert!(started.unwrap_err().to_string().contains("crashed"));
        assert!(emulator.has_run("uninstall app.omnileaf"));
    }

    #[test]
    fn leaves_a_crash_of_another_app_alone() {
        let emulator = FakeEmulator {
            crash: "E/AndroidRuntime( 7): Process: com.example, PID: 7",
            ..FakeEmulator::showing(TITLE)
        };

        assert!(start_on(&emulator, "other-crash").is_ok());
    }

    #[test]
    fn fails_when_the_app_looks_up_a_class_the_shrinker_removed() {
        let emulator = FakeEmulator {
            log: "I started\nE java.lang.ClassNotFoundException: app.omnileaf.SomePlugin\n",
            ..FakeEmulator::showing(TITLE)
        };

        let failure = start_on(&emulator, "missing").unwrap_err().to_string();

        assert!(failure.contains("app.omnileaf.SomePlugin"));
        assert!(!failure.contains("I started"));
    }

    #[test]
    fn fails_when_the_app_logs_an_error_of_its_own() {
        let emulator = FakeEmulator {
            log: "I RustStdoutStderr: ERROR omnileaf_app::ipc_error\nE chromium: [ERROR:socket.cc(182)] incorrect payload size 0\n",
            ..FakeEmulator::showing(TITLE)
        };

        let failure = start_on(&emulator, "error").unwrap_err().to_string();

        assert!(failure.contains("omnileaf_app::ipc_error"));
        assert!(!failure.contains("socket.cc"));
    }

    #[test]
    fn fails_when_rust_code_panicked_though_the_first_screen_was_drawn() {
        let emulator = FakeEmulator {
            log: "12-25 10:00:00.000    42    60 I RustStdoutStderr: panic at crates/omnileaf-engine/src/scan.rs:7\n12-25 10:00:00.100    42    42 I chromium: don't panic\n",
            ..FakeEmulator::showing(TITLE)
        };

        let failure = start_on(&emulator, "panic").unwrap_err().to_string();

        assert!(failure.contains("panic at crates/omnileaf-engine/src/scan.rs:7"));
        assert!(!failure.contains("chromium"));
    }

    #[test]
    fn leaves_an_app_that_is_already_there_alone() {
        let emulator = FakeEmulator {
            packages: Some("package:app.omnileaf.e2e\npackage:app.omnileaf\n"),
            ..FakeEmulator::showing(TITLE)
        };

        assert!(start_on(&emulator, "installed").is_err());
        assert!(!emulator.has_run("uninstall app.omnileaf"));
    }

    #[test]
    fn installs_nothing_when_the_packages_cannot_be_listed() {
        let emulator = FakeEmulator {
            packages: None,
            ..FakeEmulator::showing(TITLE)
        };

        let failure = format!("{:#}", start_on(&emulator, "unlisted").unwrap_err());

        assert!(failure.contains("device offline"), "{failure}");
        assert!(!emulator.has_run(&install_command()));
    }

    #[test]
    fn says_why_adb_refused_the_apk() {
        let emulator = FakeEmulator {
            install_failure: Some("Failure [INSTALL_FAILED_INSUFFICIENT_STORAGE]"),
            ..FakeEmulator::showing(TITLE)
        };

        let failure = format!("{:#}", start_on(&emulator, "refused").unwrap_err());

        assert!(failure.contains("INSUFFICIENT_STORAGE"), "{failure}");
    }

    #[test]
    fn never_installs_on_a_phone() {
        let phone = FakeEmulator {
            qemu: "",
            ..FakeEmulator::showing(TITLE)
        };

        let refusal = start_on(&phone, "phone").unwrap_err().to_string();

        assert!(refusal.contains("--android-device"), "{refusal}");
        assert!(!refusal.contains("--allow-physical-device"), "{refusal}");
        assert!(!phone.has_run(&install_command()));
    }

    #[test]
    fn waits_for_a_title_the_app_still_has() {
        assert!(first_screen_title(&crate::workspace::root()).is_ok());
    }
}
