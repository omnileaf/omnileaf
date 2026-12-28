import { afterAll, afterEach, beforeAll, expect, test } from "vitest";

import { androidSetting } from "./android-settings.ts";
import { clickWhenShown, describeOnEmulator } from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { finger } from "./finger.ts";
import { appVibrations } from "./haptics.ts";
import { pageShownScript } from "./page-shown.ts";
import {
  FIRST_SERIES_COVER,
  ON_THE_BOOK,
  showTheBooks,
} from "./sample-book.ts";
import { type Locator, xpath } from "./webdriver.ts";

const BACK_KEY = 4;
const TAP_MS = 60;
/** A finger stays down until the app answers it; a busy emulator can take over a second to draw the frame under it. */
const HOLD_MS = 4_000;
const DRAG_MS = 400;
const VIBRATION_TIMEOUT_MS = 10_000;
const QUIET_AFTER_MS = 1_000;
const HAPTICS_OFF = "0";
const HAPTICS_ON = "1";

const WEB_VIEW = xpath("//android.webkit.WebView");
const SKIP_READING_ORDER = xpath(
  "//main//button[normalize-space()='Skip reading order']",
);
const READING_ORDER_ANSWERED = `return ![...document.querySelectorAll("main button")].some((button) => button.textContent.trim() === "Skip reading order");`;
const REVEAL = xpath("//button[@aria-label='Show the controls']");
const SKIP_READER_GUIDES = `for (const key of ["leftToRight", "rightToLeft", "strip", "zones.edges", "zones.lShape", "zones.kindle", "zones.sides"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}`;
const SELECTING =
  "return document.querySelector('[data-pickable-link][role=checkbox][aria-checked=true]') !== null;";
const NOT_SELECTING =
  "return document.querySelector('[data-pickable-link][role=checkbox]') === null;";
const FIRST_COVER = "[data-pickable-link]";
const BOOKMARK = "main > header button[aria-label='Bookmark this page']";
const SETTINGS = "button[aria-label='Reading settings']";
const GRIP = "[role=dialog] [data-sheet-handle]";
const OUT_OF_THE_BOOK = "return !location.pathname.startsWith('/read/');";

const hapticFeedback = androidSetting("system", "haptic_feedback_enabled");

interface Point {
  readonly x: number;
  readonly y: number;
}

function bookmarked(isOn: boolean): string {
  return `return document.querySelector(${JSON.stringify(BOOKMARK)})?.getAttribute("aria-pressed") === "${String(isOn)}";`;
}

function middleOf(selector: string): string {
  return `const element = document.querySelector(${JSON.stringify(selector)});
if (element === null || element.getAnimations({ subtree: true }).some(({ playState }) => playState === "running")) { return null; }
const { x, y, width, height } = element.getBoundingClientRect();
const middle = { x: x + width / 2, y: y + height / 2 };
return element.contains(document.elementFromPoint(middle.x, middle.y))
  ? { x: middle.x * devicePixelRatio, y: middle.y * devicePixelRatio }
  : null;`;
}

describeOnEmulator("touch feedback on a phone", (appSession) => {
  let origin: Point = { x: 0, y: 0 };
  let settingBefore: string | undefined;

  useSampleLibraryFromFiles(appSession);

  beforeAll(async () => {
    settingBefore = await hapticFeedback.read();
    await hapticFeedback.put(HAPTICS_ON);
    await appSession().run(SKIP_READER_GUIDES);
    await clickWhenShown(appSession(), SKIP_READING_ORDER);
    await appSession().waitUntil(
      READING_ORDER_ANSWERED,
      "the new folder's reading order skipped",
    );
    origin = await appSession().inNativeContext(async () =>
      (await appSession().waitFor(WEB_VIEW)).rect(),
    );
  });

  afterEach(async () => {
    await hapticFeedback.put(HAPTICS_ON);
    if ((await appSession().run(ON_THE_BOOK)) === true) {
      await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
      await appSession().waitUntil(OUT_OF_THE_BOOK, "out of the book");
    }
  });

  afterAll(async () => {
    if (settingBefore !== undefined) {
      await hapticFeedback.restore(settingBefore);
    }
  });

  async function placeOf(selector: string): Promise<Point> {
    let previous: string | undefined;
    const still = await appSession().pollOnPage(
      async () => {
        const found = await appSession().run(middleOf(selector));
        const place = JSON.stringify(found);
        const isStill = found !== null && place === previous;
        previous = place;
        return isStill ? (found as Point) : undefined;
      },
      10_000,
      `${selector} uncovered and at rest`,
    );
    return {
      x: Math.round(origin.x + still.x),
      y: Math.round(origin.y + still.y),
    };
  }

  async function touch(at: Point, heldMs = TAP_MS, to = at): Promise<void> {
    await appSession().inNativeContext(() =>
      appSession().perform([
        finger([
          { type: "pointerMove", duration: 0, ...at },
          { type: "pointerDown", button: 0 },
          to === at
            ? { type: "pause", duration: heldMs }
            : { type: "pointerMove", duration: heldMs, ...to },
          { type: "pointerUp", button: 0 },
        ]),
      ]),
    );
  }

  async function vibrationsDuring(
    expected: number,
    act: () => Promise<void>,
  ): Promise<number> {
    const before = new Set(await appVibrations());
    const newCount = async () =>
      (await appVibrations()).filter((one) => !before.has(one)).length;
    await act();
    await expect
      .poll(newCount, { timeout: VIBRATION_TIMEOUT_MS })
      .toBeGreaterThanOrEqual(expected);
    await new Promise((resolve) => {
      setTimeout(resolve, QUIET_AFTER_MS);
    });
    return newCount();
  }

  async function reveal(): Promise<void> {
    const hidden: Locator = REVEAL;
    await (await appSession().findWithin(hidden, 0))?.click();
  }

  async function openVolume(volume: number): Promise<void> {
    await clickWhenShown(appSession(), FIRST_SERIES_COVER);
    await showTheBooks(appSession());
    await clickWhenShown(
      appSession(),
      xpath(
        `//ul[@aria-label='Volumes']/li[${String(volume)}]//a[starts-with(@href, '/read/')]`,
      ),
    );
    await appSession().waitUntil(pageShownScript(1), "the first page");
    await reveal();
  }

  async function toggleBookmark(isOn: boolean): Promise<void> {
    await touch(await placeOf(BOOKMARK));
    await appSession().waitUntil(bookmarked(isOn), "the bookmark changed");
  }

  test("vibrates once for a cover held to start selecting, and not for holding it again", async () => {
    const cover = await placeOf(FIRST_COVER);

    const started = await vibrationsDuring(1, async () => {
      await touch(cover, HOLD_MS);
      await appSession().waitUntil(SELECTING, "the series selected");
    });
    const heldAgain = await vibrationsDuring(0, () => touch(cover, HOLD_MS));
    await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
    await appSession().waitUntil(NOT_SELECTING, "selecting ended");

    expect({ started, heldAgain }).toEqual({ started: 1, heldAgain: 0 });
  });

  test("vibrates once for each bookmark change and never for a page turn", async () => {
    await openVolume(1);

    expect(await vibrationsDuring(1, () => toggleBookmark(true))).toBe(1);
    expect(await vibrationsDuring(1, () => toggleBookmark(false))).toBe(1);
    expect(
      await vibrationsDuring(0, async () => {
        await clickWhenShown(
          appSession(),
          xpath("//button[@aria-label='Next page']"),
        );
        await appSession().waitUntil(pageShownScript(2), "the second page");
      }),
    ).toBe(0);
  });

  test("vibrates once when reading settings are dragged to another height", async () => {
    await openVolume(2);
    await touch(await placeOf(SETTINGS));
    const grip = await placeOf(GRIP);

    const count = await vibrationsDuring(1, () =>
      touch(grip, DRAG_MS, { x: grip.x, y: Math.round(grip.y * 0.6) }),
    );
    await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });

    expect(count).toBe(1);
  });

  test("stays still while the phone's touch feedback is off", async () => {
    await openVolume(3);
    await hapticFeedback.put(HAPTICS_OFF);

    expect(await vibrationsDuring(0, () => toggleBookmark(true))).toBe(0);
    expect(await vibrationsDuring(0, () => toggleBookmark(false))).toBe(0);
  });
});
