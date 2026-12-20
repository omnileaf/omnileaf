import type { PlaywrightTestProject } from "@playwright/test";

import {
  NATIVE_PHONE_PROJECTS,
  type PlatformOption,
  SCREENS,
} from "../../../playwright.config.ts";

export const ROUTE_PROJECTS = [
  ...NATIVE_PHONE_PROJECTS,
  {
    name: "windows-desktop",
    use: { browserName: "chromium", ...SCREENS.desktop, platform: "windows" },
  },
] as const satisfies readonly PlaywrightTestProject<PlatformOption>[];
