import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { scrollPage } from "./scroll-page.ts";
import { ELEMENT_TIMEOUT_MS, Session } from "./webdriver.ts";

const BOOKS = {
  element: "document.querySelector('ul')",
  block: "start",
  what: "the books in view",
} as const;
const LOOKS_FOR_THE_BOOKS = `return (${BOOKS.element}) !== null;`;

/** A page that has the books and answers each try to scroll to them in turn, the last answer for good. */
function pagePlacing(...answers: readonly unknown[]): Session {
  let tries = 0;
  return Object.assign(Object.create(Session.prototype) as Session, {
    run: (script: string) => {
      if (script === LOOKS_FOR_THE_BOOKS) {
        return Promise.resolve(true);
      }
      const answer = answers[Math.min(tries, answers.length - 1)];
      tries += 1;
      return Promise.resolve(answer);
    },
    page: () => Promise.resolve({ url: "", title: "", text: "" }),
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test("goes on at once where no notice is in the way", async () => {
  await expect(scrollPage(pagePlacing(true), BOOKS)).resolves.toBeUndefined();
});

test("goes on once the notice in the way has left", async () => {
  const placed = scrollPage(pagePlacing("Backed up", "Backed up", true), BOOKS);

  await vi.advanceTimersByTimeAsync(ELEMENT_TIMEOUT_MS / 2);

  await expect(placed).resolves.toBeUndefined();
});

test("names the notice that stayed in the way", async () => {
  const failure = expect(
    scrollPage(pagePlacing("Backed up"), BOOKS),
  ).rejects.toThrow(
    `the books in view clear of the notice "Backed up" was not ready within ${String(ELEMENT_TIMEOUT_MS)} ms`,
  );

  await vi.advanceTimersByTimeAsync(ELEMENT_TIMEOUT_MS * 2);

  await failure;
});
