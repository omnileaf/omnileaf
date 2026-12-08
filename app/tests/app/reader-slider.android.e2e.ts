import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";

import { describeOnEmulator } from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { finger } from "./finger.ts";
import { xpath } from "./webdriver.ts";

const CONTROLS_TIMEOUT_MS = 5_000;
const BACK_KEY = 4;
const FLICK_MS = 80;
const TAP_AFTER_FLICK_MS = 50;
const TAP_HOLD_MS = 40;

const FIRST_SERIES_COVER = xpath(
  "//ul[@aria-label='Series']//a[.//*[normalize-space()='Sample Series 01']]",
);
const FIRST_BOOK = xpath("(//main//a[starts-with(@href, '/read/')])[1]");
const NEXT_CHAPTER = xpath("//a[starts-with(@aria-label, 'Next chapter')]");
const WEB_VIEW = xpath("//android.webkit.WebView");

const IN_THE_READER = "return location.pathname.startsWith('/read/');";
const OUT_OF_THE_READER = "return !location.pathname.startsWith('/read/');";
const BOOK_SHOWN = "return location.pathname;";
const PREVIOUS_CHAPTER_SHOWN =
  "return document.querySelector(\"a[aria-label^='Previous chapter']\") !== null;";
const SKIP_READER_GUIDES = `for (const key of ["leftToRight", "rightToLeft", "strip", "zones.edges", "zones.lShape", "zones.kindle", "zones.sides"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}
return true;`;
const READ_LAYOUT = `const box = (selector) => {
  const element = document.querySelector(selector);
  if (element === null || element.getClientRects().length === 0) { return null; }
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};
const slider = box("[role=slider][aria-label=Page]");
const previousLink = document.querySelector("a[aria-label^='Previous chapter']");
const previous = box("a[aria-label^='Previous chapter']");
if (!slider || !previous || previousLink === null) { return null; }
return {
  slider,
  previous,
  previousBook: new URL(previousLink.href).pathname,
  scale: devicePixelRatio,
};`;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface BarLayout {
  readonly slider: Box;
  readonly previous: Box;
  readonly previousBook: string;
  readonly scale: number;
}

interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

describeOnEmulator("The reader's page slider on a phone", (appSession) => {
  let webViewOrigin: ScreenPoint = { x: 0, y: 0 };

  function onScreen(x: number, y: number, { scale }: BarLayout): ScreenPoint {
    return {
      x: Math.round(webViewOrigin.x + x * scale),
      y: Math.round(webViewOrigin.y + y * scale),
    };
  }

  async function barLayout(): Promise<BarLayout> {
    return appSession().pollOnPage(
      async () => {
        const found = await appSession().run(READ_LAYOUT);
        return found === null ? undefined : (found as BarLayout);
      },
      CONTROLS_TIMEOUT_MS,
      "the reader's page slider and previous chapter shown",
    );
  }

  async function pressBack(): Promise<void> {
    await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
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
    const first = await appSession().run(BOOK_SHOWN);
    await (await appSession().waitFor(NEXT_CHAPTER)).click();
    await appSession().waitUntil(
      `return location.pathname !== ${JSON.stringify(first)};`,
      "the second book open",
    );
    await appSession().waitUntil(
      PREVIOUS_CHAPTER_SHOWN,
      "a way to the previous chapter",
    );
  });

  afterEach(async () => {
    if ((await appSession().run(IN_THE_READER)) === true) {
      await pressBack();
      await appSession().waitUntil(OUT_OF_THE_READER, "out of the reader");
    }
  });

  test("opens the previous chapter on a tap straight after a flick along the slider", async () => {
    const bar = await barLayout();
    const middle = bar.slider.y + bar.slider.height / 2;
    const from = onScreen(bar.slider.x + 2, middle, bar);
    const to = onScreen(bar.slider.x + bar.slider.width - 2, middle, bar);
    const previous = onScreen(
      bar.previous.x + bar.previous.width / 2,
      bar.previous.y + bar.previous.height / 2,
      bar,
    );

    await appSession().inNativeContext(() =>
      appSession().perform([
        finger([
          { type: "pointerMove", duration: 0, ...from },
          { type: "pointerDown", button: 0 },
          { type: "pointerMove", duration: FLICK_MS, ...to },
          { type: "pointerUp", button: 0 },
          { type: "pause", duration: TAP_AFTER_FLICK_MS },
          { type: "pointerMove", duration: 0, ...previous },
          { type: "pointerDown", button: 0 },
          { type: "pause", duration: TAP_HOLD_MS },
          { type: "pointerUp", button: 0 },
        ]),
      ]),
    );

    await appSession().waitUntil(
      `return location.pathname === ${JSON.stringify(bar.previousBook)};`,
      "the previous chapter opened",
      CONTROLS_TIMEOUT_MS,
    );
    expect(await appSession().run(BOOK_SHOWN)).toBe(bar.previousBook);
  });
});
