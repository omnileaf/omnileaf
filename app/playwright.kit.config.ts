import { defineConfig, type Project } from "@playwright/test";

import { SCREENS } from "./playwright.config.ts";
import { TEST_BROWSER_CONTEXT } from "./tests/browser-context.ts";
import { previewPortFromEnvironment } from "./tests/preview-port.ts";

const DEFAULT_DEV_PORT = 4174;
const DEV_PORT =
  process.env.OMNILEAF_PREVIEW_PORT === undefined
    ? DEFAULT_DEV_PORT
    : previewPortFromEnvironment(process.env.OMNILEAF_PREVIEW_PORT);
export const KIT_PAGE_URL = `http://localhost:${String(DEV_PORT)}`;
export const FIRST_COMPILE_MS = 30_000;

export const KIT_PROJECTS = [
  { name: "ios", use: { browserName: "webkit", ...SCREENS.phone } },
  { name: "android", use: { browserName: "chromium", ...SCREENS.phone } },
] as const satisfies Project[];

export const KIT_PAGE_WARM_UP = "./tests/kit/warm-kit-page.ts";

export const KIT_PAGE_SERVER = {
  command: `pnpm dev --port ${String(DEV_PORT)} --strictPort`,
  env: { VITE_SAMPLE_LIBRARY: "on", VITE_KIT_PAGE: "on" },
  url: KIT_PAGE_URL,
  reuseExistingServer: false,
};

export default defineConfig({
  testDir: "tests/kit",
  forbidOnly: true,
  retries: 0,
  reporter: "list",
  expect: { timeout: FIRST_COMPILE_MS },
  use: {
    ...TEST_BROWSER_CONTEXT,
    baseURL: KIT_PAGE_URL,
    trace: "retain-on-failure",
  },
  projects: [...KIT_PROJECTS],
  webServer: KIT_PAGE_SERVER,
  globalSetup: KIT_PAGE_WARM_UP,
});
