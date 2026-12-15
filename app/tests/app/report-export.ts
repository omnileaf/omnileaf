import { unzipSync } from "fflate";
import { expect } from "vitest";

import { adbFile } from "./android-settings.ts";
import {
  clickWhenShown,
  openSettingsPage,
  settingsRow,
  shownPage,
} from "./app-session.ts";
import { type Session, xpath } from "./webdriver.ts";

const DOWNLOAD_FILENAME =
  /^In Downloads: (omnileaf-report-\d{4}-\d{2}-\d{2}-\d{6}(?: \(\d+\))?\.(txt|zip))$/;
const PNG_SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
const REPLY_PROBE = "synthetic-private-report@example.invalid";
export function savedFileName(
  notice: string,
  extension: "txt" | "zip",
): string {
  const match = DOWNLOAD_FILENAME.exec(notice);
  if (match?.[1] === undefined || match[2] !== extension) {
    throw new Error(
      `Expected a saved report in Downloads with extension ${extension}: ${notice}`,
    );
  }
  return match[1];
}

export async function readSavedReport(
  notice: string,
  extension: "txt" | "zip",
): Promise<Buffer> {
  return adbFile(`/sdcard/Download/${savedFileName(notice, extension)}`);
}

export function exportedReport(archive: Buffer): {
  readonly text: string;
  readonly screenshot: Buffer;
} {
  const members = unzipSync(archive);
  const names = Object.keys(members);
  expect(names.toSorted()).toEqual([
    expect.stringMatching(/^omnileaf-report-\d{4}-\d{2}-\d{2}-\d{6}\.txt$/),
    "screenshot.png",
  ]);
  const report = names.find((name) => name.endsWith(".txt"));
  const text = report === undefined ? undefined : members[report];
  const png = members["screenshot.png"];
  if (text === undefined || png === undefined) {
    throw new Error(
      "Expected the report text and screenshot in the Downloads archive",
    );
  }
  return {
    text: Buffer.from(text).toString("utf8"),
    screenshot: Buffer.from(png),
  };
}

export function expectReportText(text: string): void {
  expect(text).toMatch(/^Report code: R-[A-Z0-9]+-[A-Z0-9]+\n/);
  expect(text).toMatch(/\bAndroid\b/);
  expect(text).toContain("Log, names replaced:");
  expect(text).not.toContain(REPLY_PROBE);
}

/** Counts the pixels of `png` within a few levels of `rgb`, decoded by the app's own web view. */
export async function pixelsOf(
  session: Session,
  png: Buffer,
  rgb: readonly [number, number, number],
): Promise<number> {
  expect(png.subarray(0, PNG_SIGNATURE.length)).toEqual(PNG_SIGNATURE);
  const counted = await session.run(`
const rgb = ${JSON.stringify(rgb)};
const image = new Image();
image.src = ${JSON.stringify(`data:image/png;base64,${png.toString("base64")}`)};
return image.decode().then(() => {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let count = 0;
  for (let at = 0; at < data.length; at += 4) {
    if (rgb.every((channel, index) => Math.abs(channel - data[at + index]) <= 8)) count++;
  }
  return count;
});`);
  if (typeof counted !== "number") {
    throw new Error("Could not count the picture's pixels");
  }
  return counted;
}

export const CAPTURE = xpath(
  "//section[@aria-label='Screenshot for the report']//button[normalize-space()='Capture'][not(@disabled)]",
);
export const CANCEL_CAPTURE = xpath(
  "//section[@aria-label='Screenshot for the report']//button[normalize-space()='Cancel']",
);

export const ADD_SCREENSHOT = xpath(
  "//button[normalize-space()='Add a screenshot']",
);
export const TAKE_ANOTHER = xpath("//button[@aria-label='Take another']");
export const USE_SCREENSHOT = xpath(
  "//button[normalize-space()='Use screenshot'][not(@disabled)]",
);
export const SAVE_AS_A_FILE = xpath(
  "//main//button[starts-with(normalize-space(), 'Save as a file')]",
);

/** Holds the answer to the next capture until the test calls `releaseReportCapture`, and counts the captures asked for from then on; the page keeps its IPC bridge across navigation, so one hold never reaches a later test. */
export const HELD_CAPTURE = `
const bridge = window.reportBridge ?? window.ipc;
window.reportBridge = bridge;
const callbacks = window.__TAURI_INTERNALS__.callbacks;
let isHolding = true;
window.reportCapturesAsked = 0;
window.ipc = {
  postMessage(message) {
    const { cmd, callback, error } = JSON.parse(message);
    if (cmd === "capture_problem_report_screenshot") {
      window.reportCapturesAsked++;
    }
    if (cmd === "capture_problem_report_screenshot" && isHolding) {
      isHolding = false;
      for (const id of [callback, error]) {
        const deliver = callbacks.get(id);
        callbacks.set(id, (value) => {
          window.releaseReportCapture = () => {
            delete window.releaseReportCapture;
            deliver(value);
            return id === callback;
          };
        });
      }
    }
    bridge.postMessage(message);
  },
};
return window.ipc !== bridge;`;

export async function openReport(session: Session): Promise<void> {
  await openSettingsPage(session, "About");
  await clickWhenShown(session, settingsRow("Report a problem"));
  await shownPage(session, "Report a problem");
}

/** Under WebDriver a notice never lapses by itself, and on a small screen it covers rows below it, so a test closes it with its own Dismiss. */
export async function dismissNotice(
  session: Session,
  title: string,
): Promise<void> {
  await clickWhenShown(
    session,
    xpath(
      `//li[.//*[normalize-space()=${JSON.stringify(title)}]]//button[@aria-label='Dismiss']`,
    ),
  );
}

/** Saves the report as a file and answers with the name it was saved under, dismissing the notice that said so. */
export async function saveReportNamed(
  session: Session,
  extension: "txt" | "zip",
): Promise<string> {
  await clickWhenShown(session, SAVE_AS_A_FILE);
  const notice = await session.waitFor(
    xpath(
      `//li[.//*[normalize-space()='Report saved']]//p[starts-with(normalize-space(), 'In Downloads:') and contains(normalize-space(), '.${extension}')]`,
    ),
  );
  const file = savedFileName(await notice.text(), extension);
  await clickWhenShown(
    session,
    xpath(
      "//li[.//*[normalize-space()='Report saved']]//button[@aria-label='Dismiss']",
    ),
  );
  return file;
}

export async function saveReport(
  session: Session,
  extension: "txt" | "zip",
): Promise<Buffer> {
  return adbFile(
    `/sdcard/Download/${await saveReportNamed(session, extension)}`,
  );
}
