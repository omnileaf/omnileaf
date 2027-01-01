import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";

import {
  clickWhenShown,
  describeOnEmulator,
  mainNavigationLink,
  openLibraryPage,
  shownPage,
} from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { spreadTwoFingers, tapThePage } from "./page-touches.ts";
import { FIRST_SERIES_COVER } from "./sample-book.ts";
import { xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 180_000;
const BACK_KEY = 4;
const FIRST_BOOK = xpath("(//main//a[starts-with(@href, '/read/')])[1]");
const SHOW_CONTROLS = xpath("//button[@aria-label='Show the controls']");
const READING_SETTINGS = xpath("//button[@aria-label='Reading settings']");
const SCALE = "return visualViewport.scale;";
const IS_LARGER = "return visualViewport.scale > 1.5;";
const IS_AT_ITS_OWN_SIZE = "return visualViewport.scale === 1;";
const IN_THE_STRIP = `return [...document.querySelectorAll("[data-strip] img")].some((page) => page.complete && page.naturalWidth > 0);`;
const OUT_OF_THE_READER = "return !location.pathname.startsWith('/read/');";
const SHEET_SHOWN = "return document.querySelector('[role=dialog]') !== null;";
const SHEET_GONE = "return document.querySelector('[role=dialog]') === null;";
const SEEN = `for (const key of ["leftToRight", "rightToLeft", "strip"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}
return true;`;
const readAsAStrip = `const series = location.pathname.split("/").pop();
localStorage.setItem("omnileaf.readingDirection." + series, "longStrip");
return series;`;

describeOnEmulator("Two fingers on a long strip", (appSession) => {
  async function pressBack(): Promise<void> {
    await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
  }

  useSampleLibraryFromFiles(appSession);

  beforeAll(async () => {
    await appSession().run(SEEN);
  });

  beforeEach(async () => {
    const session = appSession();
    await openLibraryPage(session);
    await clickWhenShown(session, FIRST_SERIES_COVER);
    await session.waitFor(FIRST_BOOK);
    await session.run(readAsAStrip);
    await clickWhenShown(session, FIRST_BOOK);
    await session.waitUntil(IN_THE_STRIP, "the first page of the strip drawn");
  });

  afterEach(async () => {
    if ((await appSession().run(OUT_OF_THE_READER)) !== true) {
      await pressBack();
      await appSession().waitUntil(OUT_OF_THE_READER, "out of the reader");
    }
  });

  test(
    "make its pages larger until a double tap fits them",
    async () => {
      const session = appSession();
      await spreadTwoFingers(session);
      await session.waitUntil(IS_LARGER, "the strip made larger");

      await tapThePage(session, 2);

      await session.waitUntil(IS_AT_ITS_OWN_SIZE, "the strip fitted");
      await spreadTwoFingers(session);
      expect(Number(await session.run(SCALE))).toBeGreaterThan(1.5);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "leave the controls and Reading settings at their own size",
    async () => {
      const session = appSession();
      await session.waitFor(SHOW_CONTROLS);
      await spreadTwoFingers(session);
      await session.waitUntil(IS_LARGER, "the strip made larger");

      await tapThePage(session);
      await clickWhenShown(session, READING_SETTINGS);
      await session.waitUntil(SHEET_SHOWN, "Reading settings");
      await session.waitUntil(IS_AT_ITS_OWN_SIZE, "the screen at its own size");
      await spreadTwoFingers(session, { across: 0.5, down: 0.75 });

      expect(await session.run(SCALE)).toBe(1);

      await pressBack();
      await session.waitUntil(SHEET_GONE, "Reading settings closed");
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "leave the rest of the app at its own size, also after a strip closed larger",
    async () => {
      const session = appSession();
      await spreadTwoFingers(session);
      await session.waitUntil(IS_LARGER, "the strip made larger");

      await pressBack();
      await session.waitUntil(OUT_OF_THE_READER, "out of the reader");
      await session.waitUntil(IS_AT_ITS_OWN_SIZE, "the screen at its own size");
      await spreadTwoFingers(session);
      expect(await session.run(SCALE)).toBe(1);

      await openLibraryPage(session);
      await session.waitFor(FIRST_SERIES_COVER);
      await spreadTwoFingers(session);
      expect(await session.run(SCALE)).toBe(1);

      await clickWhenShown(session, mainNavigationLink("Settings"));
      await shownPage(session, "Settings");
      await spreadTwoFingers(session);
      expect(await session.run(SCALE)).toBe(1);
    },
    TEST_TIMEOUT_MS,
  );
});
