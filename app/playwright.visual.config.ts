import { defineConfig } from "@playwright/test";
import { readFileSync } from "node:fs";

import {
  FIRST_COMPILE_MS,
  KIT_PAGE_SERVER,
  KIT_PAGE_URL,
  KIT_PROJECTS,
} from "./playwright.kit.config.ts";
import { TEST_BROWSER_CONTEXT } from "./tests/browser-context.ts";

const PINNED_IMAGE = readFileSync(
  new URL("tests/visual/container-image.txt", import.meta.url),
  "utf8",
).trim();
const PINNED_DIGEST = PINNED_IMAGE.slice(PINNED_IMAGE.indexOf("@") + 1);
const isInPinnedContainer =
  process.env.OMNILEAF_VISUAL_IMAGE_DIGEST === PINNED_DIGEST;

if (!isInPinnedContainer) {
  console.error(
    "The visual checks run only in the pinned Playwright container, so every baseline is drawn with the same fonts: run them with cargo xtask visual.",
  );
  process.exit(1);
}

export default defineConfig({
  testDir: "tests/visual",
  snapshotPathTemplate: "{testDir}/baselines/{projectName}/{arg}{ext}",
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: "list",
  expect: {
    timeout: FIRST_COMPILE_MS,
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      scale: "device",
      maxDiffPixels: 0,
      threshold: 0,
    },
  },
  use: {
    ...TEST_BROWSER_CONTEXT,
    baseURL: KIT_PAGE_URL,
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
  projects: [...KIT_PROJECTS],
  webServer: KIT_PAGE_SERVER,
});
