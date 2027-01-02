import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";

import {
  clickWhenShown,
  describeOnEmulator,
  openLibraryPage,
} from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { swipeAcross } from "./page-touches.ts";
import { FIRST_SERIES_COVER } from "./sample-book.ts";
import { xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 120_000;
const TURN_TIMEOUT_MS = 5_000;
const BACK_KEY = 4;
const NEAR_LEFT = 0.2;
const NEAR_RIGHT = 0.8;
const FIRST_BOOK = xpath("(//main//a[starts-with(@href, '/read/')])[1]");
const OUT_OF_THE_READER = "return !location.pathname.startsWith('/read/');";
const SEEN = `for (const key of ["leftToRight", "rightToLeft"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}
return true;`;

const SHOWN_PAGE = `return document.querySelector("[data-shown-page]").getAttribute("data-shown-page");`;

const OFF = { isOn: false, brightness: 97, warmth: 0 };
const ON = { isOn: true, brightness: 97, warmth: 0 };
const DIMMED_AND_WARM = { isOn: true, brightness: 50, warmth: 20 };

type Direction = "leftToRight" | "rightToLeft";

interface Reading {
  readonly light: typeof OFF;
  readonly direction?: Direction;
  readonly layout?: "one" | "two";
}

function readWith({
  light,
  direction = "leftToRight",
  layout = "one",
}: Reading): string {
  return `const series = location.pathname.split("/").pop();
localStorage.setItem("omnileaf.readingDirection." + series, ${JSON.stringify(direction)});
localStorage.setItem("omnileaf.readerSettings.all", ${JSON.stringify(JSON.stringify({ light, layout }))});
return series;`;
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

  test(
    "turns two pages side by side",
    async () => {
      await open({ light: DIMMED_AND_WARM, layout: "two" });

      await swipeAcross(appSession(), NEAR_RIGHT, NEAR_LEFT);
      await shows(2);
      await swipeAcross(appSession(), NEAR_RIGHT, NEAR_LEFT);
      await shows(4);
      await swipeAcross(appSession(), NEAR_LEFT, NEAR_RIGHT);
      await shows(2);
      await swipeAcross(appSession(), NEAR_LEFT, NEAR_RIGHT);
      await shows(1);
    },
    TEST_TIMEOUT_MS,
  );
});
