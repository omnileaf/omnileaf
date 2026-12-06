import { defineConfig } from "@playwright/test";

import {
  FIRST_COMPILE_MS,
  KIT_PAGE_SERVER,
  KIT_PAGE_URL,
  KIT_PAGE_WARM_UP,
} from "./playwright.kit.config.ts";
import {
  KIT_SURFACE_PROJECTS,
  type KitOptions,
} from "./tests/visual/kit/kit-projects.ts";
import {
  PINNED_SURFACE_BASE,
  refuseOutsidePinnedContainer,
  STEADY_SCREENSHOT,
  withSteadyRaster,
} from "./tests/visual/pinned-container.ts";

refuseOutsidePinnedContainer();

export default defineConfig<KitOptions>({
  ...PINNED_SURFACE_BASE,
  testMatch: "kit/**/*.visual.spec.ts",
  outputDir: "test-results/visual-kit",
  expect: {
    timeout: FIRST_COMPILE_MS,
    toHaveScreenshot: { ...STEADY_SCREENSHOT, scale: "device" },
  },
  use: { ...PINNED_SURFACE_BASE.use, baseURL: KIT_PAGE_URL },
  projects: withSteadyRaster(KIT_SURFACE_PROJECTS),
  webServer: KIT_PAGE_SERVER,
  globalSetup: KIT_PAGE_WARM_UP,
});
