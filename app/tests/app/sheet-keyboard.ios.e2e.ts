import { rm } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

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
  waitForTheKeyboard,
  watchThePageMove,
} from "./ios-keyboard.ts";
import { type Session, xpath } from "./webdriver.ts";

const SCAN_TIMEOUT_MS = 60_000;
const SYSTEM_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 180_000;
const DRAG = {
  pressDuration: 0,
  holdDuration: 0,
  velocity: 600,
  fromX: 200,
  fromY: 420,
  toX: 200,
  toY: 220,
};

const SERIES = "Typed Anchor";
const SHEET = `[...document.querySelectorAll("[role=dialog]")].at(-1)`;
const button = (name: string): string =>
  `[...document.querySelectorAll("button, [role=button], [role=menuitem]")].find((one) => (one.ariaLabel ?? one.textContent).trim().startsWith("${name}"))`;
const labelled = (name: string): string =>
  `[...document.querySelectorAll("input, textarea")].find((one) => one.ariaLabel === "${name}" || [...(one.labels ?? [])].some((label) => label.textContent.trim().startsWith("${name}")))`;

const BAR = `["Close", "Save"].map((name) => {
  const { top, bottom } = [...${SHEET}.querySelectorAll("button")].find((one) => (one.ariaLabel ?? one.textContent).trim() === name).getBoundingClientRect();
  return [name, top, bottom];
})`;

/** What is wrong with the sheet while one types in it. */
const FAULTS = `const field = document.activeElement.getBoundingClientRect();
const bar = ${BAR};
const faults = [];
if (visualViewport.offsetTop !== 0) { faults.push("the page is " + visualViewport.offsetTop + " px up"); }
for (const [name, top, bottom] of bar) {
  if (top < 0 || bottom > visualViewport.height) { faults.push(name + " is out of sight, from " + top + " to " + bottom); }
}
if (field.top < bar[0][2]) { faults.push("the field is under the bar, from " + field.top); }
if (field.bottom > visualViewport.height) { faults.push("the field is under the keyboard, down to " + field.bottom); }
return faults;`;

async function leaveTheSheet(session: Session): Promise<void> {
  await session.relaunchApp(relaunchOnSimulator);
  await session.pollOnPage(
    async () =>
      (await session.run(
        `if (location.pathname !== "/") { history.back(); } return location.pathname === "/";`,
      )) === true
        ? true
        : undefined,
    SYSTEM_TIMEOUT_MS,
    "the library",
  );
}

const appSession = useAppSession(leaveTheSheet);

async function removeTheSeries(): Promise<void> {
  await rm(join(await onMyIphoneOmnileaf(), SERIES), {
    recursive: true,
    force: true,
  });
}

beforeAll(async () => {
  await removeTheSeries();
  await copyNewBookInto(await onMyIphoneOmnileaf(), SERIES);
  await appSession().relaunchApp(relaunchOnSimulator);
});

afterAll(removeTheSeries);

beforeEach(async () => {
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
  await tapWithFinger(appSession(), button("More for"), "More");
  await tapWithFinger(appSession(), button("Edit details"), "Edit details");
  await appSession().waitUntil(
    `return ${labelled("Title")} !== undefined;`,
    "the details",
  );
  await watchThePageMove(appSession());
});

async function expectNoFaults(): Promise<void> {
  await expect
    .poll(() => appSession().run(FAULTS), { timeout: SYSTEM_TIMEOUT_MS })
    .toEqual([]);
}

function bar(): Promise<unknown> {
  return appSession().run(`return ${BAR};`);
}

async function typeInTheSummary(): Promise<void> {
  await appSession().run(
    `${labelled("Summary")}.scrollIntoView({ block: "end" });`,
  );
  await tapWithFinger(appSession(), labelled("Summary"), "Summary");
  await waitForTheKeyboard(appSession());
}

test(
  "keeps Close and Save where they were while one adds a tag",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const before = await bar();

    await tapWithFinger(appSession(), button("Add a tag"), "Add a tag");
    await waitForTheKeyboard(appSession());
    await expectNoFaults();
    await appSession().typeOnScreen("harbour");
    await expectNoFaults();

    expect(await bar()).toEqual(before);
    expect(await furthestThePageMoved(appSession())).toBe(0);
  },
);

test(
  "keeps Close and Save, and each field in turn, in sight while one goes from one to another and drags",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const before = await bar();

    await typeInTheSummary();
    await expectNoFaults();
    await appSession().run(`${labelled("Title")}.focus();`);
    await expectNoFaults();
    await appSession().run(`${labelled("Summary")}.focus();`);
    await expectNoFaults();
    await appSession().runMobileCommand("dragFromToWithVelocity", DRAG);

    expect(await bar()).toEqual(before);
    expect(await furthestThePageMoved(appSession())).toBe(0);
  },
);

test(
  "gives the sheet its whole height back once the keyboard is away",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const height = `return ${SHEET}.clientHeight;`;
    const before = await appSession().run(height);

    await typeInTheSummary();
    await expectNoFaults();
    await putTheKeyboardAway(appSession());

    await expect
      .poll(() => appSession().run(height), { timeout: SYSTEM_TIMEOUT_MS })
      .toBe(before);
    expect(await furthestThePageMoved(appSession())).toBe(0);
  },
);
