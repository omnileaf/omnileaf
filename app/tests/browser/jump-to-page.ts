import type { Locator, Page } from "@playwright/test";

import { expect, settle } from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import { pressControl, READER_MORE } from "./reader-book.ts";

export async function openJump(page: Page): Promise<Locator> {
  await pressControl(page.getByRole("button", { name: READER_MORE }));
  await panelAtRest(page);
  await page
    .getByRole("menuitem", { name: "Jump to page" })
    .or(page.getByRole("button", { name: "Jump to page" }))
    .click({ timeout: 2500 });
  const dialog = page.getByRole("dialog", { name: "Jump to page" });
  await settle(dialog);
  return dialog;
}

export async function jump(page: Page, target: string): Promise<void> {
  const dialog = await openJump(page);
  await dialog.getByRole("textbox", { name: "Page number" }).fill(target);
  await dialog.getByRole("button", { name: "Jump", exact: true }).click();
  await expect(dialog).toBeHidden();
}
