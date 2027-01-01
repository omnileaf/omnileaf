import { afterAll, beforeAll, expect, test } from "vitest";

import { useAppSession } from "./app-session.ts";
import { capability } from "./app-under-test.ts";
import { runExplained } from "./explained-command.ts";
import { relaunchOnSimulator } from "./ios-app-data.ts";

const SIMCTL_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 180_000;
const ACCESSIBILITY = "com.apple.Accessibility";
const BOLD_TEXT = "EnhancedTextLegibilityEnabled";
const REDUCE_TRANSPARENCY = "EnhancedBackgroundContrastEnabled";
const SETTINGS = [BOLD_TEXT, REDUCE_TRANSPARENCY];

const MARKS = `
  const { dataset } = document.documentElement;
  return [dataset.boldText ?? null, dataset.transparency ?? null, dataset.readerBars ?? null];
`;

const appSession = useAppSession();

async function turnSettings(value: "true" | "false"): Promise<void> {
  for (const setting of SETTINGS) {
    await runExplained(
      "xcrun",
      [
        "simctl",
        "spawn",
        capability("appium:udid"),
        "defaults",
        "write",
        ACCESSIBILITY,
        setting,
        "-bool",
        value,
      ],
      { timeout: SIMCTL_TIMEOUT_MS },
    );
  }
}

beforeAll(async () => {
  await turnSettings("false");
});

afterAll(async () => {
  await turnSettings("false");
});

test(
  "starts with bold words and solid surfaces while iOS asks for them",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await turnSettings("true");
    await appSession().relaunchApp(relaunchOnSimulator);

    await appSession().waitUntil(
      `return document.documentElement.dataset.transparency === "reduced" && document.documentElement.dataset.boldText === "";`,
      "bold words and solid surfaces",
    );
    expect(await appSession().run(MARKS)).toEqual(["", "reduced", "solid"]);

    await turnSettings("false");
    await appSession().relaunchApp(relaunchOnSimulator);

    await appSession().waitUntil(
      `return document.documentElement.dataset.transparency === undefined && document.documentElement.dataset.boldText === undefined;`,
      "plain words and glass again",
    );
  },
);
