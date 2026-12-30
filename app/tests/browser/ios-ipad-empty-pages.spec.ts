import type { Locator, Page } from "@playwright/test";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const IPAD: FakeBackend = { ...DEFAULT_BACKEND, ...onPlatform("ios").backend };
const ICON = 41;
const TITLE = "22px";
const LARGE_BUTTON = 50;

function failure(): never {
  throw new CommandFailure({
    code: "internal",
    message: "the catalog couldn't be read",
  });
}

const PAGES = [
  {
    name: "an empty library",
    backend: IPAD,
    path: "/",
    title: "Your library is empty",
    action: "Add a folder",
    fill: "--native-color-button-primary",
  },
  {
    name: "a library that can't be read",
    backend: { ...IPAD, librarySeries: failure },
    path: "/",
    title: "Couldn’t load your library. Try again later.",
    action: "Try again",
    fill: "--native-color-button-secondary",
  },
  {
    name: "a creator without a series",
    backend: { ...IPAD, creatorSeries: () => [] },
    path: "/creator/Nobody",
    title: "No series by Nobody in your library",
    action: "Back to the library",
    fill: "--native-color-button-secondary",
  },
  {
    name: "a series without books",
    backend: { ...new FakeShelf([]).backend(), appInfo: IPAD.appInfo },
    path: `/series/${SERIES_ID}`,
    title: "No books in this series",
    action: "Rescan the folder",
    fill: "--native-color-button-primary",
  },
] as const;

testOnlyInItsWebview("ios");
test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

function empty(page: Page): Locator {
  return page.locator("[data-slot=empty]").filter({ visible: true }).first();
}

for (const { name, backend, path, title, action, fill } of PAGES) {
  test.describe(name, () => {
    test.use({ backend });

    test("draws a bare accent glyph over large words and a capsule on an iPad", async ({
      page,
    }) => {
      await page.goto(path);
      await expect(empty(page)).toContainText(title);
      const media = empty(page).locator("[data-slot=empty-media]");
      const button = empty(page)
        .getByRole("button", { name: action })
        .or(empty(page).getByRole("link", { name: action }));

      expect((await boxOf(media)).width).toBeCloseTo(ICON, 0);
      await expect(media).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(media).toHaveCSS(
        "color",
        await tokenColour(page, "--color-accent"),
      );
      await expect(empty(page).getByText(title)).toHaveCSS("font-size", TITLE);
      expect((await boxOf(button)).height).toBe(LARGE_BUTTON);
      await expect(button).toHaveCSS(
        "background-color",
        await tokenColour(page, fill),
      );
      expect(await accessibilityViolations(page)).toEqual([]);
    });
  });
}
