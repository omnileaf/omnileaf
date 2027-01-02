import { rm } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, beforeAll, expect, test } from "vitest";

import { callCommand } from "./app-command.ts";
import { openLibraryPage, useAppSession } from "./app-session.ts";
import {
  copyNewBookInto,
  onMyIphoneOmnileaf,
  relaunchOnSimulator,
} from "./ios-app-data.ts";
import { scrollToAndTapWithFinger } from "./ios-finger-tap.ts";
import { skipReaderGuides, tapReaderControl } from "./ios-reader.ts";
import {
  pollUntil,
  type Session,
  untilScriptAnswers,
  xpath,
} from "./webdriver.ts";

const SCAN_TIMEOUT_MS = 60_000;
const SYSTEM_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 180_000;

const SERIES = "Turned Series";
const SERIES_TITLE = xpath(`//main//*[normalize-space()='${SERIES}']`);
const FIRST_BOOK = xpath("//ul[@aria-label='Books']//a");
const CONTROLS_TAB = xpath("//*[@role='tab'][normalize-space()='Controls']");
const READING_SETTINGS = `document.querySelector("button[aria-label='Reading settings']")`;
const ORIENTATION = `document.querySelector("[data-reader-orientation] [role=combobox]")`;
const orientationNamed = (name: string): string =>
  `[...document.querySelectorAll("[role=option]")].find((option) => option.textContent.trim() === "${name}")`;

const LEAVE_THE_READER = `const isReading = location.pathname.startsWith("/read/");
if (isReading) { history.back(); }
return !isReading;`;
const ON_A_SERIES_PAGE = "return location.pathname.startsWith('/series/');";
const PAGE_DRAWN = `return [...document.querySelectorAll("main img[alt='Page 1']")].some((page) => page.complete && page.naturalWidth > 0);`;

/** Every size the page can tell its height by, since WebKit can keep some of them as they were before a turn. */
const SIZES = `return {
  width: innerWidth,
  heights: [innerHeight, visualViewport.height, document.documentElement.clientHeight],
};`;

async function expectTurned(
  what: string,
  way: "upright" | "sideways",
): Promise<void> {
  const sides = await appSession().run("return [screen.width, screen.height];");
  const [short, long] = (sides as number[]).toSorted((a, b) => a - b);
  const [width, height] = way === "upright" ? [short, long] : [long, short];
  await expect
    .poll(() => untilScriptAnswers(() => appSession().run(SIZES)), {
      timeout: SYSTEM_TIMEOUT_MS,
      message: `${what} ${way} over the whole screen`,
    })
    .toEqual({ width, heights: [height, height, height] });
}

async function expectUpright(what: string): Promise<void> {
  await expectTurned(what, "upright");
}

async function expectSideways(what: string): Promise<void> {
  await expectTurned(what, "sideways");
}

async function leaveTheReader(session: Session): Promise<void> {
  await pollUntil(
    async () =>
      (await untilScriptAnswers(() => session.run(LEAVE_THE_READER))) === true
        ? true
        : undefined,
    SYSTEM_TIMEOUT_MS,
    "out of the reader",
  );
}

const appSession = useAppSession(async (session) => {
  try {
    await leaveTheReader(session);
  } finally {
    await session.turnDevice("PORTRAIT");
  }
});

beforeAll(async () => {
  const home = await onMyIphoneOmnileaf();
  await rm(join(home, SERIES), { recursive: true, force: true });
  await copyNewBookInto(home, SERIES);
  await appSession().relaunchApp(relaunchOnSimulator);
  await skipReaderGuides(appSession());
});

afterAll(async () => {
  await rm(join(await onMyIphoneOmnileaf(), SERIES), {
    recursive: true,
    force: true,
  });
});

async function openTheSeries(): Promise<void> {
  await openLibraryPage(appSession());
  await (await appSession().waitFor(SERIES_TITLE, SCAN_TIMEOUT_MS)).click();
  await appSession().waitUntil(ON_A_SERIES_PAGE, "the series page");
}

async function openTheBook(): Promise<void> {
  await (await appSession().waitFor(FIRST_BOOK)).click();
  await appSession().waitUntil(PAGE_DRAWN, "the first page drawn");
}

async function chooseOrientation(name: string): Promise<void> {
  expect(
    await callCommand<boolean>(appSession(), "screen_orientation_supported"),
    "the app can hold the screen",
  ).toBe(true);
  await tapReaderControl(
    appSession(),
    READING_SETTINGS,
    CONTROLS_TAB,
    "Reading settings",
  );
  await (await appSession().waitFor(CONTROLS_TAB)).click();
  await scrollToAndTapWithFinger(
    appSession(),
    ORIENTATION,
    "the Orientation row",
  );
  await scrollToAndTapWithFinger(appSession(), orientationNamed(name), name);
}

test(
  "turns with the device in the reader, and keeps every other page upright",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await openTheSeries();
    await appSession().turnDevice("LANDSCAPE");
    await expectUpright("the series page");

    await openTheBook();
    await expectSideways("the book");

    await appSession().turnDevice("PORTRAIT");
    await expectUpright("the book");
    await appSession().turnDevice("LANDSCAPE");
    await expectSideways("the book again");

    await leaveTheReader(appSession());
    await expectUpright("the series page after the book");
  },
);

test(
  "holds the book sideways on an upright phone until it is left",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await openTheSeries();
    await openTheBook();
    await expectUpright("the book");

    await chooseOrientation("Landscape");
    await expectSideways("the book");

    await leaveTheReader(appSession());
    await expectUpright("the series page after the book");
  },
);

test(
  "holds the book upright on a phone that lies on its side",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await openTheSeries();
    await openTheBook();
    await chooseOrientation("Portrait");

    await appSession().turnDevice("LANDSCAPE");

    await expectUpright("the book");
  },
);
