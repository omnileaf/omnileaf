import type { Page } from "@playwright/test";

import { NOTICE_WINDOW_MS } from "../../src/lib/notices/notice-window.ts";
import { expect } from "./fixtures.ts";

const STAYING = "[data-sonner-toast][data-removed='false']";

/** Waits for the notice saying `words` to be up and not on its way out, as on a phone its window starts only once the notice before it has gone. */
export async function expectNoticeUp(page: Page, words: string): Promise<void> {
  await expect(page.locator(STAYING).filter({ hasText: words })).toBeVisible();
}

/** Keeps every notice up, as a pointer resting on it does, so none goes by itself while a test looks. */
export async function keepNotices(page: Page): Promise<void> {
  await page.addInitScript((windowMs) => {
    const start = window.setTimeout.bind(window);
    Object.assign(window, {
      setTimeout: (run: () => void, ms?: number, ...rest: unknown[]) =>
        ms === windowMs ? 0 : start(run, ms, ...rest),
    });
  }, NOTICE_WINDOW_MS);
}
