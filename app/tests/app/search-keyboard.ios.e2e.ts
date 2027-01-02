import { rm } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, beforeAll, expect, test } from "vitest";

import { openLibraryPage, useAppSession } from "./app-session.ts";
import {
  copyNewBookInto,
  onMyIphoneOmnileaf,
  relaunchOnSimulator,
} from "./ios-app-data.ts";
import { tapWithFinger } from "./ios-finger-tap.ts";
import {
  furthestThePageMoved,
  putTheKeyboardAway,
  watchThePageMove,
} from "./ios-keyboard.ts";
import { xpath } from "./webdriver.ts";

const SCAN_TIMEOUT_MS = 60_000;
const SYSTEM_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 120_000;

const SERIES = ["Typed Lantern", "Typed Harbour"] as const;
const LAST_SERIES_TITLE = xpath(`//main//*[normalize-space()='${SERIES[1]}']`);
const SEARCH = `document.querySelector("a[href='/search']")`;
const SEARCH_FIELD = `document.querySelector("input[type='search']")`;

/** What is wrong with the page while the keyboard is open, for the field and for each of `parts`. */
function faultsOverTheKeyboard(parts: string): string {
  return `const field = document.activeElement.parentElement.getBoundingClientRect();
const faults = [];
if (visualViewport.height > screen.height - 200) { faults.push("no keyboard is open"); }
if (visualViewport.offsetTop !== 0) { faults.push("the page is " + visualViewport.offsetTop + " px up"); }
const gap = visualViewport.height - field.bottom;
if (Math.abs(gap - 12) >= 1) { faults.push("the field is " + gap + " px over the keyboard"); }
for (const [name, part] of Object.entries(${parts})) {
  const box = part?.getBoundingClientRect();
  if (!box || box.height === 0) { faults.push(name + " is missing"); }
  else if (box.top < 0 || box.bottom > field.top) { faults.push(name + " is out of sight, from " + box.top + " to " + box.bottom); }
}
return faults;`;
}

const PAGE_TITLE = `[...document.querySelectorAll("main p")].find((part) => part.textContent.trim() === "Library")`;
const FIRST_RESULT = `document.querySelector("main a[href^='/series/']")`;

const TITLE_TOP = `return ${PAGE_TITLE}?.getBoundingClientRect().top;`;

const appSession = useAppSession();

async function expectInSight(parts: string): Promise<void> {
  await expect
    .poll(() => appSession().run(faultsOverTheKeyboard(parts)), {
      timeout: SYSTEM_TIMEOUT_MS,
    })
    .toEqual([]);
}

async function removeTheSeries(): Promise<void> {
  const home = await onMyIphoneOmnileaf();
  for (const series of SERIES) {
    await rm(join(home, series), { recursive: true, force: true });
  }
}

beforeAll(async () => {
  await removeTheSeries();
  for (const series of SERIES) {
    await copyNewBookInto(await onMyIphoneOmnileaf(), series);
  }
  await appSession().relaunchApp(relaunchOnSimulator);
});

afterAll(removeTheSeries);

test(
  "keeps the title and the first result on the screen while the keyboard is open",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await openLibraryPage(appSession());
    await appSession().waitFor(LAST_SERIES_TITLE, SCAN_TIMEOUT_MS);
    await tapWithFinger(appSession(), SEARCH, "Search");
    await appSession().waitUntil(
      `return ${SEARCH_FIELD} !== null;`,
      "the search field",
    );
    await appSession().waitUntil(
      `return ${PAGE_TITLE} !== undefined;`,
      "the page's title",
    );
    const titleTop = await appSession().run(TITLE_TOP);
    await watchThePageMove(appSession());

    await tapWithFinger(appSession(), SEARCH_FIELD, "the search field");
    await expectInSight(`{ title: ${PAGE_TITLE} }`);

    await appSession().typeOnScreen("typed");
    await expectInSight(
      `{ title: ${PAGE_TITLE}, "the first result": ${FIRST_RESULT} }`,
    );

    await putTheKeyboardAway(appSession());
    await expect
      .poll(() => appSession().run(TITLE_TOP), { timeout: SYSTEM_TIMEOUT_MS })
      .toBe(titleTop);
    expect(await furthestThePageMoved(appSession())).toBe(0);
  },
);
