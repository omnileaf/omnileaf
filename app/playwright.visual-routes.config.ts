import { defineConfig } from "@playwright/test";

import {
  type PlatformOption,
  PREVIEW_SERVER,
  PREVIEW_URL,
} from "./playwright.config.ts";
import {
  PINNED_SURFACE_BASE,
  refuseOutsidePinnedContainer,
  STEADY_SCREENSHOT,
  withSteadyRaster,
} from "./tests/visual/pinned-container.ts";
import { ROUTE_PROJECTS } from "./tests/visual/routes/route-projects.ts";

refuseOutsidePinnedContainer();

export default defineConfig<PlatformOption>({
  ...PINNED_SURFACE_BASE,
  testMatch: "routes/**/*.visual.spec.ts",
  outputDir: "test-results/visual-routes",
  expect: { toHaveScreenshot: { ...STEADY_SCREENSHOT, scale: "css" } },
  use: { ...PINNED_SURFACE_BASE.use, baseURL: PREVIEW_URL },
  projects: withSteadyRaster(ROUTE_PROJECTS),
  webServer: {
    ...PREVIEW_SERVER,
    env: { ...PREVIEW_SERVER.env, VITE_BUILD_DATE: "" },
  },
});
