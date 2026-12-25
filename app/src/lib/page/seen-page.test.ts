import { afterEach, expect, test, vi } from "vitest";

import { SeenPage } from "./seen-page.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

function showDocument(state: DocumentVisibilityState): void {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
}

test("away from Android a page is seen while the system shows it", () => {
  const page = new SeenPage(
    () => "linux",
    () => Promise.reject(new Error("only Android has a lock cover")),
  );
  const stop = page.follow();
  const changes = vi.fn();
  page.onChange(changes);

  const atFirst = page.isHidden();
  showDocument("hidden");
  const inTheBackground = page.isHidden();
  showDocument("visible");
  stop();

  expect([atFirst, inTheBackground, page.isHidden()]).toEqual([
    false,
    true,
    false,
  ]);
  expect(changes).toHaveBeenCalledTimes(2);
});

test("a page the app lock covers is hidden until the cover lifts", async () => {
  const page = new SeenPage(
    () => "android",
    () => Promise.resolve(true),
  );
  const stop = page.follow();

  await Promise.resolve();
  const covered = page.isHidden();
  window.dispatchEvent(new Event("omnileaf-lock-cover-lifted"));

  expect(covered).toBe(true);
  expect(page.isHidden()).toBe(false);
  stop();
});

test("an answer about the cover from before the page was hidden again counts for nothing", async () => {
  const asked: ((isCovered: boolean) => void)[] = [];
  const page = new SeenPage(
    () => "android",
    () =>
      new Promise((answer) => {
        asked.push(answer);
      }),
  );
  const stop = page.follow();

  showDocument("hidden");
  asked[0]?.(false);
  await Promise.resolve();
  const afterAStaleAnswer = page.isHidden();
  showDocument("visible");
  asked[1]?.(false);
  await vi.waitFor(() => {
    expect(page.isHidden()).toBe(false);
  });

  expect(afterAStaleAnswer).toBe(true);
  stop();
});

test("a cover nobody can tell of never hides the page for good", async () => {
  const page = new SeenPage(
    () => "android",
    () => Promise.reject(new Error("no answer")),
  );

  await vi.waitFor(() => {
    expect(page.isHidden()).toBe(false);
  });
});
