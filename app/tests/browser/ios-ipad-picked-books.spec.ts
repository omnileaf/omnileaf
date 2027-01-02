import type { Locator, Page } from "@playwright/test";

import {
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const SHELF = new FakeShelf([{ state: "notStarted" }, { state: "read" }]);

testOnlyInItsWebview("ios");
test.use({
  platform: "ios",
  backend: { ...SHELF.backend(), appInfo: () => fakeAppInfo("ios") },
});
test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

function action(page: Page, name: string): Locator {
  return page
    .getByRole("group", { name: "Selected books" })
    .getByRole("button", { name, exact: true });
}

async function pickFirstBook(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await page
    .getByRole("list", { name: "Books" })
    .getByRole("listitem")
    .first()
    .getByRole("button", { name: /^More for/u })
    .click();
  await panelAtRest(page);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Select", exact: true })
    .click();
  await expect(action(page, "Delete")).toBeVisible();
}

for (const colorScheme of ["light", "dark"] as const) {
  for (const contrast of ["no-preference", "more"] as const) {
    test(`draws only Delete in red for picked books, in ${colorScheme} with contrast ${contrast}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme, contrast });
      await pickFirstBook(page);

      await expect(action(page, "Delete")).toHaveCSS(
        "color",
        await tokenColour(page, "--color-danger"),
      );
      await expect(action(page, "Mark read")).toHaveCSS(
        "color",
        await tokenColour(page, "--color-foreground"),
      );
    });
  }
}
