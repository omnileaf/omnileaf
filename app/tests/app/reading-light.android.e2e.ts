import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";

import { EXPANDED_QUERY } from "#lib/page/breakpoints.ts";

import {
  clickWhenShown,
  describeOnEmulator,
  openLibraryPage,
} from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { isRecord } from "./json.ts";
import { dragOnThePage, swipeAcross } from "./page-touches.ts";
import { FIRST_SERIES_COVER } from "./sample-book.ts";
import { turnByHand, turnedTo } from "./turned-phone.ts";
import { xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 120_000;
const TURN_TIMEOUT_MS = 5_000;
const BACK_KEY = 4;
const NEAR_LEFT = 0.2;
const NEAR_RIGHT = 0.8;
const PAGE_RIGHT = 0.5;
const FIRST_BOOK = xpath("(//main//a[starts-with(@href, '/read/')])[1]");
const OUT_OF_THE_READER = "return !location.pathname.startsWith('/read/');";
const SEEN = `for (const key of ["leftToRight", "rightToLeft"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}
return true;`;

const SHOWN_PAGE = `return document.querySelector("[data-shown-page]").getAttribute("data-shown-page");`;

const READING_SETTINGS = xpath(
  "//button[@aria-label='Reading settings'][not(@disabled)]",
);
const SETTINGS = `document.querySelector("[data-reader-settings]")`;
const SETTINGS_OPEN = `return ${SETTINGS} !== null;`;
const SETTINGS_GONE = `return ${SETTINGS} === null;`;
const BESIDE_THE_PAGE = `return ${SETTINGS}?.closest("aside") != null;`;
const IS_WIDE = `return matchMedia(${JSON.stringify(EXPANDED_QUERY)}).matches;`;
const SETTINGS_SCROLLED = `return ${SETTINGS}.scrollTop > 20;`;
const SETTINGS_AT_THEIR_START = `const list = ${SETTINGS};
list.scrollTop = 0;
const { left, top, width, height } = list.getBoundingClientRect();
return { across: (left + width / 2) / innerWidth, top: (top + height * 0.2) / innerHeight, bottom: (top + height * 0.8) / innerHeight };`;

const OFF = { isOn: false, brightness: 97, warmth: 0 };
const ON = { isOn: true, brightness: 97, warmth: 0 };
const DIMMED_AND_WARM = { isOn: true, brightness: 50, warmth: 20 };

type Direction = "leftToRight" | "rightToLeft";

interface Reading {
  readonly light: typeof OFF;
  readonly direction?: Direction;
}

function readWith({ light, direction = "leftToRight" }: Reading): string {
  return `const series = location.pathname.split("/").pop();
localStorage.setItem("omnileaf.readingDirection." + series, ${JSON.stringify(direction)});
localStorage.setItem("omnileaf.readerSettings.all", ${JSON.stringify(JSON.stringify({ light, layout: "one" }))});
return series;`;
}

interface ListPlace {
  readonly across: number;
  readonly top: number;
  readonly bottom: number;
}

function listPlace(found: unknown): ListPlace {
  if (
    isRecord(found) &&
    typeof found.across === "number" &&
    typeof found.top === "number" &&
    typeof found.bottom === "number"
  ) {
    return {
      across: found.across,
      top: found.top,
      bottom: found.bottom,
    };
  }
  throw new Error("the settings have no place on the screen");
}

function showsPage(page: number): string {
  return `return document.querySelector("[data-shown-page='${String(page)}'] img[data-decoded]") !== null;`;
}

describeOnEmulator("A swipe over the reading light", (appSession) => {
  useSampleLibraryFromFiles(appSession);

  beforeAll(async () => {
    await appSession().run(SEEN);
  });

  beforeEach(async () => {
    await openLibraryPage(appSession());
    await clickWhenShown(appSession(), FIRST_SERIES_COVER);
    await appSession().waitFor(FIRST_BOOK);
  });

  afterEach(async () => {
    if ((await appSession().run(SETTINGS_OPEN)) === true) {
      await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
      await appSession().waitUntil(SETTINGS_GONE, "Reading settings closed");
    }
    await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
    await appSession().waitUntil(OUT_OF_THE_READER, "out of the reader");
  });

  /** Each test ends on the page it began on, since a book opens where it was left. */
  async function open(reading: Reading): Promise<void> {
    await appSession().run(readWith(reading));
    await clickWhenShown(appSession(), FIRST_BOOK);
    await shows(1);
  }

  async function shows(page: number): Promise<void> {
    await appSession().waitUntil(
      showsPage(page),
      `page ${String(page)}`,
      TURN_TIMEOUT_MS,
    );
    expect(await appSession().run(SHOWN_PAGE)).toBe(String(page));
  }

  describe.each([
    ["off", OFF],
    ["on", ON],
    ["dimmed and warm", DIMMED_AND_WARM],
  ])("%s", (_name, light) => {
    test(
      "turns the page each time",
      async () => {
        await open({ light });

        await swipeAcross(appSession(), NEAR_RIGHT, NEAR_LEFT);
        await shows(2);
        await swipeAcross(appSession(), NEAR_RIGHT, NEAR_LEFT);
        await shows(3);
        await swipeAcross(appSession(), NEAR_LEFT, NEAR_RIGHT);
        await shows(2);
        await swipeAcross(appSession(), NEAR_LEFT, NEAR_RIGHT);
        await shows(1);
      },
      TEST_TIMEOUT_MS,
    );
  });

  test(
    "turns the page of a book read from right to left",
    async () => {
      await open({ light: DIMMED_AND_WARM, direction: "rightToLeft" });

      await swipeAcross(appSession(), NEAR_LEFT, NEAR_RIGHT);
      await shows(2);
      await swipeAcross(appSession(), NEAR_RIGHT, NEAR_LEFT);
      await shows(1);
    },
    TEST_TIMEOUT_MS,
  );

  async function scrollTheSettings(): Promise<void> {
    const list = listPlace(await appSession().run(SETTINGS_AT_THEIR_START));
    await dragOnThePage(
      appSession(),
      { across: list.across, down: list.bottom },
      { across: list.across, down: list.top },
    );
    await appSession().waitUntil(SETTINGS_SCROLLED, "the settings scrolled");
  }

  test(
    "leaves the settings beside the page free to scroll",
    async (context) => {
      await open({ light: OFF });
      await clickWhenShown(appSession(), READING_SETTINGS);
      await appSession().waitUntil(SETTINGS_OPEN, "Reading settings open");
      const turnTo = await turnByHand();
      await turnTo("sideways");
      await appSession().waitUntil(turnedTo("sideways"), "the page sideways");
      context.skip(
        (await appSession().run(IS_WIDE)) !== true,
        "the settings cover the page of a phone this small",
      );
      await appSession().waitUntil(BESIDE_THE_PAGE, "the settings beside it");
      await scrollTheSettings();

      await swipeAcross(appSession(), PAGE_RIGHT, NEAR_LEFT);
      await shows(2);
      await scrollTheSettings();

      await swipeAcross(appSession(), NEAR_LEFT, PAGE_RIGHT);
      await shows(1);
      await scrollTheSettings();
    },
    TEST_TIMEOUT_MS,
  );
});
