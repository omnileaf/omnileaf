import { expect, test } from "vitest";

import { lookFirstAtFailures, takeFirstLook } from "./first-look.ts";

const FAILED = { name: "opens", file: { name: "about.e2e.ts" } };

test("does nothing on a platform that handed no step in", async () => {
  await expect(takeFirstLook(FAILED)).resolves.toBeUndefined();
});

test("waits for the step a platform handed in, with the failed test", async () => {
  const seen: string[] = [];
  lookFirstAtFailures(async ({ name }) => {
    await Promise.resolve();
    seen.push(name);
  });

  await takeFirstLook(FAILED);

  expect(seen).toEqual(["opens"]);
});
