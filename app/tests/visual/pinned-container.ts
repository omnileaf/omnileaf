import type { PageAssertionsToHaveScreenshotOptions } from "@playwright/test";
import { readFileSync } from "node:fs";

import { TEST_BROWSER_CONTEXT } from "../browser-context.ts";

const DIGEST_VARIABLE = "OMNILEAF_VISUAL_IMAGE_DIGEST";

export const PINNED_SURFACE_BASE = {
  testDir: "tests/visual",
  snapshotPathTemplate:
    "{testDir}/baselines/{testFileDir}/{projectName}/{arg}{ext}",
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: "list",
  use: {
    ...TEST_BROWSER_CONTEXT,
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
} as const;

export const STEADY_SCREENSHOT = {
  animations: "disabled",
  caret: "hide",
  maxDiffPixels: 0,
  threshold: 0,
} as const satisfies PageAssertionsToHaveScreenshotOptions;

function pinnedDigest(): string {
  const image = readFileSync(
    new URL("container-image.txt", import.meta.url),
    "utf8",
  ).trim();
  return image.slice(image.indexOf("@") + 1);
}

export function refuseOutsidePinnedContainer(): void {
  if (process.env[DIGEST_VARIABLE] !== pinnedDigest()) {
    console.error(
      "The visual checks run only in the pinned Playwright container, so every baseline is drawn with the same fonts: run them with cargo xtask visual.",
    );
    process.exit(1);
  }
}
