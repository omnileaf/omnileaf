import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { lastTaps } from "./last-taps.ts";
import type { Session } from "./webdriver.ts";

export const TEST_RESULTS = fileURLToPath(
  new URL("../../test-results/", import.meta.url),
);
const NOT_IN_FILE_NAMES = /[^a-z0-9]+/g;

export interface FinishedTest {
  readonly name: string;
  readonly file: { readonly name: string };
  readonly result?: { readonly state?: string } | undefined;
}

export function hasFailed(test: FinishedTest): boolean {
  return test.result?.state === "fail";
}

function fileNameFor(test: FinishedTest): string {
  const spec = basename(test.file.name).split(".")[0] ?? "";
  return `${spec} ${test.name}`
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

/** A driver that can't answer leaves its error in the file's place. */
async function saveScreen(
  session: Session,
  folder: string,
  name: string,
): Promise<void> {
  await mkdir(folder, { recursive: true });
  const file = join(folder, name);
  await save(`${file}.png`, () => session.screenshot());
  await save(`${file}.xml`, () => session.nativeSource());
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
  folder = join(TEST_RESULTS, "failed-screens"),
): Promise<void> {
  const name = fileNameFor(test);
  try {
    await saveScreen(session, folder, name);
  } catch (error) {
    console.error(`could not save the failed screen ${name}:`, error);
  }
}

export async function savingFailedScreen(
  session: Session,
  setup: FinishedTest,
  steps: () => Promise<void>,
  folder?: string,
): Promise<void> {
  try {
    await steps();
  } catch (error) {
    await saveFailedScreen(session, setup, folder);
    throw error;
  }
}
