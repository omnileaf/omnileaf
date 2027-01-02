import { rename, rm } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { openLibraryPage, useAppSession } from "./app-session.ts";
import { capability } from "./app-under-test.ts";
import { runExplained } from "./explained-command.ts";
import {
  copyNewBookInto,
  onMyIphoneOmnileaf,
  ownDataFolder,
  relaunchIntoTheLibrary,
  relaunchOnSimulator,
  stopOnSimulator,
} from "./ios-app-data.ts";
import { scrollToAndTapWithFinger, tapWithFinger } from "./ios-finger-tap.ts";
import { waitForTheKeyboard } from "./ios-keyboard.ts";
import { FINGERS_MOVE_MS, moveTwoFingers } from "./ios-pinch.ts";
import { screenshotOnSimulator } from "./ios-screenshot.ts";
import { skipReaderGuides, tapReaderControl } from "./ios-reader.ts";
import { keepTaps } from "./last-taps.ts";
import { picturesOfAHold } from "./pictures-of-a-hold.ts";
import { brightnessAt, isFootOfScreenDark } from "./status-bar.ts";
import { type Session, xpath } from "./webdriver.ts";

const SCAN_TIMEOUT_MS = 60_000;
const SIMCTL_TIMEOUT_MS = 30_000;
const SETTLE_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 180_000;
const MOST_DRAGS = 12;
const FINGER_POINTS_PER_SECOND = 600;

interface Drag {
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
}

const UP: Drag = { fromX: 200, fromY: 700, toX: 200, toY: 250 };
const UP_AND_LEFT: Drag = { fromX: 330, fromY: 650, toX: 90, toY: 250 };
const UP_OVER_THE_KEYBOARD: Drag = {
  fromX: 200,
  fromY: 170,
  toX: 200,
  toY: 60,
};
const DOWN_AND_RIGHT: Drag = { fromX: 90, fromY: 250, toX: 330, toY: 650 };

/** Waits until the page lies still where a drag left it, as it glides on after the finger. */
async function dragAndSettle(session: Session, drag: Drag): Promise<void> {
  await session.runMobileCommand("dragFromToWithVelocity", {
    pressDuration: 0,
    holdDuration: 0,
    velocity: FINGER_POINTS_PER_SECOND,
    ...drag,
  });
  const place = "return [visualViewport.pageLeft, visualViewport.pageTop];";
  let before: unknown;
  await expect
    .poll(
      async () => {
        const last = before;
        before = await session.run(place);
        return JSON.stringify(before) === JSON.stringify(last);
      },
      { timeout: SETTLE_TIMEOUT_MS, interval: 300 },
    )
    .toBe(true);
}

/** Drags as often as a person would try before giving up. */
async function dragUntil(
  session: Session,
  drag: Drag,
  isReached: string,
): Promise<unknown> {
  for (let drags = 0; drags < MOST_DRAGS; drags++) {
    if ((await session.run(isReached)) === true) {
      return true;
    }
    await dragAndSettle(session, drag);
  }
  return session.run(isReached);
}

describe("a page pinched in the reader", () => {
  const SERIES = "Pinched Series";
  const IS_PINCHED = "return visualViewport.scale > 1.5;";
  const ABOVE_THE_SHEET = { x: 200, y: 150 };
  const MIDDLE = { x: 200, y: 430 };
  const MORE = `[...document.querySelectorAll("button")].find((one) => one.ariaLabel?.startsWith("More for "))`;
  const JUMP_TO_PAGE = `[...document.querySelectorAll("button, [role=menuitem]")].find((one) => one.textContent.trim() === "Jump to page")`;
  const PAGE_NUMBER = `document.querySelector("[role=dialog] input")`;
  const SAME_BRIGHTNESS = 8;
  const appSession = useAppSession(relaunchIntoTheLibrary);

  /** How bright the picture of the screen is in the middle of what shows of the page-number field. */
  async function brightnessOfTheField(): Promise<number> {
    const place = (await appSession().run(
      `const { left, right, top, bottom } = ${PAGE_NUMBER}.getBoundingClientRect();
const { offsetLeft, offsetTop, width, scale } = visualViewport;
const middle = (Math.max(left, offsetLeft) + Math.min(right, offsetLeft + width)) / 2;
return {
  x: ((middle - offsetLeft) * scale) / screen.width,
  y: (((top + bottom) / 2 - offsetTop) * scale) / screen.height,
};`,
    )) as { readonly x: number; readonly y: number };
    return brightnessAt(await screenshotOnSimulator(), place);
  }

  /** Notes in the page when both fingers touched it and when they had left it, which the driver tells only once the whole gesture is done. */
  async function noteWhenTwoFingersTouch(): Promise<void> {
    await appSession().run(`window.fingers = { touched: 0, left: 0 };
addEventListener("touchstart", ({ touches }) => {
  if (touches.length === 2) { window.fingers = { touched: Date.now(), left: 0 }; }
}, { capture: true, passive: true });
for (const end of ["touchend", "touchcancel"]) {
  addEventListener(end, () => { window.fingers.left ||= Date.now(); }, { capture: true, passive: true });
}`);
  }

  async function holdTwoFingersCloser(
    restMs: number,
  ): Promise<{ readonly from: number; readonly until: number }> {
    await moveTwoFingers(appSession(), MIDDLE, {
      apartAtFirst: 300,
      apartAtLast: 60,
      restMs,
    });
    await appSession().waitUntil(
      "return window.fingers.touched > 0 && window.fingers.left > 0;",
      "both fingers on the page and off it again",
    );
    const { touched, left } = (await appSession().run(
      "return window.fingers;",
    )) as { readonly touched: number; readonly left: number };
    return { from: touched + FINGERS_MOVE_MS, until: left };
  }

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
    await skipReaderGuides(appSession());
  });

  afterAll(removeTheSeries);

  async function openTheBook(): Promise<void> {
    await openLibraryPage(appSession());
    await (
      await appSession().waitFor(
        xpath(`//main//*[normalize-space()='${SERIES}']`),
        SCAN_TIMEOUT_MS,
      )
    ).click();
    await (
      await appSession().waitFor(xpath("//ul[@aria-label='Books']//a"))
    ).click();
    await appSession().waitFor(xpath("//button[@aria-label='Next page']"));
  }

  test(
    "can be moved to its far corner and back to the near one",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openTheBook();

      await appSession().runMobileCommand("pinch", { scale: 3, velocity: 2 });
      await appSession().waitUntil(
        IS_PINCHED,
        "the page pinched to more than its size",
        SETTLE_TIMEOUT_MS,
      );

      const atTheFarCorner = await dragUntil(
        appSession(),
        UP_AND_LEFT,
        `const { pageLeft, pageTop, width, height } = visualViewport;
const { clientWidth, clientHeight } = document.documentElement;
return pageLeft + width > clientWidth - 1 && pageTop + height > clientHeight - 1;`,
      );
      const atTheNearCorner = await dragUntil(
        appSession(),
        DOWN_AND_RIGHT,
        "return visualViewport.pageLeft < 1 && visualViewport.pageTop < 1;",
      );

      expect({ atTheFarCorner, atTheNearCorner }).toEqual({
        atTheFarCorner: true,
        atTheNearCorner: true,
      });
    },
  );

  test(
    "fills the screen while two fingers would make it smaller",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await appSession().relaunchApp(relaunchOnSimulator);
      await openTheBook();

      await noteWhenTwoFingersTouch();

      const pictures = await picturesOfAHold({
        now: Date.now,
        hold: holdTwoFingersCloser,
        takePicture: screenshotOnSimulator,
      });
      const isFootDark = pictures.map((screen) => isFootOfScreenDark(screen));

      expect(isFootDark).not.toContain(false);
    },
  );

  test(
    "can be moved to the field being typed in, over the keyboard",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await appSession().relaunchApp(relaunchOnSimulator);
      await openTheBook();
      await keepTaps(appSession());
      await tapReaderControl(
        appSession(),
        MORE,
        xpath("//*[normalize-space()='Jump to page']"),
        "More",
      );
      await scrollToAndTapWithFinger(
        appSession(),
        JUMP_TO_PAGE,
        "Jump to page",
      );
      await tapWithFinger(appSession(), PAGE_NUMBER, "the page number");
      await waitForTheKeyboard(appSession());
      const fieldBefore = await brightnessOfTheField();

      await moveTwoFingers(appSession(), ABOVE_THE_SHEET, {
        apartAtFirst: 100,
        apartAtLast: 200,
      });
      await appSession().waitUntil(
        IS_PINCHED,
        "the page pinched to more than its size",
        SETTLE_TIMEOUT_MS,
      );

      const isInSight = await dragUntil(
        appSession(),
        UP_OVER_THE_KEYBOARD,
        `const { top, bottom } = ${PAGE_NUMBER}.getBoundingClientRect();
const { offsetTop, height } = visualViewport;
return top > offsetTop - 1 && bottom < offsetTop + height + 1;`,
      );
      const isTyping = await appSession().run(
        `const { height, scale } = visualViewport;
return document.activeElement === ${PAGE_NUMBER} && height * scale < screen.height - 200;`,
      );

      const fieldAfter = await brightnessOfTheField();

      expect({ isInSight, isTyping }).toEqual({
        isInSight: true,
        isTyping: true,
      });
      expect(Math.abs(fieldAfter - fieldBefore)).toBeLessThan(SAME_BRIGHTNESS);
    },
  );
});

describe("first launch at the largest text", () => {
  const LARGEST_TEXT = "accessibility-extra-extra-extra-large";
  const KEPT = ".kept";
  const GET_STARTED = `[...document.querySelectorAll("button")].find((one) => one.textContent.trim() === "Get started")`;
  let textSizeBefore = "";
  let isKept = false;

  async function textSize(...chosen: readonly string[]): Promise<string> {
    const shown = await runExplained(
      "xcrun",
      ["simctl", "ui", capability("appium:udid"), "content_size", ...chosen],
      { timeout: SIMCTL_TIMEOUT_MS },
    );
    return shown.trim();
  }

  async function startAsNew(): Promise<void> {
    await stopOnSimulator();
    const folder = await ownDataFolder();
    await rename(folder, `${folder}${KEPT}`);
    isKept = true;
    await relaunchOnSimulator();
  }

  async function startAsBefore(): Promise<void> {
    await stopOnSimulator();
    const folder = await ownDataFolder();
    await rm(folder, { recursive: true, force: true });
    await rename(`${folder}${KEPT}`, folder);
    isKept = false;
    await relaunchOnSimulator();
  }

  const appSession = useAppSession(async (session) => {
    await textSize(textSizeBefore);
    if (isKept) {
      await session.relaunchApp(startAsBefore);
    }
  });

  beforeAll(async () => {
    textSizeBefore = await textSize();
  });

  test(
    "scrolls to Get started, which then goes on",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await textSize(LARGEST_TEXT);
      await appSession().relaunchApp(startAsNew);
      await appSession().waitUntil(
        `return ${GET_STARTED}?.getBoundingClientRect().top > innerHeight;`,
        "Get started under the foot of the screen",
      );

      const isInSight = await dragUntil(
        appSession(),
        UP,
        `return ${GET_STARTED}.getBoundingClientRect().bottom <= innerHeight;`,
      );
      expect(isInSight).toBe(true);

      await tapWithFinger(appSession(), GET_STARTED, "Get started");
      await appSession().waitUntil(
        `return ${GET_STARTED} === undefined;`,
        "the step after the first",
      );
    },
  );
});
