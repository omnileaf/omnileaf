import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { openLibraryPage } from "./app-session.ts";
import {
  ELEMENT_TIMEOUT_MS,
  Session,
  WebDriverError,
  type WebElement,
} from "./webdriver.ts";

const BOOK_TO_LIBRARY = [
  "/read/1",
  "/series/1/volume/1",
  "/series/1",
  "/search",
  "/",
];
const SLOW_STEP_MS = ELEMENT_TIMEOUT_MS * 0.6;
const SCRIPT_LIMIT_MS = 2_000;

interface Walk {
  readonly session: Session;
  readonly clicks: () => number;
}

/** An app whose Back link takes some time to answer and then shows the next page. */
function appLeadingBackThrough(
  pageAfter: (clicks: number) => string,
  stepMs: number,
): Walk {
  let clicks = 0;
  const back: Pick<WebElement, "clickUnlessStale"> = {
    clickUnlessStale: () =>
      new Promise((resolve) => {
        setTimeout(() => {
          clicks += 1;
          resolve();
        }, stepMs);
      }),
  };
  const session = Object.assign(Object.create(Session.prototype) as Session, {
    run: () => Promise.resolve(pageAfter(clicks)),
    findWithin: () => Promise.resolve(back as WebElement),
  });
  return { session, clicks: () => clicks };
}

/** An app whose page is too busy to answer some of the questions about where it is, counted from 0. */
function leavingUnanswered(
  { session, clicks }: Walk,
  isLost: (question: number) => boolean,
): Walk {
  const answer = session.run.bind(session);
  let question = 0;
  const run: Session["run"] = async (script) => {
    question += 1;
    if (!isLost(question - 1)) {
      return answer(script);
    }
    await new Promise((resolve) => setTimeout(resolve, SCRIPT_LIMIT_MS));
    throw new WebDriverError("script timeout", "script timeout");
  };
  return { session: Object.assign(session, { run }), clicks };
}

async function outcomeOf(session: Session): Promise<{
  readonly error: unknown;
  readonly tookMs: number;
}> {
  const startedAt = performance.now();
  const walk = openLibraryPage(session).then(
    () => undefined,
    (error: unknown) => error,
  );
  const ended = walk.then((error) => ({
    error,
    tookMs: performance.now() - startedAt,
  }));
  await vi.advanceTimersByTimeAsync(ELEMENT_TIMEOUT_MS * 10);
  return ended;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test("reaches the library through several pages though the walk outlasts one limit", async () => {
  const { session, clicks } = appLeadingBackThrough(
    (clicked) => BOOK_TO_LIBRARY[clicked] ?? "/",
    SLOW_STEP_MS,
  );

  const { error, tookMs } = await outcomeOf(session);

  expect(error).toBeUndefined();
  expect(clicks()).toBe(BOOK_TO_LIBRARY.length - 1);
  expect(tookMs).toBeGreaterThan(ELEMENT_TIMEOUT_MS * 2);
});

test("takes a page reached by a step that outlasted the limit for a step nearer", async () => {
  const { session } = appLeadingBackThrough(
    (clicked) => (clicked === 0 ? "/settings" : "/"),
    ELEMENT_TIMEOUT_MS * 1.5,
  );

  expect((await outcomeOf(session)).error).toBeUndefined();
});

test.each([
  ["stays on one page", () => "/series/1"],
  [
    "goes back and forth between two pages",
    (clicked: number) => (clicked % 2 === 0 ? "/series/1" : "/search"),
  ],
])(
  "fails one limit after the last step nearer when the app %s",
  async (_, pageAfter) => {
    const { session } = appLeadingBackThrough(pageAfter, 100);

    const { error, tookMs } = await outcomeOf(session);

    expect(error).toEqual(
      expect.objectContaining({
        message: expect.stringContaining(
          `the library page was not ready within ${String(ELEMENT_TIMEOUT_MS)} ms`,
        ) as unknown,
      }),
    );
    expect(tookMs).toBeGreaterThan(ELEMENT_TIMEOUT_MS);
    expect(tookMs).toBeLessThan(ELEMENT_TIMEOUT_MS * 1.1);
  },
);

test("counts the limit from the last page reached, not from the start", async () => {
  const { session } = appLeadingBackThrough(
    (clicked) => (clicked < 1 ? "/read/1" : "/series/1"),
    SLOW_STEP_MS,
  );

  const { error, tookMs } = await outcomeOf(session);

  expect(String(error)).toContain("of reaching /series/1");
  expect(tookMs).toBeGreaterThan(SLOW_STEP_MS + ELEMENT_TIMEOUT_MS);
});

test.each([
  ["first", 0],
  ["second", 1],
])(
  "asks again where the app is when the page is too busy to answer the %s time",
  async (_, lost) => {
    const { session, clicks } = leavingUnanswered(
      appLeadingBackThrough(
        (clicked) => (clicked === 0 ? "/settings" : "/"),
        100,
      ),
      (question) => question === lost,
    );

    expect((await outcomeOf(session)).error).toBeUndefined();
    expect(clicks()).toBe(1);
  },
);

test.each([
  ["at all", 0, "the start"],
  ["any more", 1, "/settings"],
])(
  "fails one limit after the last page reached when the page does not answer %s",
  async (_, answered, reached) => {
    const { session } = leavingUnanswered(
      appLeadingBackThrough(() => "/settings", 100),
      (question) => question >= answered,
    );

    const { error, tookMs } = await outcomeOf(session);

    expect(String(error)).toContain(
      `the library page was not ready within ${String(ELEMENT_TIMEOUT_MS)} ms of reaching ${reached}`,
    );
    expect(tookMs).toBeGreaterThan(ELEMENT_TIMEOUT_MS);
    expect(tookMs).toBeLessThan(ELEMENT_TIMEOUT_MS + SCRIPT_LIMIT_MS * 2);
  },
);
