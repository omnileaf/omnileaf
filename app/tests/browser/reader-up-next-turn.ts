import { expect, type Locator, type Page } from "@playwright/test";

import { settle } from "./fixtures.ts";
import { BOOK_TITLE } from "./reader-book.ts";

export const FINISHED = `${BOOK_TITLE} finished`;

export function upNext(page: Page): Locator {
  return page.getByRole("heading", { level: 2, name: FINISHED });
}

/** Turns from the last page and returns once Up next has slid in, since a press on a page still moving can be let go off its button. */
export async function turnToUpNext(page: Page): Promise<void> {
  await page.keyboard.press("ArrowRight");
  await expect(upNext(page)).toBeVisible();
  await settle(page.getByRole("main"));
}
