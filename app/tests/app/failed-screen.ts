import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { DeviceKind } from "./android-device.ts";
import { ANDROID_TEST_APP_ID } from "./android-settings.ts";
import { lastTaps } from "./last-taps.ts";
import type { Session } from "./webdriver.ts";

export const TEST_RESULTS = fileURLToPath(
  new URL("../../test-results/", import.meta.url),
);
export const FAILED_SCREENS = join(TEST_RESULTS, "failed-screens");
export const APP_START_FILES = join(TEST_RESULTS, "app-start");
const NOT_IN_FILE_NAMES = /[^a-z0-9]+/g;

export interface FinishedTest {
  readonly name: string;
  readonly file: { readonly name: string };
  readonly result?: { readonly state?: string } | undefined;
}

interface ScreenFile {
  readonly extension: "png" | "xml";
  readonly read: () => Promise<string | Buffer>;
}

export function hasFailed(test: FinishedTest): boolean {
  return test.result?.state === "fail";
}

export function specName(file: string): string {
  return basename(file).split(".")[0] ?? "";
}

export function fileNameFor(test: FinishedTest): string {
  return `${specName(test.file.name)} ${test.name}`
    .toLowerCase()
    .replace(NOT_IN_FILE_NAMES, "-")
    .replace(/-$/, "");
}

async function save(
  file: string,
  read: () => Promise<string | Buffer>,
): Promise<void> {
  try {
    await writeFile(file, await read());
  } catch (error) {
    await writeFile(`${file}.error.txt`, String(error));
  }
}

/** An answer that never came counts as another app, whose screen a phone's owner may not want kept. */
async function isAnotherAppInFront(session: Session): Promise<boolean> {
  const name = await session
    .runMobileCommand("getCurrentPackage", {})
    .catch(() => undefined);
  return name !== ANDROID_TEST_APP_ID;
}

/** The app's page can't be drawn behind another app's screen, such as a picker, so that screen is read from the device itself, and only from an emulator, since on a phone it is its owner's; its source comes first, because the driver answers for it once the screen has finished drawing. */
function filesOfAnotherApp(
  session: Session,
  deviceKind: DeviceKind,
): readonly ScreenFile[] {
  if (deviceKind !== "emulator") {
    const read = () =>
      Promise.reject(
        new Error("another app was in front, on a device that is no emulator"),
      );
    return [
      { extension: "xml", read },
      { extension: "png", read },
    ];
  }
  return [
    { extension: "xml", read: () => session.nativeSource() },
    {
      extension: "png",
      read: () => session.inNativeContext(() => session.screenshot()),
    },
  ];
}

async function screenFiles(
  session: Session,
  deviceKind: DeviceKind | undefined,
): Promise<readonly ScreenFile[]> {
  if (deviceKind !== undefined && (await isAnotherAppInFront(session))) {
    return filesOfAnotherApp(session, deviceKind);
  }
  return [
    { extension: "png", read: () => session.screenshot() },
    { extension: "xml", read: () => session.nativeSource() },
  ];
}

/** A driver that can't answer leaves its error in the file's place. */
async function saveScreen(
  session: Session,
  folder: string,
  name: string,
  deviceKind: DeviceKind | undefined,
): Promise<void> {
  await mkdir(folder, { recursive: true });
  const file = join(folder, name);
  for (const { extension, read } of await screenFiles(session, deviceKind)) {
    await save(`${file}.${extension}`, read);
  }
  await save(`${file}.txt`, async () => {
    const { url, title, text } = await session.page();
    return `${url}\n${title}\n\n${text}\n`;
  });
  await save(`${file}.taps.txt`, () => lastTaps(session));
}

/** Never throws, so the test still fails for its own reason when its screen can't be saved. */
export async function saveFailedScreen(
  session: Session,
  test: FinishedTest,
  deviceKind: DeviceKind | undefined,
  folder = FAILED_SCREENS,
): Promise<void> {
  const name = fileNameFor(test);
  try {
    await saveScreen(session, folder, name, deviceKind);
  } catch (error) {
    console.error(`could not save the failed screen ${name}:`, error);
  }
}

export async function savingFailedScreen(
  session: Session,
  setup: FinishedTest,
  steps: () => Promise<void>,
  deviceKind: DeviceKind | undefined,
  folder?: string,
): Promise<void> {
  try {
    await steps();
  } catch (error) {
    await saveFailedScreen(session, setup, deviceKind, folder);
    throw error;
  }
}
