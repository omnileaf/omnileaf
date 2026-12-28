import { beforeEach, expect, test } from "vitest";

import {
  ANDROID_TEST_APP_ID,
  ANDROID_TEST_MAIN_COMPONENT,
  adbShell,
} from "./android-settings.ts";
import { reopen } from "./app-in-background.ts";
import { describeOnEmulator, openLibraryPage } from "./app-session.ts";
import { openFromTheLauncher } from "./icon-action-intent.ts";
import { showTheOnlyPage } from "./restarted-app.ts";
import { delay, pollUntil, WebDriverError, xpath } from "./webdriver.ts";

const BACK_KEY = 4;
const RUNNING_IN_FOREGROUND = 4;
const ROUNDS = 10;
const TEST_TIMEOUT_MS = 300_000;
const OUTCOME_TIMEOUT_MS = 15_000;
const LIBRARY_HEADING = xpath("//main//h1[normalize-space()='Library']");
const WEB_VIEW = xpath("//android.webkit.WebView");
const SETTINGS_TAB = "nav[aria-label='Main'] a[href='/settings']";
const HEADING = "main h1";
/** Longer than a Back takes to arrive after a tap, so the page's own word always comes too late for it. */
const LATE_WORD_MS = 1_500;
/** Longer than a Back takes to arrive after a tap, and shorter than Android waits for the page's answer. */
const BUSY_MS = 200;
const STUCK_MS = 6_000;
/** Longer than Android takes to destroy a screen it closed. */
const CLOSED_BY_MS = 3_000;
const LIVE_SCREENS = new RegExp(`Hist .*${ANDROID_TEST_MAIN_COMPONENT}`, "u");

/** Notes what the page answers Android, and lets a test hold the page's word to Android back or keep the page busy from the next touch. */
const WATCH_BACKS = `
window.__answers = [];
window.__wordLateBy = 0;
window.__busyFromTouchFor = 0;
if (window.__watchesBacks) { return true; }
window.__watchesBacks = true;
const stepBack = window.__omnileafStepBack;
window.__omnileafStepBack = () => {
  const answer = stepBack();
  window.__answers.push(answer);
  return answer;
};
const shell = window.ipc;
Object.defineProperty(window, "ipc", {
  configurable: true,
  value: {
    postMessage: (message) => {
      if (window.__wordLateBy > 0 && String(message).includes("follow_back_history")) {
        setTimeout(() => shell.postMessage(message), window.__wordLateBy);
      } else {
        shell.postMessage(message);
      }
    },
  },
});
addEventListener("pointerdown", () => {
  const until = performance.now() + window.__busyFromTouchFor;
  window.__busyFromTouchFor = 0;
  while (performance.now() < until) {}
}, true);
return true;`;

const NOTE_TOUCHES_HEARD = `
const hasHeardTouch = window.__omnileafHasHeardTouch;
window.__touchesHeard = [];
window.__omnileafHasHeardTouch = (touchedAt) => {
  const isHeard = hasHeardTouch(touchedAt);
  window.__touchesHeard.push(isHeard);
  return isHeard;
};
return true;`;

type Outcome = "stayed" | "left";

/** Starts the app as a file manager does to open a book in it. */
async function openFromAFileManager(): Promise<void> {
  await adbShell(
    `am start -W -n ${ANDROID_TEST_MAIN_COMPONENT} -a android.intent.action.VIEW -d content://documents.test/book.cbz -t application/x-cbz`,
  );
}

async function hasScreen(): Promise<boolean> {
  const activities = await adbShell("dumpsys", "activity", "activities");
  return LIVE_SCREENS.test(activities);
}

const STARTS = [
  { from: "the launcher", start: openFromTheLauncher },
  { from: "a file manager", start: openFromAFileManager },
] as const;

function middleOf(selector: string): string {
  return `const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
return { x: (x + width / 2) * devicePixelRatio, y: (y + height / 2) * devicePixelRatio };`;
}

describeOnEmulator("Back right after a tap on the first page", (appSession) => {
  beforeEach(async () => {
    await appSession().run(WATCH_BACKS);
  });

  async function isInFront(): Promise<boolean> {
    const state = await appSession().runMobileCommand("queryAppState", {
      appId: ANDROID_TEST_APP_ID,
    });
    return state === RUNNING_IN_FOREGROUND;
  }

  async function placeOf(selector: string): Promise<string> {
    const session = appSession();
    await session.waitFor(LIBRARY_HEADING);
    const origin = await session.inNativeContext(async () =>
      (await session.waitFor(WEB_VIEW)).rect(),
    );
    const middle = (await session.run(middleOf(selector))) as {
      readonly x: number;
      readonly y: number;
    };
    return [origin.x + middle.x, origin.y + middle.y]
      .map((place) => String(Math.round(place)))
      .join(" ");
  }

  async function touchThenBack(selector: string, backs = 1): Promise<void> {
    const at = await placeOf(selector);
    await appSession().run("window.__answers = [];");
    const keys = Array.from({ length: backs }, () => String(BACK_KEY));
    await adbShell(`input tap ${at}; input keyevent ${keys.join(" ")}`);
  }

  /** A screen that is closing takes its page with it before the app is out of the front. */
  async function hasStepped(): Promise<boolean> {
    try {
      const answers = "return window.__answers.includes(true);";
      return (await appSession().run(answers)) === true;
    } catch (error) {
      if (error instanceof WebDriverError) {
        return false;
      }
      throw error;
    }
  }

  async function outcome(): Promise<Outcome> {
    return pollUntil(
      async () => {
        if (!(await isInFront())) {
          return "left";
        }
        return (await hasStepped()) ? "stayed" : undefined;
      },
      OUTCOME_TIMEOUT_MS,
      "what Back did",
    );
  }

  async function waitUntilLeft(timeoutMs = OUTCOME_TIMEOUT_MS): Promise<void> {
    await pollUntil(
      async () => ((await isInFront()) ? undefined : true),
      timeoutMs,
      "the app gone from the front",
    );
  }

  async function outcomesOf(
    rounds: number,
    prepare: string,
  ): Promise<Outcome[]> {
    const session = appSession();
    const outcomes: Outcome[] = [];
    for (let round = 0; round < rounds; round += 1) {
      await session.run(WATCH_BACKS);
      await session.run(prepare);
      await touchThenBack(SETTINGS_TAB);
      outcomes.push(await outcome());
      if (!(await isInFront())) {
        await reopen(session);
      }
      await session.waitUntil(
        "return location.pathname === '/';",
        "the Library the tap was made on",
      );
    }
    return outcomes;
  }

  const everyRound = (rounds: number): Outcome[] =>
    Array.from({ length: rounds }, () => "stayed");

  test(
    "stays in the app, many times over",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      expect(await outcomesOf(ROUNDS, "")).toEqual(everyRound(ROUNDS));
    },
  );

  test(
    "stays in the app when the page's word that another is opening comes late",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const rounds = 5;

      const outcomes = await outcomesOf(
        rounds,
        `window.__wordLateBy = ${String(LATE_WORD_MS)};`,
      );

      expect(outcomes).toEqual(everyRound(rounds));
    },
  );

  test(
    "stays in the app when the page is too busy to have heard the tap",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const rounds = 5;

      const outcomes = await outcomesOf(
        rounds,
        `window.__busyFromTouchFor = ${String(BUSY_MS)};`,
      );

      expect(outcomes).toEqual(everyRound(rounds));
    },
  );

  test("leaves the app after a touch that opens nothing", async () => {
    await touchThenBack(HEADING);

    expect(await outcome()).toBe("left");
    await reopen(appSession());
  });

  test("knows a touch by the time Android gives it, and leaves the app once that one has opened nothing", async () => {
    const session = appSession();
    await session.run(NOTE_TOUCHES_HEARD);

    await adbShell(`input tap ${await placeOf(HEADING)}`);
    await session.waitUntil(
      "return window.__touchesHeard.includes(true);",
      "the page to say it has heard of the touch",
    );
    await adbShell("input", "keyevent", String(BACK_KEY));

    await waitUntilLeft();
    expect(await isInFront()).toBe(false);
    await reopen(session);
  });

  test("leaves the app after a touch the page never hears of", async () => {
    await appSession().run("window.__omnileafHasHeardTouch = () => false;");

    await touchThenBack(HEADING);

    expect(await outcome()).toBe("left");
    await reopen(appSession());
  });

  test("calls off the page opening and then leaves with two quick Backs", async () => {
    await touchThenBack(SETTINGS_TAB, 2);

    await waitUntilLeft();
    expect(await isInFront()).toBe(false);
    await reopen(appSession());
    await appSession().waitFor(LIBRARY_HEADING);
  });

  test.each(STARTS)(
    "leaves as Android itself does when $from started the app",
    { timeout: TEST_TIMEOUT_MS },
    async ({ start }) => {
      const session = appSession();
      const startAnew = async (): Promise<void> => {
        await adbShell("am", "force-stop", ANDROID_TEST_APP_ID);
        await start();
        await showTheOnlyPage(session);
        await openLibraryPage(session);
        await session.waitFor(LIBRARY_HEADING);
      };
      const screenLeft = async (): Promise<boolean> => {
        await waitUntilLeft();
        await delay(CLOSED_BY_MS);
        return hasScreen();
      };

      await startAnew();
      await adbShell("input", "keyevent", String(BACK_KEY));
      const leftByAndroid = await screenLeft();
      await startAnew();
      await touchThenBack(HEADING);
      const leftAfterATouch = await screenLeft();
      await startAnew();

      expect(leftAfterATouch).toBe(leftByAndroid);
    },
  );

  test("leaves the app while the page is stuck", async () => {
    const session = appSession();
    await session.run(`window.__busyFromTouchFor = ${String(STUCK_MS)};`);

    await touchThenBack(HEADING);
    const pressedAt = performance.now();
    await waitUntilLeft(STUCK_MS);

    expect(performance.now() - pressedAt).toBeLessThan(STUCK_MS);
    await reopen(session);
  });
});
