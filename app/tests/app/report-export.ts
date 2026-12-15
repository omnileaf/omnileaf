import { unzipSync } from "fflate";
import { expect } from "vitest";

import { adbFile } from "./android-settings.ts";
import {
  clickWhenShown,
  openSettingsPage,
  settingsRow,
  shownPage,
} from "./app-session.ts";
import { isRecord } from "./json.ts";
import { type Session, xpath } from "./webdriver.ts";

const DOWNLOAD_FILENAME =
  /^In Downloads: (omnileaf-report-\d{4}-\d{2}-\d{2}(?: \(\d+\))?\.(txt|zip))$/;
const PNG_SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
const REPLY_PROBE = "synthetic-private-report@example.invalid";
const DRAWN_COLOURS = {
  copy: [9, 89, 236],
  reply: [251, 4, 191],
  log: [251, 91, 4],
  thumbnail: [105, 8, 233],
  outside: [13, 200, 77],
} as const;
const MIN_DRAWN_PIXELS = 12;

export async function readSavedReport(
  notice: string,
  extension: "txt" | "zip",
): Promise<Buffer> {
  const match = DOWNLOAD_FILENAME.exec(notice);
  if (match?.[1] === undefined || match[2] !== extension) {
    throw new Error(
      `Expected a saved report in Downloads with extension ${extension}: ${notice}`,
    );
  }
  return adbFile(`/sdcard/Download/${match[1]}`);
}

export function exportedReport(archive: Buffer): {
  readonly text: string;
  readonly screenshot: Buffer;
} {
  const members = unzipSync(archive);
  const names = Object.keys(members);
  expect(names.toSorted()).toEqual([
    expect.stringMatching(/^omnileaf-report-\d{4}-\d{2}-\d{2}\.txt$/),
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

export const PAINT_REPORT_PROBES = `
const main = document.querySelector("main");
const email = main.querySelector("input[type=email]");
const title = [...main.querySelectorAll("[data-slot=item-title]")].find((element) => element.textContent.trim() === "Copy report");
const thumbnail = main.querySelector('[aria-label="Preview screenshot"] img');
const reportContents = main.querySelector('[aria-label="What’s included"]');
const logRow = reportContents.querySelector("li:nth-child(2)");
const logToggle = logRow.querySelector('button[aria-controls][aria-expanded]');
if (!email || !title || !thumbnail || !logRow) return false;
const scrollContainer = [...(function* (element) {
  for (let node = element.parentElement; node; node = node.parentElement) yield node;
})(title)].find((element) => /^(auto|scroll)$/.test(getComputedStyle(element).overflowY))
  ?? document.scrollingElement;
if (logToggle?.getAttribute("aria-expanded") === "false") logToggle.click();
return new Promise((resolve) => requestAnimationFrame(() => {
  const colours = ${JSON.stringify(DRAWN_COLOURS)};
  const colour = (name) => "rgb(" + colours[name].join(",") + ")";
  const log = logRow.querySelector("pre") ?? logRow.appendChild(document.createElement("pre"));
  log.textContent = "SYNTHETIC PRIVATE REPORT LOG";
  log.style.backgroundColor = colour("log");
  email.value = ${JSON.stringify(REPLY_PROBE)};
  email.dispatchEvent(new Event("input", { bubbles: true }));
  email.style.setProperty("background-color", colour("reply"), "important");
  thumbnail.style.outline = "6px solid " + colour("thumbnail");
  title.style.setProperty("color", colour("copy"), "important");
  const outside = document.createElement("p");
  outside.textContent = "Sample Series 01 · Author A · Private Folder";
  outside.style.cssText = "position: fixed; inset-inline-start: 0; inset-block-start: 45%; inline-size: 40px; block-size: 40px; margin: 0; overflow: hidden; z-index: 2147483647; background: " + colour("outside");
  document.body.append(outside);
  title.closest("section").style.paddingBlockEnd = "50vh";
  scrollContainer.scrollTop += 88;
  resolve(scrollContainer.scrollTop > 0);
}));`;

async function matchingPixels(session: Session, png: Buffer) {
  expect(png.subarray(0, PNG_SIGNATURE.length)).toEqual(PNG_SIGNATURE);
  const pixels = await session.run(`
const colours = ${JSON.stringify(DRAWN_COLOURS)};
const image = new Image();
image.src = ${JSON.stringify(`data:image/png;base64,${png.toString("base64")}`)};
return image.decode().then(() => {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const counts = Object.fromEntries(Object.keys(colours).map((name) => [name, 0]));
  for (let at = 0; at < data.length; at += 4) {
    for (const [name, rgb] of Object.entries(colours)) {
      if (rgb.every((channel, index) => Math.abs(channel - data[at + index]) <= 8)) counts[name]++;
    }
  }
  return counts;
});`);
  if (
    !isRecord(pixels) ||
    typeof pixels.copy !== "number" ||
    typeof pixels.log !== "number" ||
    typeof pixels.reply !== "number" ||
    typeof pixels.thumbnail !== "number" ||
    typeof pixels.outside !== "number"
  ) {
    throw new Error("Could not count the report probe pixels");
  }
  return {
    copy: pixels.copy,
    log: pixels.log,
    reply: pixels.reply,
    thumbnail: pixels.thumbnail,
    outside: pixels.outside,
  };
}

export async function expectReportProbesOnScreen(
  session: Session,
): Promise<void> {
  const counts = await matchingPixels(
    session,
    await session.inNativeContext(() => session.screenshot()),
  );
  for (const count of Object.values(counts)) {
    expect(count).toBeGreaterThan(MIN_DRAWN_PIXELS);
  }
}

export async function expectMaskedReportPng(
  session: Session,
  png: Buffer,
): Promise<void> {
  const { copy, ...privateCounts } = await matchingPixels(session, png);
  expect(copy).toBeGreaterThan(MIN_DRAWN_PIXELS);
  expect(privateCounts).toEqual({
    log: 0,
    reply: 0,
    thumbnail: 0,
    outside: 0,
  });
}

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

export async function saveReport(
  session: Session,
  extension: "txt" | "zip",
): Promise<Buffer> {
  await clickWhenShown(session, SAVE_AS_A_FILE);
  const notice = await session.waitFor(
    xpath(
      `//li[.//*[normalize-space()='Report saved']]//p[starts-with(normalize-space(), 'In Downloads:') and contains(normalize-space(), '.${extension}')]`,
    ),
  );
  const saved = await readSavedReport(await notice.text(), extension);
  await clickWhenShown(
    session,
    xpath(
      "//li[.//*[normalize-space()='Report saved']]//button[@aria-label='Dismiss']",
    ),
  );
  return saved;
}
