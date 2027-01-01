import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import {
  BOOK_ID,
  NOT_STARTED,
  readerBackend,
  readerBook,
  READER_MORE,
  servePages,
} from "./reader-book.ts";
import { textStart } from "./text-start.ts";

const HELD = [
  { held: "upright", size: { width: 834, height: 1194 }, role: "dialog" },
  {
    held: "on its side",
    size: { width: 1180, height: 820 },
    role: "complementary",
  },
] as const;
const SETTINGS = "Reading settings";

test.use({
  platform: "ios",
  hasTouch: true,
  isMobile: true,
  backend: {
    ...readerBackend(DEFAULT_BACKEND),
    appInfo: onPlatform("ios").backend.appInfo,
    openBook: () => ({ ...readerBook(NOT_STARTED), bookmarkedPages: [] }),
  },
});

testOnlyInItsWebview("ios");

test.beforeEach(async ({ page }) => {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.getByRole("button", { name: READER_MORE })).toBeVisible();
});

function opener(page: Page): Locator {
  return page.getByRole("button", { name: SETTINGS, exact: true });
}

for (const { held, size, role } of HELD) {
  test.describe(`the reading settings on an iPad ${held}`, () => {
    test.use({ viewport: size, screen: size });

    async function openSettings(page: Page): Promise<Locator> {
      await opener(page).tap();
      const settings = page.getByRole(role, { name: SETTINGS });
      await expect(settings).toBeVisible();
      await settle(settings);
      return settings;
    }

    test("holds the bookmark notes in a tab of their own", async ({ page }) => {
      const settings = await openSettings(page);
      await expect(
        settings.getByRole("button", { name: "Bookmark notes" }),
      ).toHaveCount(0);

      await settings.getByRole("tab", { name: "Notes" }).tap();

      await expect(
        settings.getByRole("button", { name: "Add bookmark" }),
      ).toBeVisible();
    });

    test("starts the line for no saved pages under its heading", async ({
      page,
    }) => {
      const settings = await openSettings(page);
      await settings.getByRole("tab", { name: "Notes" }).tap();

      const heading = await textStart(
        settings.getByRole("heading", { name: "Bookmarks in this volume" }),
      );
      const line = await textStart(
        settings.getByText("Your saved pages will appear here."),
      );

      expect(line).toBeCloseTo(heading, 0);
    });

    test("hands the focus back to its button after Done", async ({ page }) => {
      const settings = await openSettings(page);
      await settings.getByRole("button", { name: "Done", exact: true }).focus();
      await page.keyboard.press("Enter");

      await expect(settings).toBeHidden();
      await expect(opener(page)).toBeFocused();
    });

    test("moves between its tabs with the arrow keys", async ({ page }) => {
      const settings = await openSettings(page);
      await settings.getByRole("tab", { name: "Page" }).focus();
      await page.keyboard.press("ArrowRight");

      await expect(
        settings.getByRole("tab", { name: "Controls" }),
      ).toHaveAttribute("aria-selected", "true");
    });

    test("has no accessibility violations in any tab", async ({ page }) => {
      const settings = await openSettings(page);
      for (const tab of ["Page", "Controls", "Session", "Notes"]) {
        await settings.getByRole("tab", { name: tab }).tap();

        expect(await accessibilityViolations(page)).toEqual([]);
      }
    });
  });
}

test.describe("the page behind an iPad's upright settings", () => {
  test.use({ viewport: HELD[0].size, screen: HELD[0].size });

  test("shows whole above the sheet", async ({ page }) => {
    await opener(page).tap();
    const sheet = page.getByRole("dialog", { name: SETTINGS });
    await expect(sheet).toBeVisible();
    await settle(sheet);

    await expect
      .poll(async () => {
        const shown = await boxOf(page.locator("main img").first());
        return shown.y + shown.height;
      })
      .toBeLessThanOrEqual((await boxOf(sheet)).y);
  });
});
