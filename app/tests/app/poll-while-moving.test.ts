import { expect, test } from "vitest";

import { pollWhileMoving } from "./webdriver.ts";

const STANDSTILL_MS = 400;

test("waits longer than it lets work stand still, as long as the work moves", async () => {
  const started = performance.now();
  let left = 8;

  const answer = await pollWhileMoving(
    () => Promise.resolve(left === 0 ? "done" : undefined),
    () => {
      left -= 1;
      return Promise.resolve(left);
    },
    STANDSTILL_MS,
    "the work",
  );

  expect(answer).toBe("done");
  expect(performance.now() - started).toBeGreaterThan(STANDSTILL_MS);
});

test("gives up on work that stands still, saying how far it came", async () => {
  await expect(
    pollWhileMoving(
      () => Promise.resolve(undefined),
      () => Promise.resolve(3),
      STANDSTILL_MS,
      "the work",
    ),
  ).rejects.toThrow("the work stood still at 3 for 400 ms");
});
