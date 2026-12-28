import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { scrollPage } from "./scroll-page.ts";
import { ELEMENT_TIMEOUT_MS, Session } from "./webdriver.ts";

const SCROLL = "return scrolled;";

/** A page that scrolls when asked and answers every other script the same way. */
function pageAnswering(isOutOfTheRoom: boolean): Session {
  return Object.assign(Object.create(Session.prototype) as Session, {
    run: (script: string) =>
      Promise.resolve(script === SCROLL || isOutOfTheRoom),
    page: () => Promise.resolve({ url: "", title: "", text: "" }),
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test("goes on once the page lies out of the notice's room", async () => {
  await expect(
    scrollPage(pageAnswering(true), SCROLL, "the books in view"),
  ).resolves.toBeUndefined();
});

test("says that the page stayed in the notice's room when it never leaves it", async () => {
  const failure = expect(
    scrollPage(pageAnswering(false), SCROLL, "the books in view"),
  ).rejects.toThrow(
    `the page out of the room it keeps for a notice at its end was not ready within ${String(ELEMENT_TIMEOUT_MS)} ms`,
  );

  await vi.advanceTimersByTimeAsync(ELEMENT_TIMEOUT_MS * 2);

  await failure;
});
