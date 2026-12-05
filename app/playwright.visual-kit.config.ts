import { defineConfig } from "@playwright/test";

import {
  FIRST_COMPILE_MS,
  KIT_PAGE_SERVER,
  KIT_PAGE_URL,
  KIT_PROJECTS,
} from "./playwright.kit.config.ts";
import {
  PINNED_SURFACE_BASE,
  refuseOutsidePinnedContainer,
  STEADY_SCREENSHOT,
} from "./tests/visual/pinned-container.ts";

refuseOutsidePinnedContainer();

export default defineConfig({
  ...PINNED_SURFACE_BASE,
  testMatch: "kit/**/*.visual.spec.ts",
  outputDir: "test-results/visual-kit",
  expect: {
    timeout: FIRST_COMPILE_MS,
    toHaveScreenshot: { ...STEADY_SCREENSHOT, scale: "device" },
  },
  use: { ...PINNED_SURFACE_BASE.use, baseURL: KIT_PAGE_URL },
  projects: [...KIT_PROJECTS],
  webServer: KIT_PAGE_SERVER,
});
