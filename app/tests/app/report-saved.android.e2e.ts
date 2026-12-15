import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { adbShell } from "./android-settings.ts";
import {
  clickWhenShown,
  describeOnEmulator,
  openSettingsPage,
  settingsRow,
  shownPage,
} from "./app-session.ts";
import { finger } from "./finger.ts";
import { isRecord } from "./json.ts";
import {
  ADD_SCREENSHOT,
  CAPTURE,
  expectReportText,
  exportedReport,
  HELD_CAPTURE,
  openReport,
  SAVE_AS_A_FILE,
  saveReport,
  saveReportNamed,
  USE_SCREENSHOT,
} from "./report-export.ts";
import { ELEMENT_TIMEOUT_MS, type Session, xpath } from "./webdriver.ts";

const BACK_KEY = 4;
const A_SECOND_AND_A_BIT_MS = 1100;
const CAPTURE_TIMING = fileURLToPath(
  new URL("../../test-results/report-capture-timing.json", import.meta.url),
);
const VIEW_DOWNLOADS = "android.intent.action.VIEW_DOWNLOADS";
const FOCUSED_WINDOW = /mCurrentFocus=Window\{[^}]*\}/;
const HANDLER_COMPONENT = /^\s*([\w.]+)\/[\w.$]+\s*$/;
const SHOW_THE_FOLDER = xpath(
  "//li[.//*[normalize-space()='Report saved']]//button[normalize-space()='Show the folder']",
);

const WEB_VIEW = xpath("//android.webkit.WebView");
const INCLUDE = '[role="switch"][aria-label="Include the screenshot"]';
const PREVIEW = 'button[aria-label="Preview screenshot"] img';
const BACK_TO_ABOUT = xpath("//a[@aria-label='Back to About']");
/** Times each stretch the capture frame is up, which is as long as Screenshot mode shows its stand-ins for the picture. */
const TIME_THE_CAPTURE = `
window.captureShownMs = [];
let since;
new MutationObserver(() => {
  const isUp = document.body.hasAttribute("data-report-capture-active");
  if (isUp && since === undefined) since = performance.now();
  if (!isUp && since !== undefined) {
    window.captureShownMs.push(Math.round(performance.now() - since));
    since = undefined;
  }
}).observe(document.body, { attributes: true, attributeFilter: ["data-report-capture-active"] });
return true;`;

async function tapIncludeEdge(session: Session): Promise<void> {
  const point = await session.run(`
    const control = document.querySelector(${JSON.stringify(INCLUDE)});
    control.scrollIntoView({ block: "center" });
    const { x, y, width, height } = control.getBoundingClientRect();
    return { x: (x + width / 2) * devicePixelRatio, y: (y + height / 2 - 22) * devicePixelRatio };
  `);
  if (
    !isRecord(point) ||
    typeof point.x !== "number" ||
    typeof point.y !== "number"
  ) {
    throw new Error("Could not locate the edge of the screenshot switch");
  }
  const { x, y } = point;
  await session.inNativeContext(async () => {
    const view = await (await session.waitFor(WEB_VIEW)).rect();
    await session.perform([
      finger([
        {
          type: "pointerMove",
          duration: 0,
          x: Math.round(view.x + x),
          y: Math.round(view.y + y),
        },
        { type: "pointerDown", button: 0 },
        { type: "pointerUp", button: 0 },
      ]),
    ]);
  });
  await session.waitFor(ADD_SCREENSHOT);
}

describeOnEmulator("a saved problem report", (appSession) => {
  async function downloadsViewPackage(): Promise<string> {
    const resolved = await adbShell(
      "cmd",
      "package",
      "resolve-activity",
      "--brief",
      "-a",
      VIEW_DOWNLOADS,
    );
    const handler = HANDLER_COMPONENT.exec(resolved.split("\n").at(-1) ?? "");
    if (handler?.[1] === undefined) {
      throw new Error(`read no app for Downloads from "${resolved}"`);
    }
    return handler[1];
  }

  async function focusedWindow(): Promise<string> {
    const windows = await adbShell("dumpsys", "window", "displays");
    return FOCUSED_WINDOW.exec(windows)?.[0] ?? "";
  }

  test("saves the reviewed picture byte for byte and leaves it out after an edge tap", async () => {
    const session = appSession();
    await openReport(session);
    await clickWhenShown(session, ADD_SCREENSHOT);
    expect(await session.run(TIME_THE_CAPTURE)).toBe(true);
    await clickWhenShown(session, CAPTURE);
    await session.waitFor(USE_SCREENSHOT);
    await writeFile(
      CAPTURE_TIMING,
      JSON.stringify(await session.run("return window.captureShownMs;")),
    );
    const reviewed = await session.run(
      'return document.querySelector("[data-dialog-content] img")?.src;',
    );
    await clickWhenShown(session, USE_SCREENSHOT);

    const archive = exportedReport(await saveReport(session, "zip"));
    expectReportText(archive.text);
    expect(reviewed).toBe(
      `data:image/png;base64,${archive.screenshot.toString("base64")}`,
    );

    await tapIncludeEdge(session);
    const withoutImage = (await saveReport(session, "txt")).toString("utf8");
    expectReportText(withoutImage);
    expect(withoutImage).toBe(archive.text);
  });

  test("saves two reports a second apart, each under a name of its own", async () => {
    const session = appSession();
    await openReport(session);

    const first = await saveReportNamed(session, "txt");
    await new Promise((resolve) => setTimeout(resolve, A_SECOND_AND_A_BIT_MS));
    const second = await saveReportNamed(session, "txt");

    const listed = await adbShell("ls", "/sdcard/Download");
    expect([
      second === first,
      listed.includes(first),
      listed.includes(second),
    ]).toEqual([false, true, true]);
  });

  test("native Back while the picture is taken cancels it and keeps the report", async () => {
    const session = appSession();
    await openReport(session);
    expect(await session.run(HELD_CAPTURE)).toBe(true);
    await clickWhenShown(session, ADD_SCREENSHOT);
    await clickWhenShown(session, CAPTURE);
    await session.waitUntil(
      'return typeof window.releaseReportCapture === "function";',
      "capture response waiting to be delivered",
    );
    await session.runMobileCommand("pressKey", { keycode: BACK_KEY });
    await session.waitFor(ADD_SCREENSHOT);
    await session.run("return window.releaseReportCapture();");
    expect(
      await session.run(`return document.querySelector(${JSON.stringify(PREVIEW)}) === null
      && !document.body.hasAttribute("data-report-capture-active")
      && document.querySelector("[data-dialog-content] img") === null;`),
    ).toBe(true);
    expect(await saveReport(session, "txt")).toBeInstanceOf(Buffer);
    await clickWhenShown(session, BACK_TO_ABOUT);
    await shownPage(session, "About");
  });

  test("shows the Downloads folder it was saved to", async () => {
    const downloads = await downloadsViewPackage();
    await openSettingsPage(appSession(), "About");
    await clickWhenShown(appSession(), settingsRow("Report a problem"));
    await shownPage(appSession(), "Report a problem");

    await clickWhenShown(appSession(), SAVE_AS_A_FILE);
    await clickWhenShown(appSession(), SHOW_THE_FOLDER);

    try {
      await expect
        .poll(focusedWindow, { timeout: ELEMENT_TIMEOUT_MS })
        .toContain(` ${downloads}/`);
    } finally {
      await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
    }
    expect(await shownPage(appSession(), "Report a problem")).toBe(
      "Report a problem",
    );
  });
});
