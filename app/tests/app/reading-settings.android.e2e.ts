import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";

import { describeOnEmulator } from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { finger } from "./finger.ts";
import { type PointerAction, xpath } from "./webdriver.ts";

const SHEET_TIMEOUT_MS = 5_000;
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
const WEB_VIEW = xpath("//android.webkit.WebView");

const SHEET = "[role=dialog][data-dialog-content]";
const HANDLE = `${SHEET} [data-sheet-handle]`;
const SETTINGS = "button[aria-label='Reading settings']";
const NEXT_PAGE = "[data-tap-zones] button[aria-label='Next page']";
const IN_THE_READER = "return location.pathname.startsWith('/read/');";
const OUT_OF_THE_READER = "return !location.pathname.startsWith('/read/');";
const SHEET_OPEN = `return document.querySelector("${SHEET}[data-state=open]") !== null;`;
const SHEET_GONE = `return document.querySelector("${SHEET}") === null && document.querySelector("[data-dialog-overlay]") === null;`;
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
  readonly pageTop: number;
  readonly viewportHeight: number;
  readonly handle: PagePoint;
  readonly settings: PagePoint;
  readonly nextPage: PagePoint;
  readonly scale: number;
}

const READ_LAYOUT = `const centre = (selector) => {
  const element = document.querySelector(selector);
  if (element === null) { return null; }
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2, top: y };
};
const sheet = centre("${SHEET}");
const handle = centre("${HANDLE}");
const settings = centre("${SETTINGS}");
const zone = centre("${NEXT_PAGE}");
const page = document.querySelector("main img");
if (!sheet || !handle || !settings || !zone || !page) { return null; }
return {
  sheetTop: sheet.top,
  pageTop: page.getBoundingClientRect().top,
  viewportHeight: innerHeight,
  handle,
  settings,
  nextPage: { x: zone.x, y: sheet.top / 2 },
  scale: devicePixelRatio,
};`;

describeOnEmulator("Reading settings on a phone", (appSession) => {
  let webViewOrigin: PagePoint = { x: 0, y: 0 };

  async function layout(): Promise<PageLayout> {
    return appSession().pollOnPage(
      async () => {
        const found = await appSession().run(READ_LAYOUT);
        return found === null ? undefined : (found as PageLayout);
      },
      SHEET_TIMEOUT_MS,
      "Reading settings laid out over the page",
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
    if ((await appSession().run(SHEET_OPEN)) === true) {
      await pressBack();
      await appSession().waitUntil(SHEET_GONE, "Reading settings closed");
    }
    if ((await appSession().run(IN_THE_READER)) === true) {
      await pressBack();
      await appSession().waitUntil(OUT_OF_THE_READER, "out of the reader");
    }
  });

  test("opens partway with the page still in view above it", async () => {
    const opened = await openSettings();

    expect(opened.sheetTop).toBeGreaterThan(opened.viewportHeight / 5);
    expect(opened.pageTop).toBeLessThan(opened.sheetTop);
  });

  test("opens again on a tap straight after a flick closes it", async () => {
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
    await touch(tapAt(onScreen(opened.settings, opened.scale)));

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
});
