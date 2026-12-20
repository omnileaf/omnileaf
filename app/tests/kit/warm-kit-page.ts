import { chromium } from "@playwright/test";

import {
  FIRST_COMPILE_MS,
  KIT_PAGE_URL,
  KIT_PROJECTS,
} from "../../playwright.kit.config.ts";
import { KIT_THEMES, openKitPageFor } from "./kit-page.ts";

/** Vite reloads an open page when it finds a dependency its cold cache lacks, so every module the kit page loads is fetched once before a test can have a sheet or menu open. */
export default async function warmKitPage(): Promise<void> {
  const browser = await chromium.launch();
  try {
    for (const { name } of KIT_PROJECTS) {
      const page = await browser.newPage({ baseURL: KIT_PAGE_URL });
      page.setDefaultTimeout(FIRST_COMPILE_MS);
      await openKitPageFor(page, name, KIT_THEMES[0]);
      await page.waitForLoadState("networkidle");
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
