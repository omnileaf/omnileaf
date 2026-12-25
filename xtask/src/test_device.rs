use std::{
    ffi::OsStr,
    fmt, fs, io,
    path::Path,
    process::Stdio,
    thread,
    time::{Duration, Instant},
};

use anyhow::Context;

use crate::{
    android,
    devices::{self, Device, Kind, State},
    process::{Machine, command_for},
};

pub(crate) const ANDROID_SERIAL: &str = "ANDROID_SERIAL";
pub(crate) const SIMULATOR_UDID: &str = "OMNILEAF_SIMULATOR_UDID";
pub(crate) const ALLOWED_PHYSICAL_SERIAL: &str = "OMNILEAF_ALLOW_PHYSICAL_DEVICE";
pub(crate) const ALLOW_PHYSICAL_FLAG: &str = "--allow-physical-device";
pub(crate) const ANDROID_TEST_FRESH: &str = "OMNILEAF_ANDROID_TEST_FRESH";
pub(crate) const ANDROID_TEST_BUILD: &str = "OMNILEAF_ANDROID_TEST_BUILD";
pub(crate) const ANDROID_TEST_APK: &str =
    "app/src-tauri/gen/android/build/test-apk/omnileaf-e2e.apk";

const EMULATOR_ONLY: &str =
    "this check runs only on an emulator; start one, or name one with --android-device";
const BOOT_TIMEOUT: Duration = Duration::from_secs(300);
const BOOT_POLL: Duration = Duration::from_secs(2);
const BOOT_COMPLETED: &[&str] = &["shell", "getprop", "sys.boot_completed"];
const CPU_ABI: &[&str] = &["shell", "getprop", "ro.product.cpu.abi"];
const IPHONE: &str = "iPhone";
const XCRUN: &str = "xcrun";

pub(crate) struct AndroidTestDevice {
    pub(crate) serial: String,
    pub(crate) target: android::Target,
    pub(crate) kind: Kind,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Pick<'a> {
    Ready(&'a Device),
    Boot(&'a Device),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PhysicalDevices {
    Refused,
    Allowed,
}

impl From<bool> for PhysicalDevices {
    fn from(allowed: bool) -> Self {
        if allowed {
            Self::Allowed
        } else {
            Self::Refused
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum NoTestDevice {
    NotListed { chosen: String },
    Unusable { name: String, state: State },
    OnlyPhysical { devices: Vec<String> },
    PhysicalNotNamedBySerial { name: String, serial: String },
    PhysicalNotAllowed { name: String, serial: String },
    NotASimulator { name: String },
    NoAndroidDevice,
    NoSimulator,
}

impl fmt::Display for NoTestDevice {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotListed { chosen } => write!(
                f,
                "nothing answers to {chosen}; cargo xtask devices lists what does"
            ),
            Self::Unusable { name, state } => write!(
                f,
                "{name} is {state}; unlock it and accept the debugging prompt, then try again"
            ),
            Self::OnlyPhysical { devices } => write!(
                f,
                "only a physical device is attached ({}); the Android tests run on an emulator, so start one in Android Studio. To run on the phone anyway, name its serial and add {ALLOW_PHYSICAL_FLAG}",
                devices.join(", ")
            ),
            Self::PhysicalNotNamedBySerial { name, serial } => write!(
                f,
                "{name} is a physical device; name it by its serial, {serial}, and add {ALLOW_PHYSICAL_FLAG}"
            ),
            Self::PhysicalNotAllowed { name, serial } => write!(
                f,
                "{name} ({serial}) is a physical device; add {ALLOW_PHYSICAL_FLAG} to act on it"
            ),
            Self::NotASimulator { name } => write!(
                f,
                "{name} is an iPhone, and the iOS app tests run on a Simulator"
            ),
            Self::NoAndroidDevice => f.write_str(
                "no Android emulator found; start or create one in Android Studio",
            ),
            Self::NoSimulator => f.write_str(
                "no iOS Simulator found; install a Simulator runtime in Xcode's Components settings",
            ),
        }
    }
}

impl std::error::Error for NoTestDevice {}

pub(crate) fn pick_android<'a>(
    devices: &'a [Device],
    chosen: Option<&str>,
    physical: PhysicalDevices,
) -> Result<Pick<'a>, NoTestDevice> {
    let android = || devices.iter().filter(|device| is_android(device.kind));
    if let Some(chosen) = chosen {
        let device = android()
            .find(|device| device.answers_to(chosen))
            .ok_or_else(|| NoTestDevice::NotListed {
                chosen: chosen.to_owned(),
            })?;
        permit_physical(device, Some(chosen), physical)?;
        return usable(device);
    }
    let emulator = |state: State| {
        android().find(|device| device.kind == Kind::AndroidEmulator && device.state == state)
    };
    emulator(State::Ready)
        .map(Pick::Ready)
        .or_else(|| emulator(State::Off).map(Pick::Boot))
        .ok_or_else(|| {
            let phones: Vec<String> = android()
                .filter(|device| device.kind == Kind::AndroidDevice)
                .map(describe)
                .collect();
            if phones.is_empty() {
                NoTestDevice::NoAndroidDevice
            } else {
                NoTestDevice::OnlyPhysical { devices: phones }
            }
        })
}

fn describe(device: &Device) -> String {
    format!("{} ({})", device.name, serial_of(device))
}

fn serial_of(device: &Device) -> String {
    device.id.clone().unwrap_or_else(|| device.name.clone())
}

pub(crate) enum DeviceAction<'a> {
    RunAppTests { fresh: bool },
    RemoveApp { identifier: &'a str },
}

pub(crate) fn announcement(device: &Device, serial: &str, action: &DeviceAction) -> String {
    let is_physical = device.kind == Kind::AndroidDevice;
    let label = if is_physical {
        "physical device"
    } else {
        "emulator"
    };
    let what = match (action, is_physical) {
        (DeviceAction::RunAppTests { .. }, false) => {
            "install the test app and run the app tests, whose Appium sessions clear its data"
                .to_owned()
        }
        (DeviceAction::RunAppTests { fresh }, true) => {
            let data = if *fresh {
                "clear the test app's data"
            } else {
                "keep the test app's data"
            };
            format!(
                "install the test app with adb install -r, {data}, skip the emulator-only specs, and run the rest, which change and restore display size, text size, bold text and the test app's language"
            )
        }
        (DeviceAction::RemoveApp { identifier }, _) => {
            format!("uninstall {identifier}, which deletes its data")
        }
    };
    format!("==> {} ({serial}, {label}): {what}", device.name)
}

pub(crate) fn permit_physical(
    device: &Device,
    chosen: Option<&str>,
    physical: PhysicalDevices,
) -> Result<(), NoTestDevice> {
    match device.kind {
        Kind::AndroidDevice => {}
        Kind::AndroidEmulator | Kind::IosDevice | Kind::IosSimulator => return Ok(()),
    }
    let (name, serial) = (device.name.clone(), serial_of(device));
    let is_named_by_serial = chosen.is_some() && chosen == device.id.as_deref();
    if !is_named_by_serial {
        return Err(NoTestDevice::PhysicalNotNamedBySerial { name, serial });
    }
    match physical {
        PhysicalDevices::Allowed => Ok(()),
        PhysicalDevices::Refused => Err(NoTestDevice::PhysicalNotAllowed { name, serial }),
    }
}

pub(crate) fn pick_simulator<'a>(
    devices: &'a [Device],
    chosen: Option<&str>,
) -> Result<Pick<'a>, NoTestDevice> {
    if let Some(chosen) = chosen {
        let device = devices
            .iter()
            .find(|device| is_ios(device.kind) && device.answers_to(chosen))
            .ok_or_else(|| NoTestDevice::NotListed {
                chosen: chosen.to_owned(),
            })?;
        if device.kind != Kind::IosSimulator {
            return Err(NoTestDevice::NotASimulator {
                name: device.name.clone(),
            });
        }
        return usable(device);
    }
    let simulators = || {
        devices
            .iter()
            .filter(|device| device.kind == Kind::IosSimulator)
    };
    simulators()
        .find(|simulator| simulator.state == State::Ready)
        .map(Pick::Ready)
        .or_else(|| {
            simulators()
                .find(|simulator| simulator.name.starts_with(IPHONE))
                .map(Pick::Boot)
        })
        .ok_or(NoTestDevice::NoSimulator)
}

fn is_ios(kind: Kind) -> bool {
    !is_android(kind)
}

fn is_android(kind: Kind) -> bool {
    match kind {
        Kind::AndroidDevice | Kind::AndroidEmulator => true,
        Kind::IosDevice | Kind::IosSimulator => false,
    }
}

pub(crate) fn usable(device: &Device) -> Result<Pick<'_>, NoTestDevice> {
    match device.state {
        State::Ready => Ok(Pick::Ready(device)),
        State::Off if device.kind.is_virtual() => Ok(Pick::Boot(device)),
        State::Off | State::Unauthorized | State::Offline => Err(NoTestDevice::Unusable {
            name: device.name.clone(),
            state: device.state,
        }),
    }
}

pub(crate) fn ready_serial(
    machine: &impl Machine,
    toolchain: &android::Toolchain,
    picked: &Pick<'_>,
) -> anyhow::Result<String> {
    let serial = match picked {
        Pick::Ready(device) => device
            .id
            .clone()
            .with_context(|| format!("find the serial of {}", device.name))?,
        Pick::Boot(device) => boot_emulator(machine, toolchain, &device.name)?,
    };
    wait_until_booted(machine, toolchain, &serial)?;
    Ok(serial)
}

pub(crate) fn ready_android(
    machine: &impl Machine,
    toolchain: &android::Toolchain,
    chosen: Option<&str>,
    physical: PhysicalDevices,
    fresh: bool,
) -> anyhow::Result<AndroidTestDevice> {
    let devices = devices::android_devices(machine, toolchain);
    let picked = pick_android(&devices, chosen, physical)?;
    let serial = ready_serial(machine, toolchain, &picked)?;
    let (Pick::Ready(device) | Pick::Boot(device)) = picked;
    announce(&announcement(
        device,
        &serial,
        &DeviceAction::RunAppTests { fresh },
    ));
    let abi = devices::adb_on(machine, &toolchain.adb(), &serial, CPU_ABI)
        .with_context(|| format!("read the ABI of {serial}"))?;
    let target = android::Target::for_abi(&abi)
        .with_context(|| format!("find a Tauri target for {serial}'s {} ABI", abi.trim()))?;
    Ok(AndroidTestDevice {
        serial,
        target,
        kind: device.kind,
    })
}

/// Never settles on a phone, since the release check installs and removes the shipping app.
pub(crate) fn ready_emulator(
    machine: &impl Machine,
    toolchain: &android::Toolchain,
    chosen: Option<&str>,
) -> anyhow::Result<String> {
    let devices = devices::android_devices(machine, toolchain);
    ready_serial(machine, toolchain, &pick_emulator(&devices, chosen)?)
}

fn pick_emulator<'a>(devices: &'a [Device], chosen: Option<&str>) -> anyhow::Result<Pick<'a>> {
    pick_android(devices, chosen, PhysicalDevices::Refused).map_err(|refusal| match refusal {
        NoTestDevice::OnlyPhysical { .. }
        | NoTestDevice::PhysicalNotNamedBySerial { .. }
        | NoTestDevice::PhysicalNotAllowed { .. } => anyhow::anyhow!(EMULATOR_ONLY),
        NoTestDevice::NotListed { .. }
        | NoTestDevice::Unusable { .. }
        | NoTestDevice::NotASimulator { .. }
        | NoTestDevice::NoAndroidDevice
        | NoTestDevice::NoSimulator => refusal.into(),
    })
}

pub(crate) fn session_env(kind: Kind, serial: &str, fresh: bool) -> Vec<(&'static str, String)> {
    let allowance =
        (kind == Kind::AndroidDevice).then(|| (ALLOWED_PHYSICAL_SERIAL, serial.to_owned()));
    allowance
        .into_iter()
        .chain([
            (ANDROID_SERIAL, serial.to_owned()),
            (ANDROID_TEST_FRESH, if fresh { "1" } else { "0" }.to_owned()),
        ])
        .collect()
}

#[expect(clippy::print_stdout, reason = "progress output for the developer")]
pub(crate) fn announce(line: &str) {
    println!("{line}");
}

pub(crate) fn ready_simulator(
    machine: &impl Machine,
    chosen: Option<&str>,
) -> anyhow::Result<String> {
    let devices = devices::ios_devices(machine)?;
    let (simulator, needs_boot) = match pick_simulator(&devices, chosen)? {
        Pick::Ready(simulator) => (simulator, false),
        Pick::Boot(simulator) => (simulator, true),
    };
    let udid = simulator
        .id
        .clone()
        .with_context(|| format!("find the udid of {}", simulator.name))?;
    if needs_boot {
        boot_simulator(machine, &simulator.name, &udid)?;
    }
    Ok(udid)
}

#[expect(clippy::print_stdout, reason = "progress output for the developer")]
pub(crate) fn boot_simulator(machine: &impl Machine, name: &str, udid: &str) -> anyhow::Result<()> {
    println!("==> boot the {name} Simulator");
    machine
        .stdout_of(OsStr::new(XCRUN), &["simctl", "boot", udid])
        .with_context(|| format!("boot the {name} Simulator"))?;
    machine
        .stdout_of(OsStr::new(XCRUN), &["simctl", "bootstatus", udid, "-b"])
        .with_context(|| format!("wait for the {name} Simulator to finish booting"))?;
    Ok(())
}

pub(crate) fn build_android_app(root: &Path, target: android::Target) -> anyhow::Result<()> {
    export_fresh_apk(&root.join(ANDROID_TEST_APK), || {
        run_android_test_build(root, target)
    })
}

/// Removes the exported APK, runs the build, and fails unless the build exported a new one, so a stale file is never tested.
pub(crate) fn export_fresh_apk(
    apk: &Path,
    build: impl FnOnce() -> anyhow::Result<()>,
) -> anyhow::Result<()> {
    match fs::remove_file(apk) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => {
            return Err(error)
                .with_context(|| format!("remove the old Android test APK at {}", apk.display()));
        }
    }
    build()?;
    anyhow::ensure!(
        apk.is_file(),
        "the Android build did not export the test APK to {}; check that build.gradle.kts still reads {ANDROID_TEST_BUILD} and exports to that path",
        apk.display()
    );
    Ok(())
}

#[expect(clippy::print_stdout, reason = "progress output for the developer")]
fn run_android_test_build(root: &Path, target: android::Target) -> anyhow::Result<()> {
    println!("==> android build ({})", target.tauri_name());
    let status = command_for("pnpm")
        .args([
            "--dir", "app", "tauri", "android", "build", "--debug", "--apk", "--target",
        ])
        .arg(target.tauri_name())
        .env(ANDROID_TEST_BUILD, "1")
        .current_dir(root)
        .status()
        .context("start the Android build")?;
    anyhow::ensure!(status.success(), "the Android build failed");
    Ok(())
}

#[expect(clippy::print_stdout, reason = "progress output for the developer")]
pub(crate) fn boot_emulator(
    machine: &impl Machine,
    toolchain: &android::Toolchain,
    name: &str,
) -> anyhow::Result<String> {
    println!("==> boot the {name} emulator");
    let emulator = command_for(toolchain.emulator())
        .args(["-avd", name])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .with_context(|| format!("start the {name} emulator"))?;
    drop(emulator);
    poll_until(|| {
        devices::android_devices(machine, toolchain)
            .into_iter()
            .find(|device| {
                device.kind == Kind::AndroidEmulator
                    && device.state == State::Ready
                    && device.answers_to(name)
            })
            .and_then(|device| device.id)
    })
    .with_context(|| format!("wait for the {name} emulator to connect"))
}

pub(crate) fn wait_until_booted(
    machine: &impl Machine,
    toolchain: &android::Toolchain,
    serial: &str,
) -> anyhow::Result<()> {
    poll_until(|| {
        devices::adb_on(machine, &toolchain.adb(), serial, BOOT_COMPLETED)
            .filter(|completed| completed.trim() == "1")
    })
    .map(drop)
    .with_context(|| format!("wait for {serial} to finish booting"))
}

fn poll_until<T>(mut found: impl FnMut() -> Option<T>) -> anyhow::Result<T> {
    let deadline = Instant::now() + BOOT_TIMEOUT;
    loop {
        if let Some(value) = found() {
            return Ok(value);
        }
        anyhow::ensure!(Instant::now() < deadline, "gave up after {BOOT_TIMEOUT:?}");
        thread::sleep(BOOT_POLL);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn device(kind: Kind, state: State, name: &str) -> Device {
        Device {
            kind,
            state,
            name: name.to_owned(),
            id: None,
        }
    }

    fn attached(kind: Kind, state: State, name: &str, serial: &str) -> Device {
        Device {
            kind,
            state,
            name: name.to_owned(),
            id: Some(serial.to_owned()),
        }
    }

    fn phone() -> Device {
        attached(
            Kind::AndroidDevice,
            State::Ready,
            "Test Pixel",
            "R5CX20TESTA",
        )
    }

    fn running_emulator() -> Device {
        attached(
            Kind::AndroidEmulator,
            State::Ready,
            "Pixel_10_Pro",
            "emulator-5554",
        )
    }

    fn switched_off_emulator() -> Device {
        device(Kind::AndroidEmulator, State::Off, "Pixel_10_Pro_XL")
    }

    const SERIAL: &str = "R5CX20TESTA";

    #[test]
    fn finds_nothing_when_no_device_is_attached() {
        let devices = vec![device(Kind::IosSimulator, State::Ready, "iPhone 18 Pro")];

        let picked = [
            pick_android(&[], None, PhysicalDevices::Refused),
            pick_android(&devices, None, PhysicalDevices::Allowed),
        ];

        let none = Err(NoTestDevice::NoAndroidDevice);
        assert_eq!(picked, [none.clone(), none]);
    }

    #[test]
    fn uses_the_only_emulator_attached() {
        let devices = vec![running_emulator()];

        let picked = pick_android(&devices, None, PhysicalDevices::Refused);

        assert_eq!(picked, Ok(Pick::Ready(&devices[0])));
    }

    #[test]
    fn refuses_a_phone_that_is_the_only_device_attached_even_with_the_flag() {
        let devices = vec![phone()];

        let picked = [PhysicalDevices::Refused, PhysicalDevices::Allowed]
            .map(|physical| pick_android(&devices, None, physical));

        let refusal = Err(NoTestDevice::OnlyPhysical {
            devices: vec!["Test Pixel (R5CX20TESTA)".to_owned()],
        });
        assert_eq!(picked, [refusal.clone(), refusal]);
    }

    #[test]
    fn refuses_a_phone_for_an_emulator_check_however_it_is_named() {
        let devices = vec![phone()];

        for chosen in [None, Some("R5CX20TESTA"), Some("Test Pixel")] {
            let refusal = pick_emulator(&devices, chosen).unwrap_err().to_string();
            assert_eq!(refusal, EMULATOR_ONLY, "{chosen:?}");
        }
    }

    #[test]
    fn prefers_a_running_emulator_over_a_phone() {
        let devices = vec![phone(), running_emulator(), switched_off_emulator()];

        let picked = pick_android(&devices, None, PhysicalDevices::Refused);

        assert_eq!(picked, Ok(Pick::Ready(&devices[1])));
    }

    #[test]
    fn boots_an_emulator_rather_than_use_the_phone_beside_it() {
        let devices = vec![
            attached(
                Kind::AndroidDevice,
                State::Unauthorized,
                "R5CT10ABCDE",
                "R5CT10ABCDE",
            ),
            phone(),
            switched_off_emulator(),
        ];

        let picked = pick_android(&devices, None, PhysicalDevices::Refused);

        assert_eq!(picked, Ok(Pick::Boot(&devices[2])));
    }

    #[test]
    fn refuses_a_phone_named_without_the_flag() {
        let devices = vec![phone(), running_emulator()];

        let picked = [Some(SERIAL), Some("test pixel")]
            .map(|chosen| pick_android(&devices, chosen, PhysicalDevices::Refused));

        assert_eq!(
            picked,
            [
                Err(NoTestDevice::PhysicalNotAllowed {
                    name: "Test Pixel".to_owned(),
                    serial: SERIAL.to_owned()
                }),
                Err(NoTestDevice::PhysicalNotNamedBySerial {
                    name: "Test Pixel".to_owned(),
                    serial: SERIAL.to_owned()
                }),
            ]
        );
    }

    #[test]
    fn uses_a_phone_named_by_serial_with_the_flag() {
        let devices = vec![phone(), running_emulator()];

        let picked = pick_android(&devices, Some(SERIAL), PhysicalDevices::Allowed);

        assert_eq!(picked, Ok(Pick::Ready(&devices[0])));
    }

    #[test]
    fn refuses_a_phone_named_by_anything_but_its_serial_even_with_the_flag() {
        let devices = vec![phone()];

        let picked = ["Test Pixel", "test-pixel"]
            .map(|chosen| pick_android(&devices, Some(chosen), PhysicalDevices::Allowed));

        let refusal = Err(NoTestDevice::PhysicalNotNamedBySerial {
            name: "Test Pixel".to_owned(),
            serial: SERIAL.to_owned(),
        });
        assert_eq!(picked, [refusal.clone(), refusal]);
    }

    #[test]
    fn uses_an_emulator_named_with_or_without_the_flag() {
        let devices = vec![phone(), running_emulator(), switched_off_emulator()];

        let picked = [
            ("Pixel_10_Pro", PhysicalDevices::Refused),
            ("emulator-5554", PhysicalDevices::Refused),
            ("Pixel_10_Pro_XL", PhysicalDevices::Allowed),
        ]
        .map(|(chosen, physical)| pick_android(&devices, Some(chosen), physical));

        assert_eq!(
            picked,
            [
                Ok(Pick::Ready(&devices[1])),
                Ok(Pick::Ready(&devices[1])),
                Ok(Pick::Boot(&devices[2]))
            ]
        );
    }

    #[test]
    fn refuses_a_named_device_it_cannot_use() {
        let devices = vec![
            attached(
                Kind::AndroidEmulator,
                State::Offline,
                "Pixel_10_Pro",
                "emulator-5554",
            ),
            device(Kind::IosSimulator, State::Ready, "iPhone 18 Pro"),
        ];

        let picked = ["emulator-5554", "iPhone 18 Pro", "Nexus"]
            .map(|chosen| pick_android(&devices, Some(chosen), PhysicalDevices::Allowed));

        assert_eq!(
            picked,
            [
                Err(NoTestDevice::Unusable {
                    name: "Pixel_10_Pro".to_owned(),
                    state: State::Offline
                }),
                Err(NoTestDevice::NotListed {
                    chosen: "iPhone 18 Pro".to_owned()
                }),
                Err(NoTestDevice::NotListed {
                    chosen: "Nexus".to_owned()
                }),
            ]
        );
    }

    #[test]
    fn lets_an_emulator_or_an_iphone_through_the_physical_guard() {
        let emulator = running_emulator();
        let iphone = device(Kind::IosDevice, State::Ready, "Test iPhone");

        let guarded = [&emulator, &iphone]
            .map(|device| permit_physical(device, None, PhysicalDevices::Refused));

        assert_eq!(guarded, [Ok(()), Ok(())]);
    }

    #[test]
    fn lets_a_phone_through_the_physical_guard_only_named_by_serial_with_the_flag() {
        let phone = phone();

        let guarded = [
            permit_physical(&phone, None, PhysicalDevices::Allowed),
            permit_physical(&phone, Some(SERIAL), PhysicalDevices::Refused),
            permit_physical(&phone, Some(SERIAL), PhysicalDevices::Allowed),
        ];

        assert_eq!(
            guarded,
            [
                Err(NoTestDevice::PhysicalNotNamedBySerial {
                    name: "Test Pixel".to_owned(),
                    serial: SERIAL.to_owned()
                }),
                Err(NoTestDevice::PhysicalNotAllowed {
                    name: "Test Pixel".to_owned(),
                    serial: SERIAL.to_owned()
                }),
                Ok(()),
            ]
        );
    }

    fn ios_listing() -> Vec<Device> {
        vec![
            device(Kind::IosDevice, State::Ready, "Test iPhone"),
            device(Kind::IosSimulator, State::Off, "iPad Air 11-inch (M4)"),
            device(Kind::IosSimulator, State::Off, "iPhone 18 Pro"),
            device(Kind::IosSimulator, State::Ready, "iPhone 18 Pro Max"),
            device(Kind::AndroidEmulator, State::Ready, "Pixel_10_Pro"),
        ]
    }

    #[test]
    fn prefers_a_booted_simulator() {
        let devices = ios_listing();

        assert_eq!(pick_simulator(&devices, None), Ok(Pick::Ready(&devices[3])));
    }

    #[test]
    fn boots_an_iphone_simulator_when_none_is_booted() {
        let devices = vec![
            device(Kind::IosSimulator, State::Off, "iPad Air 11-inch (M4)"),
            device(Kind::IosSimulator, State::Off, "iPhone 18 Pro"),
        ];

        assert_eq!(pick_simulator(&devices, None), Ok(Pick::Boot(&devices[1])));
    }

    #[test]
    fn uses_the_simulator_named() {
        let devices = ios_listing();

        let picked = [Some("ipad air 11-inch (m4)"), Some("iPhone 18 Pro Max")]
            .map(|chosen| pick_simulator(&devices, chosen));

        assert_eq!(
            picked,
            [Ok(Pick::Boot(&devices[1])), Ok(Pick::Ready(&devices[3]))]
        );
    }

    #[test]
    fn refuses_a_named_iphone_or_android_device() {
        let devices = ios_listing();

        let picked = [Some("Test iPhone"), Some("Pixel_10_Pro")]
            .map(|chosen| pick_simulator(&devices, chosen));

        assert_eq!(
            picked,
            [
                Err(NoTestDevice::NotASimulator {
                    name: "Test iPhone".to_owned()
                }),
                Err(NoTestDevice::NotListed {
                    chosen: "Pixel_10_Pro".to_owned()
                }),
            ]
        );
    }

    #[test]
    fn finds_nothing_without_a_simulator() {
        let devices = vec![device(Kind::IosDevice, State::Ready, "Test iPhone")];

        assert_eq!(
            pick_simulator(&devices, None),
            Err(NoTestDevice::NoSimulator)
        );
    }

    #[test]
    fn says_which_device_a_step_acts_on_and_what_it_does_to_it() {
        let emulator = running_emulator();
        let phone = phone();

        let lines = [
            announcement(
                &emulator,
                "emulator-5554",
                &DeviceAction::RunAppTests { fresh: false },
            ),
            announcement(&phone, SERIAL, &DeviceAction::RunAppTests { fresh: false }),
            announcement(
                &phone,
                SERIAL,
                &DeviceAction::RemoveApp {
                    identifier: "app.example",
                },
            ),
        ];

        assert_eq!(
            lines,
            [
                "==> Pixel_10_Pro (emulator-5554, emulator): install the test app and run the app tests, whose Appium sessions clear its data",
                "==> Test Pixel (R5CX20TESTA, physical device): install the test app with adb install -r, keep the test app's data, skip the emulator-only specs, and run the rest, which change and restore display size, text size, bold text and the test app's language",
                "==> Test Pixel (R5CX20TESTA, physical device): uninstall app.example, which deletes its data",
            ]
        );
    }

    #[test]
    fn forwards_serial_and_fresh_mode_and_limits_the_allowance_to_a_phone() {
        let emulator = session_env(Kind::AndroidEmulator, "emulator-5554", false);
        let phone = session_env(Kind::AndroidDevice, SERIAL, false);
        let fresh_phone = session_env(Kind::AndroidDevice, SERIAL, true);

        assert_eq!(
            (emulator, phone, fresh_phone),
            (
                vec![
                    (ANDROID_SERIAL, "emulator-5554".to_owned()),
                    (ANDROID_TEST_FRESH, "0".to_owned()),
                ],
                vec![
                    (ALLOWED_PHYSICAL_SERIAL, SERIAL.to_owned()),
                    (ANDROID_SERIAL, SERIAL.to_owned()),
                    (ANDROID_TEST_FRESH, "0".to_owned()),
                ],
                vec![
                    (ALLOWED_PHYSICAL_SERIAL, SERIAL.to_owned()),
                    (ANDROID_SERIAL, SERIAL.to_owned()),
                    (ANDROID_TEST_FRESH, "1".to_owned()),
                ]
            )
        );
    }

    fn scratch_folder(name: &str) -> std::path::PathBuf {
        let folder = std::env::temp_dir().join(format!(
            "omnileaf-xtask-test-apk-{name}-{}",
            std::process::id()
        ));
        fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn removes_a_stale_exported_apk_before_the_build_and_fails_when_the_build_exports_none() {
        let folder = scratch_folder("stale");
        let apk = folder.join("omnileaf-e2e.apk");
        fs::write(&apk, "old build").unwrap();
        let stale_when_building = std::cell::Cell::new(true);

        let result = export_fresh_apk(&apk, || {
            stale_when_building.set(apk.exists());
            Ok(())
        });

        fs::remove_dir_all(&folder).unwrap();
        assert_eq!(
            (stale_when_building.get(), result.is_err()),
            (false, true),
            "{result:?}"
        );
    }

    #[test]
    fn accepts_a_build_that_exports_the_apk() {
        let folder = scratch_folder("fresh");
        let apk = folder.join("omnileaf-e2e.apk");
        fs::write(&apk, "old build").unwrap();

        let result = export_fresh_apk(&apk, || {
            fs::write(&apk, "new build").unwrap();
            Ok(())
        });

        let content = fs::read_to_string(&apk).unwrap();
        fs::remove_dir_all(&folder).unwrap();
        assert_eq!((result.is_ok(), content.as_str()), (true, "new build"));
    }

    #[test]
    fn the_gradle_file_reads_the_variable_and_exports_to_the_path_xtask_expects() {
        let gradle = fs::read_to_string(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../app/src-tauri/gen/android/app/build.gradle.kts"),
        )
        .unwrap();
        let export = Path::new(ANDROID_TEST_APK);
        let file = export.file_name().and_then(OsStr::to_str).unwrap();
        let folder = export
            .parent()
            .and_then(Path::file_name)
            .and_then(OsStr::to_str)
            .unwrap();

        assert!(
            [ANDROID_TEST_BUILD, file, folder]
                .iter()
                .all(|needle| gradle.contains(&format!("\"{needle}\""))),
            "build.gradle.kts must contain {ANDROID_TEST_BUILD}, {folder} and {file}"
        );
    }
}
