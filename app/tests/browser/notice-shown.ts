import type { Page } from "@playwright/test";

import { expect } from "./fixtures.ts";

const STAYING = "[data-sonner-toast][data-removed='false']";

/** Waits for the notice saying `words` to be up and not on its way out, as on a phone its window starts only once the notice before it has gone. */
export async function expectNoticeUp(page: Page, words: string): Promise<void> {
  await expect(page.locator(STAYING).filter({ hasText: words })).toBeVisible();
}
