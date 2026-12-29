import {
  ANDROID_TEST_APP_ID,
  ANDROID_MAIN_ACTIVITY,
} from "./android-settings.ts";

export const ALLOWED_PHYSICAL_SERIAL = "OMNILEAF_ALLOW_PHYSICAL_DEVICE";

export type DeviceKind = "emulator" | "physical";

export interface AttachedDevice {
  readonly serial: string;
  readonly kind: DeviceKind;
}

export type Adb = (args: readonly string[]) => Promise<string>;

const EMULATOR_SERIAL = /^emulator-\d+$/;
const WEBVIEW_PORTS_ABOVE_CONSOLES = 10_000;
const READY_STATE = "device";
const QEMU_PROPERTIES = ["ro.boot.qemu", "ro.kernel.qemu"];
const QEMU_MARKER = "1";

/** Only an emulator's system reports one of these properties as 1; a serial alone can be forwarded to any device. */
async function reportsQemu(adb: Adb, serial: string): Promise<boolean> {
  const values = await Promise.all(
    QEMU_PROPERTIES.map((property) =>
      adb(["-s", serial, "shell", "getprop", property]),
    ),
  );
  return values.some((value) => value.trim() === QEMU_MARKER);
}

async function kindOf(
  adb: Adb,
  serial: string,
  state: string,
): Promise<DeviceKind> {
  const mayBeEmulator = state === READY_STATE && EMULATOR_SERIAL.test(serial);
  return mayBeEmulator && (await reportsQemu(adb, serial))
    ? "emulator"
    : "physical";
}

export async function attachedDevices(
  adb: Adb,
): Promise<readonly AttachedDevice[]> {
  const listing = await adb(["devices"]);
  const rows = listing
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => serial !== "" && state !== undefined);
  return Promise.all(
    rows.map(async ([serial = "", state = ""]) => ({
      serial,
      kind: await kindOf(adb, serial, state),
    })),
  );
}

function physicalDeviceRefusal(serial: string): Error {
  return new Error(
    `${serial} is a physical device, and the app tests are written for emulators; run them on an emulator, or name its serial with --android-device and add --allow-physical-device`,
  );
}

function unchosenDeviceRefusal(attached: readonly AttachedDevice[]): Error {
  return attached.length === 0
    ? new Error("no Android device is attached; start an emulator")
    : new Error(
        "set ANDROID_SERIAL to the emulator to test on: the attached devices are not exactly one emulator",
      );
}

export function chooseTestDevice(
  attached: readonly AttachedDevice[],
  chosenSerial: string | undefined,
  allowedPhysicalSerial: string | undefined,
): AttachedDevice {
  if (chosenSerial === undefined) {
    const [only] = attached;
    if (attached.length === 1 && only?.kind === "emulator") {
      return only;
    }
    throw unchosenDeviceRefusal(attached);
  }
  const device = attached.find(({ serial }) => serial === chosenSerial);
  if (device === undefined) {
    throw new Error(`${chosenSerial} is not attached`);
  }
  if (device.kind === "physical" && allowedPhysicalSerial !== chosenSerial) {
    throw physicalDeviceRefusal(chosenSerial);
  }
  return device;
}

/** Lies below the ports a system hands out at random, where adb can be given one the emulator already holds on IPv6, which chromedriver tries first. */
export function webviewPort(emulator: string): number {
  return WEBVIEW_PORTS_ABOVE_CONSOLES + Number(emulator.replace(/^\D+/, ""));
}

/** With `appium:noReset` Appium skips launching an app whose process already runs, which after an install can be a background process with no activity and so no WebView. */
const RESTART_THE_APP = { "appium:forceAppLaunch": true } as const;

/** On an emulator Appium would re-sign the APK in place when it does not accept the certificate, which changes the bytes that were verified, so `appium:noSign` stays on. */
export function appCapabilities(
  device: AttachedDevice,
  apk: string,
): Readonly<Record<string, unknown>> {
  const target = {
    "appium:udid": device.serial,
    "appium:appPackage": ANDROID_TEST_APP_ID,
    "appium:appActivity": ANDROID_MAIN_ACTIVITY,
  };
  switch (device.kind) {
    case "emulator":
      return {
        ...target,
        "appium:app": apk,
        "appium:enforceAppInstall": true,
        "appium:noSign": true,
        "appium:chromeOptions": {
          androidDevToolsPort: webviewPort(device.serial),
        },
      };
    case "physical":
      return {
        ...target,
        "appium:noReset": true,
        ...RESTART_THE_APP,
      };
  }
}
