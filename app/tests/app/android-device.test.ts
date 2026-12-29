import { expect, test } from "vitest";

import {
  type AttachedDevice,
  appCapabilities,
  attachedDevices,
  chooseTestDevice,
  webviewPort,
} from "./android-device.ts";

const EMULATOR: AttachedDevice = { serial: "emulator-5554", kind: "emulator" };
const LOWEST_PORT_HANDED_OUT = 32_768;
const PHONE: AttachedDevice = { serial: "R5CX20TESTA", kind: "physical" };

function fakeAdb(
  outputs: Readonly<Record<string, string>>,
): (args: readonly string[]) => Promise<string> {
  return (args) => {
    const output = outputs[args.join(" ")];
    return output === undefined
      ? Promise.reject(new Error(`unexpected adb ${args.join(" ")}`))
      : Promise.resolve(output);
  };
}

test("lists an emulator only when its system reports qemu", async () => {
  const adb = fakeAdb({
    devices:
      "List of devices attached\n" +
      "emulator-5554\tdevice\n" +
      "emulator-5556\tdevice\n" +
      "R5CX20TESTA\tdevice\n" +
      "R5CT10ABCDE\tunauthorized\n" +
      "emulator-5558\toffline\n",
    "-s emulator-5554 shell getprop ro.boot.qemu": "1\n",
    "-s emulator-5554 shell getprop ro.kernel.qemu": "\n",
    "-s emulator-5556 shell getprop ro.boot.qemu": "\n",
    "-s emulator-5556 shell getprop ro.kernel.qemu": "0\n",
  });

  const attached = await attachedDevices(adb);

  expect(attached).toEqual([
    { serial: "emulator-5554", kind: "emulator" },
    { serial: "emulator-5556", kind: "physical" },
    { serial: "R5CX20TESTA", kind: "physical" },
    { serial: "R5CT10ABCDE", kind: "physical" },
    { serial: "emulator-5558", kind: "physical" },
  ]);
});

test("lists nothing when no device is attached", async () => {
  const adb = fakeAdb({ devices: "List of devices attached\n\n" });

  expect(await attachedDevices(adb)).toEqual([]);
});

test("uses the one emulator attached when no serial is chosen", () => {
  expect(chooseTestDevice([EMULATOR], undefined, undefined)).toBe(EMULATOR);
});

test("refuses to guess a device when none is chosen and the one attached is a phone", () => {
  expect(() => chooseTestDevice([PHONE], undefined, PHONE.serial)).toThrow(
    /ANDROID_SERIAL/,
  );
});

test("refuses to guess a device when none is chosen and several are attached", () => {
  expect(() =>
    chooseTestDevice([PHONE, EMULATOR], undefined, undefined),
  ).toThrow(/ANDROID_SERIAL/);
});

test("refuses when no device is attached", () => {
  expect(() => chooseTestDevice([], undefined, undefined)).toThrow(
    /no Android device is attached/,
  );
});

test("uses the emulator chosen beside a phone", () => {
  expect(chooseTestDevice([PHONE, EMULATOR], EMULATOR.serial, undefined)).toBe(
    EMULATOR,
  );
});

test("refuses a phone chosen without the explicit allowance", () => {
  expect(() => chooseTestDevice([PHONE], PHONE.serial, undefined)).toThrow(
    /physical device/,
  );
});

test("refuses a phone chosen with the allowance for another serial", () => {
  expect(() => chooseTestDevice([PHONE], PHONE.serial, "R5CT10ABCDE")).toThrow(
    /physical device/,
  );
});

test("uses a phone chosen with the allowance for its serial", () => {
  expect(chooseTestDevice([PHONE], PHONE.serial, PHONE.serial)).toBe(PHONE);
});

test("refuses a chosen serial that is not attached", () => {
  expect(() =>
    chooseTestDevice([EMULATOR], "emulator-5556", undefined),
  ).toThrow(/not attached/);
});

const APK = "/work/omnileaf-e2e.apk";

test("pins an emulator's session to it and installs the build as before", () => {
  const capabilities = appCapabilities(EMULATOR, APK);

  expect(capabilities).toEqual({
    "appium:udid": EMULATOR.serial,
    "appium:app": APK,
    "appium:appPackage": "app.omnileaf.e2e",
    "appium:appActivity": "app.omnileaf.MainActivity",
    "appium:enforceAppInstall": true,
    "appium:noSign": true,
    "appium:chromeOptions": { androidDevToolsPort: 15554 },
  });
});

test("gives each emulator a WebView port of its own that no system hands out at random", () => {
  const ports = [5554, 5580, 5682].map((console) =>
    webviewPort(`emulator-${String(console)}`),
  );

  expect(ports).toEqual([15554, 15580, 15682]);
  expect(Math.max(...ports)).toBeLessThan(LOWEST_PORT_HANDED_OUT);
});

test("pins a phone's session to it, keeps its data, installs nothing and starts the app afresh", () => {
  const capabilities = appCapabilities(PHONE, APK);

  expect(capabilities).toEqual({
    "appium:udid": PHONE.serial,
    "appium:appPackage": "app.omnileaf.e2e",
    "appium:appActivity": "app.omnileaf.MainActivity",
    "appium:noReset": true,
    "appium:forceAppLaunch": true,
  });
});
