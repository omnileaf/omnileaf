import type { Page } from "@playwright/test";

import { settle } from "./fixtures.ts";

/** Waits for the sheet, menu or settings panel just opened to stop moving, since a row that slides between the press and the release loses the click. */
export async function panelAtRest(page: Page): Promise<void> {
  await settle(
    page
      .getByRole("dialog")
      .or(page.getByRole("menu"))
      .or(page.getByRole("complementary", { name: "Reading settings" }))
      .first(),
  );
}
