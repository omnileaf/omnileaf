import type { Locator, Page } from "@playwright/test";

import { seriesTitle } from "./history-entries.ts";

/** The button that opens a day's other books of one series; an Android phone's row opens the latest book instead, so its button names the books alone. */
export function groupToggle(
  within: Page | Locator,
  series: number,
  books: number,
): Locator {
  const title = seriesTitle(series);
  const count = `${String(books)} books`;
  return within.getByRole("button", {
    name: new RegExp(`^(?:${title} ${count}|${count} in ${title}$)`, "u"),
  });
}
