import { afterAll, beforeAll, expect, test } from "vitest";

import { useAppSession } from "./app-session.ts";
import { capability } from "./app-under-test.ts";
import { runExplained } from "./explained-command.ts";

const SIMCTL_TIMEOUT_MS = 30_000;
const MORE_CONTRAST = "(prefers-contrast: more)";
const ON = "enabled";
const OFF = "disabled";
const DRAWN_CONTRAST =
  "return document.documentElement.dataset.contrast ?? null;";

const appSession = useAppSession();

let increaseContrastBefore = OFF;

async function increaseContrast(...to: readonly string[]): Promise<string> {
  const stdout = await runExplained(
    "xcrun",
    ["simctl", "ui", capability("appium:udid"), "increase_contrast", ...to],
    { timeout: SIMCTL_TIMEOUT_MS },
  );
  return stdout.trim();
}

beforeAll(async () => {
  increaseContrastBefore = await increaseContrast();
  await increaseContrast(OFF);
});

afterAll(async () => {
  await increaseContrast(increaseContrastBefore === ON ? ON : OFF);
});

test("asks iOS's web view about Increase Contrast in words it knows", async () => {
  expect(
    await appSession().run(
      `return matchMedia(${JSON.stringify(MORE_CONTRAST)}).media;`,
    ),
  ).toBe(MORE_CONTRAST);
});

test("draws more contrast while iOS's Increase Contrast is on, and follows it while the app is open", async () => {
  await increaseContrast(ON);
  await appSession().waitUntil(
    `return document.documentElement.dataset.contrast === "more";`,
    "the colours with more contrast",
  );
  expect(await appSession().run(DRAWN_CONTRAST)).toBe("more");

  await increaseContrast(OFF);
  await appSession().waitUntil(
    `return document.documentElement.dataset.contrast === undefined;`,
    "the standard colours again",
  );
  expect(await appSession().run(DRAWN_CONTRAST)).toBeNull();
});
