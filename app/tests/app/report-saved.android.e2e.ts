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
  expectMaskedReportPng,
  expectReportProbesOnScreen,
  expectReportText,
  exportedReport,
  PAINT_REPORT_PROBES,
  readSavedReport,
} from "./report-export.ts";
import { ELEMENT_TIMEOUT_MS, type Session, xpath } from "./webdriver.ts";

const BACK_KEY = 4;
const VIEW_DOWNLOADS = "android.intent.action.VIEW_DOWNLOADS";
const FOCUSED_WINDOW = /mCurrentFocus=Window\{[^}]*\}/;
const HANDLER_COMPONENT = /^\s*([\w.]+)\/[\w.$]+\s*$/;
const SAVE_AS_A_FILE = xpath(
  "//main//button[starts-with(normalize-space(), 'Save as a file')]",
);
const SHOW_THE_FOLDER = xpath(
  "//li[.//*[normalize-space()='Report saved']]//button[normalize-space()='Show the folder']",
);

const ADD_SCREENSHOT = xpath("//button[normalize-space()='Add a screenshot']");
const TAKE_ANOTHER = xpath("//button[@aria-label='Take another']");
const USE_SCREENSHOT = xpath(
  "//button[normalize-space()='Use screenshot'][not(@disabled)]",
);
const WEB_VIEW = xpath("//android.webkit.WebView");
const INCLUDE = '[role="switch"][aria-label="Include the screenshot"]';
const PREVIEW = 'button[aria-label="Preview screenshot"] img';

const HELD_CAPTURE = `
const bridge = window.ipc;
const callbacks = window.__TAURI_INTERNALS__.callbacks;
window.ipc = {
  postMessage(message) {
    const { cmd, callback, error } = JSON.parse(message);
    if (cmd === "capture_problem_report_screenshot") {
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

async function openReport(session: Session): Promise<void> {
  await openSettingsPage(session, "About");
  await clickWhenShown(session, settingsRow("Report a problem"));
  await shownPage(session, "Report a problem");
}

async function saveReport(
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
  await session.waitUntil(
    `return document.querySelector(${JSON.stringify(INCLUDE)})?.getAttribute("aria-checked") === "false";`,
    "an edge tap turns the screenshot switch off",
  );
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

  test("exports the reviewed masked scrolled viewport and omits it after an edge tap", async () => {
    const session = appSession();
    await openReport(session);
    await clickWhenShown(session, ADD_SCREENSHOT);
    await clickWhenShown(session, USE_SCREENSHOT);

    expect(await session.run(PAINT_REPORT_PROBES)).toBe(true);
    await expectReportProbesOnScreen(session);
    await clickWhenShown(session, TAKE_ANOTHER);
    await session.waitFor(USE_SCREENSHOT);
    const reviewed = await session.run(
      'return document.querySelector("[data-dialog-content] img")?.src;',
    );
    await clickWhenShown(session, USE_SCREENSHOT);

    const archive = exportedReport(await saveReport(session, "zip"));
    expectReportText(archive.text);
    expect(reviewed).toBe(
      `data:image/png;base64,${archive.screenshot.toString("base64")}`,
    );
    await expectMaskedReportPng(session, archive.screenshot);

    await tapIncludeEdge(session);
    const withoutImage = (await saveReport(session, "txt")).toString("utf8");
    expectReportText(withoutImage);
    expect(withoutImage).toBe(archive.text);
  });

  test("native Back cancels a delayed response and retains the report", async () => {
    const session = appSession();
    await openReport(session);
    expect(await session.run(HELD_CAPTURE)).toBe(true);
    await clickWhenShown(session, ADD_SCREENSHOT);
    await session.waitUntil(
      'return typeof window.releaseReportCapture === "function";',
      "capture response waiting to be delivered",
    );
    await session.runMobileCommand("pressKey", { keycode: BACK_KEY });
    await session.waitFor(ADD_SCREENSHOT);
    expect(await session.run("return window.releaseReportCapture();")).toBe(
      true,
    );
    expect(
      await session.run(`return document.querySelector(${JSON.stringify(PREVIEW)}) === null
      && !document.body.hasAttribute("data-report-capture-active")
      && document.querySelector("[data-dialog-content] img") === null;`),
    ).toBe(true);
    await session.runMobileCommand("pressKey", { keycode: BACK_KEY });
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
