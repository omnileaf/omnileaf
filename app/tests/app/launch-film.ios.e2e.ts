import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, expect, test } from "vitest";

import { capability } from "./app-under-test.ts";
import { runExplained } from "./explained-command.ts";
import { TEST_RESULTS } from "./failed-screen.ts";
import { appContainer } from "./ios-app-data.ts";
import { recordsTheScreen } from "./screen-recording.ts";
import { saveSimulatorLog } from "./simulator-log.ts";
import { isMiddleOfScreenDark } from "./status-bar.ts";
import { delay } from "./webdriver.ts";

const SIMCTL_TIMEOUT_MS = 60_000;
const LAUNCH_TIMEOUT_MS = 600_000;
const TEST_TIMEOUT_MS = 900_000;
const WATCHED_FOR_MS = 6000;
const AT_HOME_MS = 2000;
const INSTALL_SETTLES_MS = 5000;

const APP = fileURLToPath(
  new URL(
    "../../src-tauri/gen/apple/build/arm64-sim/Omnileaf.app",
    import.meta.url,
  ),
);
const EVIDENCE = join(TEST_RESULTS, "launch");
const LAUNCH_SCREENS_LOG =
  'process == "SpringBoard" AND (eventMessage CONTAINS[c] "launch" OR eventMessage CONTAINS[c] "splash" OR eventMessage CONTAINS[c] "snapshot") OR process CONTAINS[c] "splashboard"';
const SETTINGS = "com.apple.Preferences";
const CONTACTS = "com.apple.MobileAddressBook";

recordsTheScreen("launch");

const startedAt = Date.now();
const moments: string[] = [];

function simctl(
  command: string,
  rest: readonly string[] = [],
  timeout = SIMCTL_TIMEOUT_MS,
): Promise<string> {
  return runExplained(
    "xcrun",
    ["simctl", command, capability("appium:udid"), ...rest],
    { timeout },
  );
}

async function note(moment: string): Promise<void> {
  const seconds = (Date.now() - startedAt) / 1000;
  moments.push(`${seconds.toFixed(2)} s: ${moment}`);
  await writeFile(join(EVIDENCE, "moments.txt"), `${moments.join("\n")}\n`);
}

async function isScreenDark(): Promise<boolean> {
  const file = join(EVIDENCE, "screen.bmp");
  await simctl("io", ["screenshot", "--type=bmp", file]);
  return isMiddleOfScreenDark(await readFile(file));
}

/** Starts an app that is not running and tells whether the middle of the screen was dark at any look after the launcher had gone. */
async function darkLooksWhileStarting(bundleId: string): Promise<boolean[]> {
  await simctl("terminate", [bundleId]).catch(() => undefined);
  await delay(AT_HOME_MS);
  await note(`${bundleId} asked to start`);
  const started = simctl("launch", [bundleId], LAUNCH_TIMEOUT_MS);
  await delay(300);
  const looks: boolean[] = [];
  const until = Date.now() + WATCHED_FOR_MS;
  while (Date.now() < until) {
    looks.push(await isScreenDark());
  }
  await started;
  await note(`${bundleId} looked at, dark: ${looks.join(" ")}`);
  return looks;
}

async function install(bundle: string): Promise<void> {
  await simctl("uninstall", [capability("appium:bundleId")]);
  await simctl("install", [bundle]);
  await delay(INSTALL_SETTLES_MS);
}

/** Keeps the launch pictures iOS stored for the app, which it makes from the app's launch screen. */
async function keepStoredPictures(name: string): Promise<void> {
  const stored = join(await appContainer(), "Library", "SplashBoard");
  const kept = join(EVIDENCE, name);
  await cp(stored, kept, { recursive: true }).catch(async (error: unknown) => {
    await note(`no stored pictures for ${name}: ${String(error)}`);
  });
  const files = await readdir(kept, { recursive: true }).catch(() => []);
  await note(`${name} holds ${files.join(", ")}`);
  for (const file of files.filter((one) => one.endsWith(".ktx"))) {
    const picture = join(kept, file);
    await runExplained(
      "sips",
      ["-s", "format", "png", picture, "--out", `${picture}.png`],
      { timeout: SIMCTL_TIMEOUT_MS },
    ).catch((error: unknown) => note(`${file} unread: ${String(error)}`));
  }
}

beforeAll(async () => {
  await rm(EVIDENCE, { recursive: true, force: true });
  await mkdir(EVIDENCE, { recursive: true });
  await runExplained(
    "xcrun",
    ["simctl", "ui", capability("appium:udid"), "appearance", "light"],
    { timeout: SIMCTL_TIMEOUT_MS },
  );
  await note(
    `the app holds ${(await readdir(APP, { recursive: true })).filter((file) => /storyboard|Info\.plist/u.test(file)).join(", ")}`,
  );
  await writeFile(
    join(EVIDENCE, "Info.txt"),
    await runExplained("plutil", ["-p", join(APP, "Info.plist")], {
      timeout: SIMCTL_TIMEOUT_MS,
    }),
  );
});

afterAll(async () => {
  await saveSimulatorLog(
    {
      udid: capability("appium:udid"),
      last: "15m",
      predicate: LAUNCH_SCREENS_LOG,
    },
    join(EVIDENCE, "launch-screens.log"),
  );
}, TEST_TIMEOUT_MS);

test.each([SETTINGS, CONTACTS])(
  "%s of the system starts on a light screen",
  { timeout: TEST_TIMEOUT_MS },
  async (bundleId) => {
    expect(await darkLooksWhileStarting(bundleId)).not.toContain(true);
  },
);

test(
  "starts on a light screen the first time after an install",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await install(APP);
    const looks = await darkLooksWhileStarting(capability("appium:bundleId"));
    await keepStoredPictures("after-the-first-start");
    expect(looks).not.toContain(true);
  },
);

test.each(["second", "third"])(
  "starts on a light screen the %s time",
  { timeout: TEST_TIMEOUT_MS },
  async (time) => {
    const looks = await darkLooksWhileStarting(capability("appium:bundleId"));
    await keepStoredPictures(`after-the-${time}-start`);
    expect(looks).not.toContain(true);
  },
);

test.each(["first", "second"])(
  "starts on a light screen the %s time with a launch screen from its Info.plist",
  { timeout: TEST_TIMEOUT_MS },
  async (time) => {
    if (time === "first") {
      const changed = join(TEST_RESULTS, "changed", "Omnileaf.app");
      await cp(APP, changed, { recursive: true });
      const list = join(changed, "Info.plist");
      for (const change of [
        ["-remove", "UILaunchStoryboardName", list],
        ["-insert", "UILaunchScreen", "-dictionary", list],
      ]) {
        await runExplained("plutil", change, { timeout: SIMCTL_TIMEOUT_MS });
      }
      await runExplained(
        "codesign",
        ["--force", "--sign", "-", "--preserve-metadata=entitlements", changed],
        { timeout: SIMCTL_TIMEOUT_MS },
      );
      await install(changed);
      await rm(join(TEST_RESULTS, "changed"), { recursive: true });
    }
    const looks = await darkLooksWhileStarting(capability("appium:bundleId"));
    await keepStoredPictures(`from-Info-after-the-${time}-start`);
    expect(looks).not.toContain(true);
  },
);
