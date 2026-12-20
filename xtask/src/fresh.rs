use std::{
    env,
    ffi::OsStr,
    fmt, fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::Context;
use serde::Deserialize;

use crate::{
    android,
    dev::{Devices, Platform},
    devices::{self, Device, Kind, State},
    process::{Machine, Process},
    test_device::{self, NoTestDevice, PhysicalDevices, Pick},
};

pub(crate) const TAURI_CONFIG: &str = "app/src-tauri/tauri.conf.json";
const XCRUN: &str = "xcrun";
const DESKTOP_DEV_DATA: &str = "target/dev-data";

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum NoFreshDevice {
    Unavailable(NoTestDevice),
    NoneRunning,
    Ambiguous { running: Vec<String> },
}

impl fmt::Display for NoFreshDevice {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Unavailable(reason) => reason.fmt(f),
            Self::NoneRunning => f.write_str(
                "--fresh needs a running device, or one named with --android-device or --ios-device",
            ),
            Self::Ambiguous { running } => write!(
                f,
                "{} are running; name the one --fresh clears with --android-device or --ios-device",
                running.join(", ")
            ),
        }
    }
}

impl std::error::Error for NoFreshDevice {}

pub(crate) fn pick<'a>(
    devices: &'a [Device],
    chosen: Option<&str>,
) -> Result<Pick<'a>, NoFreshDevice> {
    if let Some(chosen) = chosen {
        let device = devices
            .iter()
            .find(|device| device.answers_to(chosen))
            .ok_or_else(|| {
                NoFreshDevice::Unavailable(NoTestDevice::NotListed {
                    chosen: chosen.to_owned(),
                })
            })?;
        return test_device::usable(device).map_err(NoFreshDevice::Unavailable);
    }
    let running: Vec<&Device> = devices
        .iter()
        .filter(|device| device.state == State::Ready)
        .collect();
    match running.as_slice() {
        [] => Err(NoFreshDevice::NoneRunning),
        [only] => Ok(Pick::Ready(only)),
        several => Err(NoFreshDevice::Ambiguous {
            running: several.iter().map(|device| device.name.clone()).collect(),
        }),
    }
}

pub(crate) fn app_identifier(tauri_config: &str) -> anyhow::Result<String> {
    let config: TauriConfig =
        serde_json::from_str(tauri_config).context("read the identifier in tauri.conf.json")?;
    Ok(config.identifier)
}

#[derive(Deserialize)]
struct TauriConfig {
    identifier: String,
}

pub(crate) fn clear_phones(
    root: &Path,
    platforms: &[Platform],
    settled: &Devices,
    typed: &Devices,
    physical: PhysicalDevices,
) -> anyhow::Result<()> {
    let config_path = root.join(TAURI_CONFIG);
    let config = fs::read_to_string(&config_path)
        .with_context(|| format!("read {}", config_path.display()))?;
    let identifier = app_identifier(&config)?;
    let machine = Process::in_workspace();
    if platforms.contains(&Platform::Android) {
        let toolchain = android::Toolchain::locate(|key| env::var_os(key), env::consts::OS)
            .context("find the Android SDK; cargo xtask doctor shows how to install it")?;
        let choice = AndroidChoice {
            settled: settled.android.as_deref(),
            typed: typed.android.as_deref(),
        };
        clear_android(&machine, &toolchain, &choice, &identifier, physical)?;
    }
    if platforms.contains(&Platform::Ios) {
        clear_ios(&machine, settled.ios.as_deref(), &identifier)?;
    }
    Ok(())
}

struct AndroidChoice<'a> {
    settled: Option<&'a str>,
    typed: Option<&'a str>,
}

fn clear_android(
    machine: &impl Machine,
    toolchain: &android::Toolchain,
    choice: &AndroidChoice<'_>,
    identifier: &str,
    physical: PhysicalDevices,
) -> anyhow::Result<()> {
    let devices = devices::android_devices(machine, toolchain);
    let picked = pick(&devices, choice.settled)?;
    let (Pick::Ready(device) | Pick::Boot(device)) = picked;
    test_device::permit_physical(device, choice.typed, physical)?;
    let serial = test_device::ready_serial(machine, toolchain, &picked)?;
    let adb = toolchain.adb();
    let is_installed =
        devices::adb_on(machine, &adb, &serial, &["shell", "pm", "path", identifier])
            .is_some_and(|path| !path.trim().is_empty());
    if is_installed {
        test_device::announce(&test_device::announcement(
            device,
            &serial,
            &test_device::DeviceAction::RemoveApp { identifier },
        ));
        devices::adb_on(machine, &adb, &serial, &["uninstall", identifier])
            .with_context(|| format!("remove {identifier} from {serial}"))?;
    }
    Ok(())
}

#[expect(clippy::print_stdout, reason = "progress output for the developer")]
fn clear_ios(machine: &impl Machine, chosen: Option<&str>, identifier: &str) -> anyhow::Result<()> {
    let devices = devices::ios_devices(machine)?;
    let (device, needs_boot) = match pick(&devices, chosen)? {
        Pick::Ready(device) => (device, false),
        Pick::Boot(device) => (device, true),
    };
    let udid = device
        .id
        .as_deref()
        .with_context(|| format!("find the udid of {}", device.name))?;
    if needs_boot {
        test_device::boot_simulator(machine, &device.name, udid)?;
    }
    println!("==> remove {identifier} from {}", device.name);
    let removed = match device.kind {
        Kind::IosSimulator => machine.stdout_of(
            OsStr::new(XCRUN),
            &["simctl", "uninstall", udid, identifier],
        ),
        Kind::IosDevice => machine.stdout_of(
            OsStr::new(XCRUN),
            &[
                "devicectl",
                "device",
                "uninstall",
                "app",
                "--device",
                udid,
                identifier,
            ],
        ),
        Kind::AndroidDevice | Kind::AndroidEmulator => {
            anyhow::bail!("{} is not an iOS device", device.name)
        }
    };
    removed.with_context(|| format!("remove {identifier} from {}", device.name))?;
    Ok(())
}

#[expect(clippy::print_stdout, reason = "progress output for the developer")]
pub(crate) fn start_desktop_data(root: &Path) -> anyhow::Result<PathBuf> {
    let run = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .context("read the clock to name this run's data folder")?
        .as_secs();
    let folder = desktop_data_folder(root, run);
    fs::create_dir_all(&folder).with_context(|| format!("create {}", folder.display()))?;
    println!(
        "the desktop app keeps this run's data in {}",
        folder.display()
    );
    Ok(folder)
}

pub(crate) fn desktop_data_folder(root: &Path, run: u64) -> PathBuf {
    root.join(DESKTOP_DEV_DATA).join(run.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{device_choice, devices::Kind};

    #[test]
    fn keeps_a_fresh_desktop_run_s_data_in_its_own_folder_under_target() {
        let folder = desktop_data_folder(Path::new("/work/omnileaf"), 1_791_262_418);

        assert_eq!(
            folder,
            Path::new("/work/omnileaf/target/dev-data/1791262418")
        );
    }

    fn device(kind: Kind, state: State, name: &str) -> Device {
        Device {
            kind,
            state,
            name: name.to_owned(),
            id: None,
        }
    }

    #[test]
    fn takes_the_only_running_device() {
        let devices = vec![
            device(Kind::AndroidEmulator, State::Off, "Pixel_10_Pro_XL"),
            device(Kind::AndroidDevice, State::Ready, "Test Pixel"),
        ];

        assert_eq!(pick(&devices, None), Ok(Pick::Ready(&devices[1])));
    }

    #[test]
    fn boots_a_named_emulator_or_simulator_that_is_off() {
        let devices = vec![
            device(Kind::AndroidEmulator, State::Off, "Pixel_10_Pro_XL"),
            device(Kind::IosSimulator, State::Off, "iPhone 18 Pro"),
        ];

        let picked =
            [Some("Pixel_10_Pro_XL"), Some("iPhone 18 Pro")].map(|chosen| pick(&devices, chosen));

        assert_eq!(
            picked,
            [Ok(Pick::Boot(&devices[0])), Ok(Pick::Boot(&devices[1]))]
        );
    }

    #[test]
    fn takes_a_named_phone_that_is_ready() {
        let devices = vec![
            device(Kind::IosDevice, State::Ready, "Test iPhone"),
            device(Kind::IosSimulator, State::Ready, "iPhone 18 Pro"),
        ];

        assert_eq!(
            pick(&devices, Some("Test iPhone")),
            Ok(Pick::Ready(&devices[0]))
        );
    }

    #[test]
    fn refuses_a_named_device_it_cannot_reach() {
        let devices = vec![device(Kind::IosDevice, State::Off, "Test iPhone")];

        let picked = [Some("Test iPhone"), Some("Nexus")].map(|chosen| pick(&devices, chosen));

        assert_eq!(
            picked,
            [
                Err(NoFreshDevice::Unavailable(NoTestDevice::Unusable {
                    name: "Test iPhone".to_owned(),
                    state: State::Off
                })),
                Err(NoFreshDevice::Unavailable(NoTestDevice::NotListed {
                    chosen: "Nexus".to_owned()
                })),
            ]
        );
    }

    #[test]
    fn asks_which_one_when_several_are_running() {
        let devices = vec![
            device(Kind::AndroidEmulator, State::Ready, "Pixel_10_Pro"),
            device(Kind::AndroidDevice, State::Ready, "Test Pixel"),
        ];

        assert_eq!(
            pick(&devices, None),
            Err(NoFreshDevice::Ambiguous {
                running: vec!["Pixel_10_Pro".to_owned(), "Test Pixel".to_owned()]
            })
        );
    }

    #[test]
    fn finds_nothing_when_nothing_is_running() {
        let devices = vec![device(Kind::AndroidEmulator, State::Off, "Pixel_10_Pro_XL")];

        assert_eq!(pick(&devices, None), Err(NoFreshDevice::NoneRunning));
    }

    #[test]
    fn reads_the_identifier_from_the_tauri_config() {
        let config = r#"{ "productName": "Omnileaf", "identifier": "app.omnileaf", "build": {} }"#;

        assert_eq!(app_identifier(config).unwrap(), "app.omnileaf");
    }

    #[test]
    fn rejects_a_tauri_config_without_an_identifier() {
        assert!(app_identifier(r#"{ "productName": "Omnileaf" }"#).is_err());
    }

    struct RecordingMachine {
        calls: std::cell::RefCell<Vec<String>>,
    }

    impl RecordingMachine {
        fn new() -> Self {
            Self {
                calls: std::cell::RefCell::default(),
            }
        }

        fn uninstalls(&self) -> usize {
            self.calls
                .borrow()
                .iter()
                .filter(|call| call.contains("uninstall"))
                .count()
        }
    }

    impl Machine for RecordingMachine {
        fn stdout_of(&self, program: &OsStr, args: &[&str]) -> Option<String> {
            let name = Path::new(program).file_name()?.to_string_lossy();
            self.calls
                .borrow_mut()
                .push(format!("{name} {}", args.join(" ")));
            match (name.as_ref(), args) {
                ("adb", ["devices", "-l"]) => Some(
                    "List of devices attached\nR5CX20TESTA device model:Pixel_Test\n".to_owned(),
                ),
                ("adb", ["-s", _, "shell", "getprop", "sys.boot_completed"]) => {
                    Some("1\n".to_owned())
                }
                ("adb", ["-s", _, "shell", "pm", ..]) => {
                    Some("package:/data/app/base.apk".to_owned())
                }
                ("adb", ["-s", _, "uninstall", _]) => Some("Success".to_owned()),
                _ => None,
            }
        }
    }

    fn toolchain() -> android::Toolchain {
        android::Toolchain {
            sdk: PathBuf::from("/sdk"),
            ndk: android::NdkSearch::NoneInstalled,
        }
    }

    fn clear(
        machine: &RecordingMachine,
        settled: Option<&str>,
        typed: Option<&str>,
        physical: PhysicalDevices,
    ) -> anyhow::Result<()> {
        let choice = AndroidChoice { settled, typed };
        clear_android(machine, &toolchain(), &choice, "app.example", physical)
    }

    #[test]
    fn leaves_a_phone_alone_unless_it_is_named_by_serial_with_the_flag() {
        let machine = RecordingMachine::new();

        let refused = [
            (None, PhysicalDevices::Allowed),
            (Some("R5CX20TESTA"), PhysicalDevices::Refused),
            (Some("Pixel Test"), PhysicalDevices::Allowed),
        ]
        .map(|(typed, physical)| clear(&machine, Some("R5CX20TESTA"), typed, physical).is_err());

        assert_eq!((refused, machine.uninstalls()), ([true; 3], 0));
    }

    #[test]
    fn removes_the_app_from_a_phone_typed_by_serial_after_settle_names_it() {
        let machine = RecordingMachine::new();
        let listed = devices::android_devices(&machine, &toolchain());
        let settled = device_choice::settle("Android", &listed, Some("R5CX20TESTA")).unwrap();

        let cleared = clear(
            &machine,
            Some(&settled),
            Some("R5CX20TESTA"),
            PhysicalDevices::Allowed,
        );

        assert_eq!(
            (settled.as_str(), cleared.is_ok(), machine.uninstalls()),
            ("Pixel Test", true, 1)
        );
    }
}
