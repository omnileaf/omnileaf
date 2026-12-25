import type { Page } from "@playwright/test";

import { expect } from "./fixtures.ts";

export async function clickLinkTo(page: Page, path: string): Promise<void> {
  await page.evaluate((href) => {
    const link = document.createElement("a");
    link.href = href;
    document.body.append(link);
    link.click();
    link.remove();
  }, path);
}

/** Opens an address as a link in the app does, so the page shown before stays beneath it. */
export async function followInApp(page: Page, path: string): Promise<void> {
  await clickLinkTo(page, path);
  await expect(page).toHaveURL(path);
}
