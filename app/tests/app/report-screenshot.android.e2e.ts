import { expect, test } from "vitest";

import { adbShell, ANDROID_TEST_APP_ID } from "./android-settings.ts";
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
  CANCEL_CAPTURE,
  CAPTURE,
  dismissNotice,
  HELD_CAPTURE,
  openReport,
  SAVE_AS_A_FILE,
  USE_SCREENSHOT,
} from "./report-export.ts";
import { type Session, xpath } from "./webdriver.ts";

const BACK_KEY = 4;
const HOME_KEY = 3;
const DOWNLOADS = "/sdcard/Download";
const FILL = "files/report-screenshot-fill";
const LEFT_FREE_KB = 8;
const FILL_ATTEMPTS = 12;
const BLOCK_BYTES = 4096;
const ALL_THE_CACHES = "999G";
const FAILED_SENTENCE = "Couldn’t take a screenshot. Try again.";
const CAPTURE_FAILED = xpath(`//*[normalize-space()='${FAILED_SENTENCE}']`);
const SAVE_FAILED = xpath(
  "//*[normalize-space()='Couldn’t save the report. Try again.']",
);
const SCREENSHOT_MODE_SWITCH = "main [role=switch]";
const MASK_AND_DIALOGS_GONE = `return !document.body.hasAttribute("data-report-capture-active")
  && document.querySelector("dialog[data-report-capture]") === null
  && document.querySelector("[data-dialog-content]") === null;`;
/** The app's content policy refuses injected style sheets, so the bands are hidden through their own style as the capture frame appears. */
const HIDE_CAPTURE_BANDS = `
const hiding = new MutationObserver(() => {
  const frame = document.querySelector("dialog[data-report-capture]");
  if (frame === null) return;
  for (const band of frame.children) band.style.setProperty("display", "none", "important");
  hiding.disconnect();
});
hiding.observe(document.body, { subtree: true, childList: true });
return true;`;

async function downloadsListing(): Promise<string> {
  return adbShell("ls", "-a", DOWNLOADS);
}

async function screenshotModeIsOn(session: Session): Promise<boolean> {
  await openSettingsPage(session, "Privacy and security");
  await clickWhenShown(session, settingsRow("Screenshot mode"));
  await shownPage(session, "Screenshot mode");
  const checked = await session.run(
    `return document.querySelector(${JSON.stringify(SCREENSHOT_MODE_SWITCH)})?.getAttribute("aria-checked");`,
  );
  return checked === "true";
}

async function toggleScreenshotMode(session: Session): Promise<void> {
  await session.run(
    `document.querySelector(${JSON.stringify(SCREENSHOT_MODE_SWITCH)}).click(); return true;`,
  );
}

async function holdNextCapture(session: Session): Promise<void> {
  expect(await session.run(HELD_CAPTURE)).toBe(true);
  await clickWhenShown(session, ADD_SCREENSHOT);
  await clickWhenShown(session, CAPTURE);
  await session.waitUntil(
    'return typeof window.releaseReportCapture === "function";',
    "a capture answer held back",
  );
}

async function capturesAsked(session: Session): Promise<unknown> {
  return session.run("return window.reportCapturesAsked;");
}

async function tapCapture(session: Session): Promise<void> {
  const point = await session.run(`
    const capture = [...document.querySelectorAll("section[aria-label='Screenshot for the report'] button")].find((button) => button.textContent.trim() === "Capture");
    const { x, y, width, height } = capture.getBoundingClientRect();
    return { x: (x + width / 2) * devicePixelRatio, y: (y + height / 2) * devicePixelRatio };
  `);
  if (
    !isRecord(point) ||
    typeof point.x !== "number" ||
    typeof point.y !== "number"
  ) {
    throw new Error("Could not locate Capture");
  }
  const { x, y } = point;
  await session.inNativeContext(async () => {
    const view = await (
      await session.waitFor(xpath("//android.webkit.WebView"))
    ).rect();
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
}

async function freeKilobytes(): Promise<number> {
  const table = await adbShell("df", "-k", "/data");
  const available = Number(table.split("\n").at(-1)?.trim().split(/\s+/)[3]);
  if (!Number.isFinite(available)) {
    throw new Error(`Could not read the free space: ${table}`);
  }
  return available;
}

async function asTheApp(command: string): Promise<string> {
  return adbShell("run-as", ANDROID_TEST_APP_ID, "sh", "-c", `'${command}'`);
}

/** Android holds some space back, so the disk is filled in parts, each half of what is left, until under 8 KB is free. */
async function fillWhatIsFree(round: string): Promise<void> {
  for (let part = 0; part < FILL_ATTEMPTS; part += 1) {
    const free = await freeKilobytes();
    if (free <= LEFT_FREE_KB) {
      return;
    }
    const size = part === 0 ? free - LEFT_FREE_KB : Math.ceil(free / 2);
    await asTheApp(
      `fallocate -l ${String(size)}K ${FILL}-${round}-${String(part)}`,
    ).catch(() => undefined);
  }
  expect(await freeKilobytes()).toBeLessThanOrEqual(LEFT_FREE_KB);
}

/** Every file takes at least one block, so a block the app cannot write means no report fits either. */
async function aBlockFits(name: string): Promise<boolean> {
  const written = await asTheApp(
    `head -c ${String(BLOCK_BYTES)} /dev/zero > ${FILL}-${name} 2>/dev/null && echo fits || echo full`,
  );
  return written === "fits";
}

/** Android frees every app's cache when storage runs low, so the caches are trimmed between fills and the disk is full for good. */
async function fillTheDisk(): Promise<void> {
  await fillWhatIsFree("before-trim");
  await adbShell("pm", "trim-caches", ALL_THE_CACHES);
  await fillWhatIsFree("after-trim");
  for (let block = 0; block < FILL_ATTEMPTS; block += 1) {
    if (!(await aBlockFits(`block-${String(block)}`))) {
      return;
    }
  }
  expect(await aBlockFits("last-block")).toBe(false);
}

async function takeAndUse(session: Session): Promise<void> {
  await openReport(session);
  await clickWhenShown(session, ADD_SCREENSHOT);
  await clickWhenShown(session, CAPTURE);
  await clickWhenShown(session, USE_SCREENSHOT);
}

describeOnEmulator("a report screenshot", (appSession) => {
  test("leaves Screenshot mode off after a picture is used", async () => {
    const session = appSession();
    expect(await screenshotModeIsOn(session)).toBe(false);

    await takeAndUse(session);

    expect(await screenshotModeIsOn(session)).toBe(false);
  });

  test("leaves Screenshot mode off after Back cancels a picture", async () => {
    const session = appSession();
    await openReport(session);
    await holdNextCapture(session);

    await session.runMobileCommand("pressKey", { keycode: BACK_KEY });
    await session.waitFor(ADD_SCREENSHOT);
    await session.run("return window.releaseReportCapture();");

    expect(await screenshotModeIsOn(session)).toBe(false);
  });

  test("leaves Screenshot mode off after a refused picture", async () => {
    const session = appSession();
    await openReport(session);
    expect(await session.run(HIDE_CAPTURE_BANDS)).toBe(true);
    await clickWhenShown(session, ADD_SCREENSHOT);

    await clickWhenShown(session, CAPTURE);
    await session.waitFor(CAPTURE_FAILED);
    await session.waitUntil(MASK_AND_DIALOGS_GONE, "the mask released");
    await dismissNotice(session, FAILED_SENTENCE);

    expect(await screenshotModeIsOn(session)).toBe(false);
  });

  test("keeps Screenshot mode on after a picture when it was on", async () => {
    const session = appSession();
    await screenshotModeIsOn(session);
    await toggleScreenshotMode(session);
    try {
      await takeAndUse(session);
      expect(await screenshotModeIsOn(session)).toBe(true);
    } finally {
      if (await screenshotModeIsOn(session)) {
        await toggleScreenshotMode(session);
      }
    }
  });

  test("Back on the screen capturing started on returns to the report", async () => {
    const session = appSession();
    await openReport(session);
    await clickWhenShown(session, ADD_SCREENSHOT);
    await session.waitFor(CAPTURE);

    await session.runMobileCommand("pressKey", { keycode: BACK_KEY });

    await shownPage(session, "Report a problem");
    await session.waitFor(ADD_SCREENSHOT);
    expect(
      await session.run(
        `return document.querySelector("section[aria-label='Screenshot for the report']") === null;`,
      ),
    ).toBe(true);
  });

  test("Cancel returns to the report", async () => {
    const session = appSession();
    await openReport(session);
    await clickWhenShown(session, ADD_SCREENSHOT);

    await clickWhenShown(session, CANCEL_CAPTURE);

    expect(await shownPage(session, "Report a problem")).toBe(
      "Report a problem",
    );
    await session.waitFor(ADD_SCREENSHOT);
  });

  test("refuses a second capture while one runs", async () => {
    const session = appSession();
    await openReport(session);
    await holdNextCapture(session);

    await tapCapture(session);
    expect(await capturesAsked(session)).toBe(1);

    await session.run("return window.releaseReportCapture();");
    await clickWhenShown(session, USE_SCREENSHOT);
    expect(await capturesAsked(session)).toBe(1);
  });

  test("going to the background mid-capture cancels it and returns to the report", async () => {
    const session = appSession();
    await openReport(session);
    await holdNextCapture(session);

    await session.runMobileCommand("pressKey", { keycode: HOME_KEY });
    await session.runMobileCommand("activateApp", {
      appId: ANDROID_TEST_APP_ID,
    });
    await shownPage(session, "Report a problem");
    await session.run("return window.releaseReportCapture?.() ?? false;");

    await session.waitUntil(MASK_AND_DIALOGS_GONE, "the mask released");
    await session.waitFor(ADD_SCREENSHOT);
  });

  test("a full disk gives the save failure notice and leaves no file in Downloads", async () => {
    const session = appSession();
    await takeAndUse(session);
    const before = await downloadsListing();

    try {
      await fillTheDisk();
      await clickWhenShown(session, SAVE_AS_A_FILE);
      await session.waitFor(SAVE_FAILED);
      expect(await aBlockFits("after-save")).toBe(false);
    } finally {
      await asTheApp(`rm -f ${FILL}-*`);
    }

    expect(await downloadsListing()).toBe(before);
  });
});
