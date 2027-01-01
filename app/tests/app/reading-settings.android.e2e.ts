import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";

import { EXPANDED_QUERY } from "#lib/page/breakpoints.ts";

import { describeOnEmulator } from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { finger } from "./finger.ts";
import { isRecord } from "./json.ts";
import { type PointerAction, xpath } from "./webdriver.ts";

const SHEET_TIMEOUT_MS = 5_000;
const ORIENTATION_TIMEOUT_MS = 10_000;
const BACK_KEY = 4;
const FLICK_MS = 100;
const FLICK_CSS_PX = 400;
const TAP_HOLD_MS = 40;
const BOTTOM_MARGIN_CSS_PX = 24;

const FIRST_SERIES_COVER = xpath(
  "//ul[@aria-label='Series']//a[.//*[normalize-space()='Sample Series 01']]",
);
const FIRST_BOOK = xpath("(//main//a[starts-with(@href, '/read/')])[1]");
const SETTINGS_BUTTON = xpath(
  "//button[@aria-label='Reading settings'][not(@disabled)]",
);
const CONTROLS_TAB = xpath(
  "//*[@data-reader-settings]/ancestor::*[@role='dialog']//button[@role='tab'][normalize-space()='Controls']",
);
const ORIENTATION = xpath(
  "//div[@data-reader-orientation]//button[@role='combobox']",
);
const LANDSCAPE_OPTION = xpath(
  "//*[@role='option'][normalize-space()='Landscape']",
);
const CLOSE_WIDE_SETTINGS = xpath(
  "//aside[.//*[@data-reader-settings]]//button[@aria-label='Close reading settings']",
);
const CLOSE_SHEET_SETTINGS = xpath(
  "//*[@role='dialog' and @data-dialog-content and @data-state='open' and .//*[@data-reader-settings]]//button[@aria-label='Close reading settings' or normalize-space()='Done']",
);
const WEB_VIEW = xpath("//android.webkit.WebView");

const SHEET = "[role=dialog][data-dialog-content]";
const HANDLE = `${SHEET} [data-sheet-handle]`;
const HEADER = `${SHEET} [data-sheet-drag]`;
const REVEAL_CONTROLS =
  "[data-tap-zones] button[aria-label='Show the controls']";
const CONTROLS_SHOWN = `return document.querySelector("[data-tap-zones] button[aria-label='Hide the controls']") !== null && getComputedStyle(document.querySelector('main > header')).opacity === "1";`;
const NEXT_PAGE = "[data-tap-zones] button[aria-label='Next page']";
const IN_THE_READER = "return location.pathname.startsWith('/read/');";
const OUT_OF_THE_READER = "return !location.pathname.startsWith('/read/');";
const SHEET_OPEN = `return document.querySelector("${SHEET}[data-state=open]") !== null;`;
const SHEET_GONE = `return document.querySelector("${SHEET}") === null && document.querySelector("[data-dialog-overlay]") === null;`;
const WIDE_SETTINGS = "aside [data-reader-settings]";
const WIDE_SETTINGS_OPEN = `return document.querySelector("${WIDE_SETTINGS}") !== null;`;
const WIDE_SETTINGS_GONE = `return document.querySelector("${WIDE_SETTINGS}") === null;`;
const OPEN_READING_SHEET = `${SHEET}[data-state=open] [data-reader-settings]`;
const ORIENTATION_CHOICE = "[data-reader-orientation] [role=combobox]";
const LANDSCAPE_SETTINGS = `
if (innerWidth <= innerHeight) return null;
const expanded = matchMedia(${JSON.stringify(EXPANDED_QUERY)}).matches;
const panel = expanded ? ${JSON.stringify(WIDE_SETTINGS)} : ${JSON.stringify(OPEN_READING_SHEET)};
const choice = document.querySelector(panel + " " + ${JSON.stringify(ORIENTATION_CHOICE)});
if (choice?.textContent.trim() !== "Landscape") return null;
return expanded ? "wide" : "sheet";`;
const PHONE_PORTRAIT = "return innerHeight > innerWidth;";
const PAGE_NUMBER = `return document.querySelector("[role=slider][aria-label=Page]")?.getAttribute("aria-valuenow") ?? null;`;
const SKIP_READER_GUIDES = `for (const key of ["leftToRight", "rightToLeft", "strip", "zones.edges", "zones.lShape", "zones.kindle", "zones.sides"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}
return true;`;

interface PagePoint {
  readonly x: number;
  readonly y: number;
}

interface PageLayout {
  readonly sheetTop: number;
  readonly lowest: number;
  readonly pageTop: number;
  readonly viewportHeight: number;
  readonly handle: PagePoint;
  readonly nextPage: PagePoint;
  readonly scale: number;
}

function isPoint(value: unknown): value is PagePoint {
  return (
    isRecord(value) &&
    typeof value.x === "number" &&
    typeof value.y === "number"
  );
}

/** What the sheet keeps below its header at its lowest: the first row. */
const LEAST_LIST_CSS_PX = 60;

function isLayout(value: unknown): value is PageLayout {
  return (
    isRecord(value) &&
    typeof value.sheetTop === "number" &&
    typeof value.lowest === "number" &&
    typeof value.pageTop === "number" &&
    typeof value.viewportHeight === "number" &&
    typeof value.scale === "number" &&
    isPoint(value.handle) &&
    isPoint(value.nextPage)
  );
}

const READ_LAYOUT = `const centre = (selector) => {
  const element = document.querySelector(selector);
  if (element === null) { return null; }
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2, top: y };
};
const sheet = centre("${SHEET}");
const handle = centre("${HANDLE}");
const header = document.querySelector("${HEADER}")?.getBoundingClientRect();
const navigationBar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--system-inset-bottom")) || 0;
const zone = centre("${NEXT_PAGE}");
const page = document.querySelector("main img");
const preview = document.querySelector("[data-reader-preview]")?.getBoundingClientRect();
if (!sheet || !header || !handle || !zone || !page || !preview) { return null; }
if (Math.abs(preview.bottom - sheet.top) > 2 || preview.height <= 0) { return null; }
return {
  sheetTop: sheet.top,
  lowest: header.bottom - sheet.top + ${String(LEAST_LIST_CSS_PX)} + navigationBar,
  pageTop: page.getBoundingClientRect().top,
  viewportHeight: innerHeight,
  handle,
  nextPage: { x: zone.x, y: sheet.top / 2 },
  scale: devicePixelRatio,
};`;

describeOnEmulator("Reading settings on a phone", (appSession) => {
  let webViewOrigin: PagePoint = { x: 0, y: 0 };

  async function layout(share = 0.54): Promise<PageLayout> {
    return appSession().pollOnPage(
      async () => {
        const found = await appSession().run(READ_LAYOUT);
        if (!isLayout(found)) {
          return undefined;
        }
        const height = Math.max(found.lowest, found.viewportHeight * share);
        const expected = found.viewportHeight - height;
        return Math.abs(found.sheetTop - expected) <= 2 ? found : undefined;
      },
      SHEET_TIMEOUT_MS,
      `Reading settings at ${String(share * 100)}% with the preview above it`,
    );
  }

  function onScreen(point: PagePoint, scale: number): PagePoint {
    return {
      x: Math.round(webViewOrigin.x + point.x * scale),
      y: Math.round(webViewOrigin.y + point.y * scale),
    };
  }

  function tapAt(point: PagePoint): PointerAction[] {
    return [
      { type: "pointerMove", duration: 0, ...point },
      { type: "pointerDown", button: 0 },
      { type: "pause", duration: TAP_HOLD_MS },
      { type: "pointerUp", button: 0 },
    ];
  }

  async function touch(moves: readonly PointerAction[]): Promise<void> {
    await appSession().inNativeContext(() =>
      appSession().perform([finger(moves)]),
    );
  }

  async function openSettings(): Promise<PageLayout> {
    await (await appSession().waitFor(SETTINGS_BUTTON)).click();
    await appSession().waitUntil(SHEET_OPEN, "Reading settings open");
    return layout();
  }

  async function pressBack(): Promise<void> {
    await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
  }

  async function pageNumber(): Promise<unknown> {
    return appSession().run(PAGE_NUMBER);
  }

  useSampleLibraryFromFiles(appSession);

  async function turnOnItsSide(): Promise<"wide" | "sheet"> {
    await (await appSession().waitFor(CONTROLS_TAB)).click();
    await (await appSession().waitFor(ORIENTATION)).click();
    await (await appSession().waitFor(LANDSCAPE_OPTION)).click();
    return appSession().pollOnPage(
      async () => {
        const active = await appSession().run(LANDSCAPE_SETTINGS);
        return active === "wide" || active === "sheet" ? active : undefined;
      },
      ORIENTATION_TIMEOUT_MS,
      "landscape viewport with the preference selected in its active Reading settings",
    );
  }

  beforeAll(async () => {
    await appSession().run(SKIP_READER_GUIDES);
    const webView = await appSession().inNativeContext(async () =>
      (await appSession().waitFor(WEB_VIEW)).rect(),
    );
    webViewOrigin = { x: webView.x, y: webView.y };
  });

  beforeEach(async () => {
    await (await appSession().waitFor(FIRST_SERIES_COVER)).click();
    await (await appSession().waitFor(FIRST_BOOK)).click();
    await appSession().waitUntil(IN_THE_READER, "the reader");
  });

  afterEach(async () => {
    if ((await appSession().run(WIDE_SETTINGS_OPEN)) === true) {
      await (await appSession().waitFor(CLOSE_WIDE_SETTINGS)).click();
      await appSession().waitUntil(
        WIDE_SETTINGS_GONE,
        "wide Reading settings closed",
      );
    }
    if ((await appSession().run(SHEET_OPEN)) === true) {
      await pressBack();
      await appSession().waitUntil(SHEET_GONE, "Reading settings closed");
    }
    if ((await appSession().run(IN_THE_READER)) === true) {
      await pressBack();
      await appSession().waitUntil(OUT_OF_THE_READER, "out of the reader");
      await appSession().waitUntil(
        PHONE_PORTRAIT,
        "phone portrait after leaving the reader",
        ORIENTATION_TIMEOUT_MS,
      );
    }
  });

  test("requests landscape without losing the page and restores portrait on exit", async () => {
    await openSettings();
    const before = await pageNumber();
    expect(typeof before).toBe("string");
    const settings = await turnOnItsSide();

    const close =
      settings === "wide" ? CLOSE_WIDE_SETTINGS : CLOSE_SHEET_SETTINGS;
    await (await appSession().waitFor(close)).click();
    await appSession().waitUntil(
      WIDE_SETTINGS_GONE,
      "wide Reading settings closed",
    );
    await appSession().waitUntil(SHEET_GONE, "Reading settings sheet closed");
    expect(await pageNumber()).toBe(before);

    await pressBack();
    await appSession().waitUntil(OUT_OF_THE_READER, "out of the reader");
    await appSession().waitUntil(
      PHONE_PORTRAIT,
      "phone portrait after leaving the reader",
      ORIENTATION_TIMEOUT_MS,
    );
  });

  test("keeps the live page above the sheet at all three heights", async () => {
    let current = await openSettings();
    expect(current.pageTop).toBeLessThan(current.sheetTop);
    for (const share of [0.74, 0.3]) {
      const from = onScreen(current.handle, current.scale);
      const to = onScreen(
        { x: current.handle.x, y: current.viewportHeight * (1 - share) },
        current.scale,
      );
      await touch([
        { type: "pointerMove", duration: 0, ...from },
        { type: "pointerDown", button: 0 },
        { type: "pointerMove", duration: 350, ...to },
        { type: "pointerUp", button: 0 },
      ]);
      current = await layout(share);
      expect(current.pageTop).toBeLessThan(current.sheetTop);
    }
  });

  test("accepts a tap to show controls straight after a flick closes settings", async () => {
    const opened = await openSettings();
    const from = onScreen(opened.handle, opened.scale);
    const to = onScreen(
      {
        x: opened.handle.x,
        y: Math.min(
          opened.handle.y + FLICK_CSS_PX,
          opened.viewportHeight - BOTTOM_MARGIN_CSS_PX,
        ),
      },
      opened.scale,
    );

    await touch([
      { type: "pointerMove", duration: 0, ...from },
      { type: "pointerDown", button: 0 },
      { type: "pointerMove", duration: FLICK_MS, ...to },
      { type: "pointerUp", button: 0 },
    ]);
    await appSession().waitUntil(SHEET_GONE, "Reading settings closed");
    await appSession().waitUntil(
      `return document.querySelector("${REVEAL_CONTROLS}") !== null;`,
      "reader controls hidden",
    );
    await touch(
      tapAt(
        onScreen(
          { x: opened.handle.x, y: opened.viewportHeight / 2 },
          opened.scale,
        ),
      ),
    );
    await appSession().waitUntil(CONTROLS_SHOWN, "reader controls visible");
    await (await appSession().waitFor(SETTINGS_BUTTON)).click();

    await appSession().waitUntil(
      SHEET_OPEN,
      "Reading settings open again",
      SHEET_TIMEOUT_MS,
    );
    expect(await appSession().run(SHEET_OPEN)).toBe(true);
  });

  test("closes on a tap on the page above it, staying on the same page", async () => {
    const before = await pageNumber();
    expect(before).not.toBeNull();
    const opened = await openSettings();

    await touch(tapAt(onScreen(opened.nextPage, opened.scale)));

    await appSession().waitUntil(SHEET_GONE, "Reading settings closed");
    expect(await pageNumber()).toBe(before);
  });

  test("closes on Back and stays in the reader, then leaves it on Back again", async () => {
    await openSettings();

    await pressBack();
    await appSession().waitUntil(SHEET_GONE, "Reading settings closed");
    const stillReading = await appSession().run(IN_THE_READER);
    await pressBack();
    await appSession().waitUntil(OUT_OF_THE_READER, "out of the reader");

    expect(stillReading).toBe(true);
  });

  test("closes on Back on a phone on its side and stays in the reader, then leaves it on Back again", async () => {
    await openSettings();
    await turnOnItsSide();

    await pressBack();
    await appSession().waitUntil(
      WIDE_SETTINGS_GONE,
      "wide Reading settings closed",
    );
    await appSession().waitUntil(SHEET_GONE, "Reading settings sheet closed");
    const stillReading = await appSession().run(IN_THE_READER);
    await pressBack();
    await appSession().waitUntil(OUT_OF_THE_READER, "out of the reader");

    expect(stillReading).toBe(true);
    await appSession().waitUntil(
      PHONE_PORTRAIT,
      "phone portrait after leaving the reader",
      ORIENTATION_TIMEOUT_MS,
    );
  });
});
