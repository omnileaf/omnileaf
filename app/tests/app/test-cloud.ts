import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";
import { openRootInPicker } from "./documents-picker.ts";
import { type Session, xpath } from "./webdriver.ts";

const PICKER_TIMEOUT_MS = 30_000;
const CONTROL = `${ANDROID_TEST_APP_ID}/app.omnileaf.testcloud.CloudControl`;
const USE_THIS_FOLDER = xpath(
  "//*[@text='Use this folder' or @text='USE THIS FOLDER']",
);
const ALLOW_ACCESS = xpath("//*[@resource-id='android:id/button1']");

type Mood =
  | "ANSWERS"
  | "SILENT"
  | "CANNOT_SYNC"
  | "CHANGES_BYTES"
  | "TAKES_NAMES"
  | "NAMES_LATE";

/** One of the two cloud apps only the test build holds, whose name is what the picker calls it. */
export interface TestCloud {
  readonly id: string;
  readonly name: string;
}

export const CLOUD: TestCloud = { id: "first", name: "Cloud shelf" };
export const OTHER_CLOUD: TestCloud = {
  id: "second",
  name: "Other cloud shelf",
};

async function tellTheClouds(...extras: readonly string[]): Promise<void> {
  const answer = await adbShell(
    "am",
    "broadcast",
    "-n",
    CONTROL,
    "--include-stopped-packages",
    ...extras,
  );
  if (!answer.includes("Broadcast completed")) {
    throw new Error(`the test clouds did not listen: ${answer}`);
  }
}

export function showTheClouds(areShown: boolean): Promise<void> {
  return tellTheClouds("--ez", "shown", String(areShown));
}

export function putInMood(cloud: TestCloud, mood: Mood): Promise<void> {
  return tellTheClouds("--es", "cloud", cloud.id, "--es", "mood", mood);
}

/** The files a cloud app keeps, read without asking it. */
export async function filesIn(cloud: TestCloud): Promise<string[]> {
  const names = await adbShell(
    "run-as",
    ANDROID_TEST_APP_ID,
    "ls",
    `files/${cloud.id}.cloud`,
  );
  return names === "" ? [] : names.split(/\r?\n/u).sort();
}

/** Copies a file a cloud app keeps onto the device's storage, without asking it, through a pipe since Android lets no app's own command write there. */
export async function copyFrom(
  cloud: TestCloud,
  name: string,
  to: string,
): Promise<void> {
  await adbShell(
    `run-as ${ANDROID_TEST_APP_ID} cat 'files/${cloud.id}.cloud/${name}' | cat > '${to}'`,
  );
}

/** Removes a file a cloud app keeps, without asking it. */
export async function removeFrom(
  cloud: TestCloud,
  name: string,
): Promise<void> {
  await adbShell(
    `run-as ${ANDROID_TEST_APP_ID} rm -f 'files/${cloud.id}.cloud/${name}'`,
  );
}

/** Renames a file a cloud app keeps, without asking it. */
export async function renameIn(
  cloud: TestCloud,
  from: string,
  to: string,
): Promise<void> {
  const folder = `files/${cloud.id}.cloud`;
  await adbShell(
    "run-as",
    ANDROID_TEST_APP_ID,
    "mv",
    `${folder}/${from}`,
    `${folder}/${to}`,
  );
}

/** Gives the app a cloud app's only folder, from a picker that is about to open. */
export async function pickCloud(
  session: Session,
  cloud: TestCloud,
): Promise<void> {
  await session.inNativeContext(async () => {
    await openRootInPicker(session, cloud.name);
    await (await session.waitFor(USE_THIS_FOLDER, PICKER_TIMEOUT_MS)).click();
    await (await session.waitFor(ALLOW_ACCESS, PICKER_TIMEOUT_MS)).click();
  });
}
