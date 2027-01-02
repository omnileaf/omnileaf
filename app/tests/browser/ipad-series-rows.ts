import type { Locator, Page } from "@playwright/test";

import { panelAtRest } from "./panel-at-rest.ts";

export function ipadRows(page: Page): Locator {
  return page.getByRole("list", { name: "Books" });
}

export async function pickIpadRow(page: Page, title: string): Promise<void> {
  await ipadRows(page)
    .getByRole("button", { name: `More for ${title}`, exact: true })
    .click();
  await panelAtRest(page);
  await page
    .getByRole("dialog", { name: title })
    .getByRole("button", { name: "Select", exact: true })
    .click();
}
