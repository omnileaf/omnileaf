import { cp, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";

import { capability } from "./app-under-test.ts";
import { runExplained } from "./explained-command.ts";
import { createSampleLibrary } from "./sample-library.ts";
import type { Session } from "./webdriver.ts";

const SIMCTL_TIMEOUT_MS = 30_000;
const RELAUNCH_TIMEOUT_MS = 60_000;
const LIBRARY_TIMEOUT_MS = 30_000;
const CLIPBOARD_BYTES = 32 * 1024 * 1024;
const PNG_ON_THE_CLIPBOARD = `ObjC.import("AppKit");
const png = $.NSPasteboard.generalPasteboard.dataForType("public.png");
png.isNil() ? "" : ObjC.unwrap(png.base64EncodedStringWithOptions(0));`;
const FILES_APP = "com.apple.DocumentsApp";
const ON_MY_DEVICE_GROUP = "group.com.apple.FileProvider.LocalStorage";
const ON_MY_DEVICE_FOLDER = "File Provider Storage";
const SAMPLE_CHAPTER = join("Sample Series 03", "Chapter 01");

/** XCTest's own terminate and launch, behind Appium's terminateApp and activateApp, wait up to a minute for the app to settle and have hung there on CI, while the Simulator's launcher returns once the app has restarted. */
export async function relaunchOnSimulator(): Promise<void> {
  await runExplained(
    "xcrun",
    [
      "simctl",
      "launch",
      "--terminate-running-process",
      capability("appium:udid"),
      capability("appium:bundleId"),
    ],
    { timeout: RELAUNCH_TIMEOUT_MS },
  );
}

/** Starts the app again and goes back from the page it restores to the library. */
export async function relaunchIntoTheLibrary(session: Session): Promise<void> {
  await session.relaunchApp(relaunchOnSimulator);
  await session.pollOnPage(
    async () =>
      (await session.run(
        `if (location.pathname !== "/") { history.back(); } return location.pathname === "/";`,
      )) === true
        ? true
        : undefined,
    LIBRARY_TIMEOUT_MS,
    "the library",
  );
}

export async function stopOnSimulator(): Promise<void> {
  await runExplained(
    "xcrun",
    [
      "simctl",
      "terminate",
      capability("appium:udid"),
      capability("appium:bundleId"),
    ],
    { timeout: SIMCTL_TIMEOUT_MS },
  );
}

export async function appContainer(): Promise<string> {
  const stdout = await runExplained(
    "xcrun",
    [
      "simctl",
      "get_app_container",
      capability("appium:udid"),
      capability("appium:bundleId"),
      "data",
    ],
    { timeout: SIMCTL_TIMEOUT_MS },
  );
  return stdout.trim();
}

/** Where the app keeps its library and settings, which no one sees in the Files app. */
export async function ownDataFolder(): Promise<string> {
  return join(
    await appContainer(),
    "Library",
    "Application Support",
    capability("appium:bundleId"),
  );
}

export async function onMyIphoneOmnileaf(): Promise<string> {
  return join(await appContainer(), "Documents");
}

/** Finds where the Simulator keeps On My iPhone, which the Files app only lists as a group container. */
export async function onMyDeviceFolder(): Promise<string> {
  const stdout = await runExplained(
    "xcrun",
    [
      "simctl",
      "get_app_container",
      capability("appium:udid"),
      FILES_APP,
      "groups",
    ],
    { timeout: SIMCTL_TIMEOUT_MS },
  );
  const group = stdout
    .split("\n")
    .map((line) => line.split("\t"))
    .find(([identifier]) => identifier === ON_MY_DEVICE_GROUP)?.[1];
  if (group === undefined) {
    throw new Error("the Simulator has no On My iPhone storage");
  }
  return join(group.trim(), ON_MY_DEVICE_FOLDER);
}

export async function clearClipboard(): Promise<void> {
  await runExplained(
    "sh",
    [
      "-c",
      'printf cleared | xcrun simctl pbcopy "$1"',
      "sh",
      capability("appium:udid"),
    ],
    { timeout: SIMCTL_TIMEOUT_MS },
  );
}

/** The Simulator's tools print only text, so this takes its clipboard over to the Mac's and reads it there. */
export async function copiedPng(): Promise<Buffer> {
  await runExplained(
    "xcrun",
    ["simctl", "pbsync", capability("appium:udid"), "host"],
    { timeout: SIMCTL_TIMEOUT_MS },
  );
  const copied = await runExplained(
    "osascript",
    ["-l", "JavaScript", "-e", PNG_ON_THE_CLIPBOARD],
    { timeout: SIMCTL_TIMEOUT_MS, maxBuffer: CLIPBOARD_BYTES },
  );
  return Buffer.from(copied.trim(), "base64");
}

export async function copyNewBookInto(
  folder: string,
  series: string,
): Promise<void> {
  const sample = await createSampleLibrary();
  try {
    const chapter = join(sample.folder, SAMPLE_CHAPTER);
    const pages = (await readdir(chapter)).toSorted().slice(0, -1);
    const copied = join(folder, series, "Chapter 01");
    await mkdir(copied, { recursive: true });
    for (const page of pages) {
      await cp(join(chapter, page), join(copied, page));
    }
  } finally {
    await sample.remove();
  }
}
