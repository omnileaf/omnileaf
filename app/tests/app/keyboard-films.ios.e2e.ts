import { cp, rename, rm } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, beforeAll, expect, test } from "vitest";

import { capability } from "./app-under-test.ts";
import { runExplained } from "./explained-command.ts";
import {
  openLibraryPage,
  openLibrarySettings,
  useAppSession,
} from "./app-session.ts";
import {
  copyNewBookInto,
  onMyIphoneOmnileaf,
  ownDataFolder,
  relaunchIntoTheLibrary,
  relaunchOnSimulator,
  stopOnSimulator,
} from "./ios-app-data.ts";
import { tapWithFinger } from "./ios-finger-tap.ts";
import {
  furthestThePageMoved,
  putTheKeyboardAway,
  waitForTheKeyboard,
  watchThePageMove,
} from "./ios-keyboard.ts";
import { moveTwoFingers } from "./ios-pinch.ts";
import { skipReaderGuides, tapReaderControl } from "./ios-reader.ts";
import { recordsTheScreen } from "./screen-recording.ts";
import { delay, xpath } from "./webdriver.ts";

const SCAN_TIMEOUT_MS = 60_000;
const TEST_TIMEOUT_MS = 180_000;
const SETTLE_TIMEOUT_MS = 30_000;
const SHOWN_FOR_MS = 2000;
const SUMMARY_LINES = 60;
const ABOVE_THE_FOOT = 40;

const SERIES = "Filmed Series";
const CATEGORY = "Harbour";
const KEPT = ".kept";
const SHEET = `[...document.querySelectorAll("[role=dialog]")].at(-1)`;
const button = (name: string): string =>
  `[...document.querySelectorAll("button, a, [role=button], [role=menuitem]")].findLast((one) => (one.ariaLabel ?? one.textContent).trim() === "${name}")`;
const startsWith = (name: string): string =>
  `[...document.querySelectorAll("button, [role=button], [role=menuitem]")].find((one) => (one.ariaLabel ?? one.textContent).trim().startsWith("${name}"))`;
const FIRST_FIELD = `${SHEET}.querySelector("input")`;
const SUMMARY = `[...document.querySelectorAll("textarea")].find((one) => [...one.labels].some((label) => label.textContent.trim().startsWith("Summary")) || one.ariaLabel === "Summary")`;

const READING_SETTINGS = `document.querySelector("button[aria-label='Reading settings']")`;
const IN_READING_SETTINGS = xpath(
  "//*[@role='tab'][normalize-space()='Notes']",
);
const NOTE = `document.querySelector("[role=dialog] textarea")`;
const LONG_NOTE = "The keeper counts the evening boats. ".repeat(14).trim();
const LARGER_TEXT = "extra-extra-extra-large";
const SIMCTL_TIMEOUT_MS = 30_000;
const MOST_IN_ONE_FRAME = 100;
const MIDDLE = { x: 200, y: 430 };
const NEAR_THE_FAR_CORNER = { x: 280, y: 700 };
const IS_PINCHED = "return visualViewport.scale > 1.5;";
const PLACE =
  "return [visualViewport.pageLeft, visualViewport.pageTop, visualViewport.scale];";

const appSession = useAppSession(relaunchIntoTheLibrary);
recordsTheScreen("keyboard-films");

let hasKeptData = false;

beforeAll(async () => {
  await stopOnSimulator();
  const folder = await ownDataFolder();
  await cp(folder, `${folder}${KEPT}`, { recursive: true });
  hasKeptData = true;
  await copyNewBookInto(await onMyIphoneOmnileaf(), SERIES);
  await appSession().relaunchApp(relaunchOnSimulator);
  await skipReaderGuides(appSession());
});

afterAll(async () => {
  await rm(join(await onMyIphoneOmnileaf(), SERIES), {
    recursive: true,
    force: true,
  });
  if (!hasKeptData) {
    return;
  }
  await stopOnSimulator();
  const folder = await ownDataFolder();
  await rm(folder, { recursive: true, force: true });
  await rename(`${folder}${KEPT}`, folder);
  await relaunchOnSimulator();
});

async function press(element: string, name: string): Promise<void> {
  await appSession().waitUntil(
    `const found = ${element}; found?.scrollIntoView({ block: "center" }); return found !== undefined;`,
    name,
  );
  await delay(SHOWN_FOR_MS / 2);
  await tapWithFinger(appSession(), element, name);
}

async function openTheSeries(): Promise<void> {
  await openLibraryPage(appSession());
  await (
    await appSession().waitFor(
      xpath(`//main//*[normalize-space()='${SERIES}']`),
      SCAN_TIMEOUT_MS,
    )
  ).click();
  await appSession().waitUntil(
    "return location.pathname.startsWith('/series/');",
    "the series page",
  );
}

async function openTheBook(): Promise<void> {
  await openTheSeries();
  await (
    await appSession().waitFor(xpath("//ul[@aria-label='Books']//a"))
  ).click();
  await appSession().waitFor(xpath("//button[@aria-label='Next page']"));
}

async function openReadingSettings(): Promise<void> {
  await openTheBook();
  await tapReaderControl(
    appSession(),
    READING_SETTINGS,
    IN_READING_SETTINGS,
    "Reading settings",
  );
}

/** Notes the furthest the page moves from one frame to the next, as a jump is over before a film shows it. */
async function watchForJumps(): Promise<void> {
  await appSession().run(`window.furthestInOneFrame = 0;
let last = [visualViewport.pageLeft, visualViewport.pageTop];
const note = () => {
  const now = [visualViewport.pageLeft, visualViewport.pageTop];
  window.furthestInOneFrame = Math.max(window.furthestInOneFrame, Math.hypot(now[0] - last[0], now[1] - last[1]));
  last = now;
  requestAnimationFrame(note);
};
note();`);
}

async function openTheDetails(): Promise<void> {
  await openTheSeries();
  await tapWithFinger(appSession(), startsWith("More for"), "More");
  await press(startsWith("Edit details"), "Edit details");
  await appSession().waitUntil(
    `return ${SUMMARY} !== undefined;`,
    "the details",
  );
}

/** Types in the question that is open, and answers how far its box and its buttons are from where they should be. */
async function expectTheQuestionWhole(
  answers: readonly string[],
): Promise<void> {
  const width = `return ${SHEET}.getBoundingClientRect().width;`;
  await watchThePageMove(appSession());
  const before = await appSession().run(width);
  await tapWithFinger(appSession(), FIRST_FIELD, "the field");
  await waitForTheKeyboard(appSession());
  await appSession().typeOnScreen("harbour");
  await expect
    .poll(
      () =>
        appSession().run(`const rows = ${JSON.stringify(answers)}.map((name) =>
  [...${SHEET}.querySelectorAll("button")].find((one) => one.textContent.trim() === name).getBoundingClientRect());
return rows.every(({ top, bottom }) => top > 0 && bottom <= visualViewport.height);`),
      { timeout: SETTLE_TIMEOUT_MS },
    )
    .toBe(true);
  await delay(SHOWN_FOR_MS);
  expect(await appSession().run(width)).toBe(before);
  expect(await furthestThePageMoved(appSession())).toBe(0);
}

test(
  "films a preset being named in Reading settings",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await openReadingSettings();
    await press(button("Save preset"), "Save preset");
    await watchThePageMove(appSession());
    for (let time = 0; time < 2; time++) {
      await tapWithFinger(appSession(), FIRST_FIELD, "the preset's name");
      await waitForTheKeyboard(appSession());
      await delay(SHOWN_FOR_MS);
      await putTheKeyboardAway(appSession());
      await delay(SHOWN_FOR_MS);
    }
    expect(await furthestThePageMoved(appSession())).toBe(0);
  },
);

test("films a person being added", { timeout: TEST_TIMEOUT_MS }, async () => {
  await openTheDetails();
  await press(button("Add a person"), "Add a person");
  await appSession().waitUntil(
    `return ${FIRST_FIELD} !== null;`,
    "the question",
  );
  await delay(SHOWN_FOR_MS);
  await expectTheQuestionWhole(["Cancel", "Add"]);
});

test(
  "films a tap on the last line of a long summary",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await openTheDetails();
    await appSession().run(`const field = ${SUMMARY};
Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(field, Array.from({ length: ${String(SUMMARY_LINES)} }, (_, line) => "Line " + (line + 1)).join("\\n"));
field.dispatchEvent(new InputEvent("input", { bubbles: true }));`);
    await delay(SHOWN_FOR_MS);
    await appSession().run(
      `${SUMMARY}.scrollTop = ${SUMMARY}.scrollHeight; ${SUMMARY}.scrollIntoView({ block: "end" });`,
    );
    await delay(SHOWN_FOR_MS);
    await watchThePageMove(appSession());
    await appSession().runMobileCommand(
      "tap",
      (await appSession()
        .run(`const { left, bottom } = ${SUMMARY}.getBoundingClientRect();
return { x: left + 60, y: Math.min(bottom, innerHeight) - ${String(ABOVE_THE_FOOT)} };`)) as Record<
        string,
        unknown
      >,
    );
    await waitForTheKeyboard(appSession());
    await delay(SHOWN_FOR_MS);
    await appSession().typeOnScreen(" and more");
    await delay(SHOWN_FOR_MS);

    expect(
      await appSession().run(`return document.activeElement === ${SUMMARY};`),
    ).toBe(true);
    expect(await furthestThePageMoved(appSession())).toBe(0);
  },
);

test(
  "films a category being renamed",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await openLibrarySettings(appSession());
    await (
      await appSession().waitFor(
        xpath("//main//a[@href='/settings/library/tabs']"),
      )
    ).click();
    await press(button("New category"), "New category");
    await appSession().waitUntil(
      `return ${SHEET}?.querySelector("input") != null;`,
      "the new category",
    );
    await tapWithFinger(appSession(), FIRST_FIELD, "its name");
    await waitForTheKeyboard(appSession());
    await appSession().typeOnScreen(CATEGORY);
    await tapWithFinger(appSession(), button("Add"), "Add");
    await press(button(`More for ${CATEGORY}`), `More for ${CATEGORY}`);
    await tapWithFinger(appSession(), button("Rename"), "Rename");
    await appSession().waitUntil(
      `return ${SHEET}?.querySelector("input") != null;`,
      "the question",
    );
    await delay(SHOWN_FOR_MS);
    await expectTheQuestionWhole(["Cancel", "Rename"]);
  },
);

test(
  "films a page pinched below its own size",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await openTheBook();
    await watchForJumps();
    for (const apartAtLast of [200, 60]) {
      await moveTwoFingers(appSession(), MIDDLE, {
        apartAtFirst: 300,
        apartAtLast,
      });
      await delay(SHOWN_FOR_MS);
      await expect
        .poll(() => appSession().run(PLACE), { timeout: SETTLE_TIMEOUT_MS })
        .toEqual([0, 0, 1]);
    }
    expect(
      await appSession().run("return window.furthestInOneFrame;"),
    ).toBeLessThan(MOST_IN_ONE_FRAME);
  },
);

test(
  "films a page pinched further near its far corner",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await openTheBook();
    await moveTwoFingers(appSession(), NEAR_THE_FAR_CORNER, {
      apartAtFirst: 60,
      apartAtLast: 130,
    });
    await appSession().waitUntil(
      IS_PINCHED,
      "the page pinched to more than its size",
      SETTLE_TIMEOUT_MS,
    );
    for (let drags = 0; drags < 3; drags++) {
      await appSession().runMobileCommand("dragFromToWithVelocity", {
        pressDuration: 0,
        holdDuration: 0,
        velocity: 600,
        fromX: 330,
        fromY: 650,
        toX: 90,
        toY: 250,
      });
      await delay(SHOWN_FOR_MS / 2);
    }
    await delay(SHOWN_FOR_MS);
    await watchForJumps();
    for (const [apartAtFirst, apartAtLast] of [
      [80, 140],
      [140, 90],
    ] as const) {
      await moveTwoFingers(appSession(), NEAR_THE_FAR_CORNER, {
        apartAtFirst,
        apartAtLast,
      });
      await delay(SHOWN_FOR_MS);
    }
    expect(
      await appSession().run("return window.furthestInOneFrame;"),
    ).toBeLessThan(MOST_IN_ONE_FRAME);
    expect(
      await appSession()
        .run(`const { pageLeft, pageTop, width, height } = visualViewport;
const { clientWidth, clientHeight } = document.documentElement;
return pageLeft > -1 && pageTop > -1 && pageLeft + width < clientWidth + 1 && pageTop + height < clientHeight + 1;`),
    ).toBe(true);
  },
);

test(
  "films a long note in larger text as the keyboard opens",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const textSize = async (...chosen: readonly string[]): Promise<string> => {
      const shown = await runExplained(
        "xcrun",
        ["simctl", "ui", capability("appium:udid"), "content_size", ...chosen],
        { timeout: SIMCTL_TIMEOUT_MS },
      );
      return shown.trim();
    };
    const before = await textSize();
    await textSize(LARGER_TEXT);
    try {
      await openReadingSettings();
      await (await appSession().waitFor(IN_READING_SETTINGS)).click();
      await appSession().waitUntil(`return ${NOTE} !== null;`, "the note");
      await appSession().run(`const field = ${NOTE};
Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(field, ${JSON.stringify(LONG_NOTE)});
field.dispatchEvent(new InputEvent("input", { bubbles: true }));
field.scrollTop = field.scrollHeight;`);
      await delay(SHOWN_FOR_MS);
      await watchThePageMove(appSession());
      await tapWithFinger(appSession(), NOTE, "the note");
      await waitForTheKeyboard(appSession());
      await delay(SHOWN_FOR_MS);

      expect(
        await appSession()
          .run(`const { top, bottom } = ${NOTE}.getBoundingClientRect();
const tabs = document.querySelector("[role=dialog] [role=tablist]").getBoundingClientRect();
return { isTyping: document.activeElement === ${NOTE}, isUnderTheTabs: top < tabs.bottom, isUnderTheKeyboard: bottom > visualViewport.height };`),
      ).toEqual({
        isTyping: true,
        isUnderTheTabs: false,
        isUnderTheKeyboard: false,
      });
      expect(await furthestThePageMoved(appSession())).toBe(0);
      await appSession().typeOnScreen(" and more");
      await delay(SHOWN_FOR_MS);
    } finally {
      await textSize(before);
    }
  },
);
