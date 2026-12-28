import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  screenSizeOf,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  tokenColour,
} from "./fixtures.ts";

const FOLDER = {
  id: "24",
  kind: "linked",
  name: "Sample Reading Shelf",
  location: "/media/Sample Reading Shelf",
  isAvailable: true,
} as const;
const FOLDER_MODE = "omnileaf.readingMode.folder.24";
const EDGE_PX = 16;
const NARROW_PHONE = { width: 320, height: 640 };

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    libraryFolders: () => ({ folders: [FOLDER], next: null }),
  },
});

const asker = (page: Page): Locator =>
  page.getByRole("button", { name: `Reading order for ${FOLDER.name}` });

const savedOrder = (page: Page): Promise<string | null> =>
  page.evaluate((key) => localStorage.getItem(key), FOLDER_MODE);

async function openReadingOrder(page: Page): Promise<Locator> {
  await asker(page).tap();
  const dialog = page.getByRole("dialog", { name: "Reading order" });
  await settle(dialog);
  return dialog;
}

test.describe(
  "a folder's reading order on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(
        platform !== "android" || screenSizeOf(page) !== "phone",
        "an Android phone's own page",
      );
      await page.goto("/settings/library");
    });

    test("fills the screen, with the chosen order filled and one button at the foot", async ({
      page,
    }) => {
      const dialog = await openReadingOrder(page);
      const screen = await page.evaluate(() => ({
        width: innerWidth,
        height: innerHeight,
      }));

      expect(await boxOf(dialog)).toEqual({ x: 0, y: 0, ...screen });
      const manga = dialog.getByRole("radio", { name: /^Manga/ });
      await expect(manga).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await manga.tap();
      await expect(manga).toHaveCSS(
        "background-color",
        await tokenColour(page, "--color-accent-soft"),
      );
      const done = await boxOf(
        dialog.getByRole("button", { name: "Done", exact: true }),
      );
      expect(done.x).toBeCloseTo(EDGE_PX, 0);
      expect(done.width).toBeCloseTo(screen.width - 2 * EDGE_PX, 0);
      await expect(dialog.getByRole("button")).toHaveCount(2);
      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test("keeps a new order with Done and the old one with the back arrow", async ({
      page,
    }) => {
      const dialog = await openReadingOrder(page);
      await dialog.getByRole("radio", { name: /^Manga/ }).tap();
      await dialog.getByRole("button", { name: "Done", exact: true }).tap();
      await expect(dialog).toHaveCount(0);
      expect(await savedOrder(page)).toBe("rightToLeft");

      await openReadingOrder(page);
      await expect(dialog.getByRole("radio", { name: /^Manga/ })).toBeChecked();
      await dialog.getByRole("radio", { name: /^Comics/ }).tap();
      await dialog.getByRole("button", { name: "Back", exact: true }).tap();

      await expect(dialog).toHaveCount(0);
      expect(await savedOrder(page)).toBe("rightToLeft");
      await expect(asker(page)).toBeFocused();
    });

    test.describe("on a narrow phone at the largest text", () => {
      test.use({ viewport: NARROW_PHONE });

      test("scrolls to every order above a Done that stays put", async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        const dialog = await openReadingOrder(page);
        const done = dialog.getByRole("button", { name: "Done", exact: true });
        const vertical = dialog.getByRole("radio", {
          name: /^Vertical scroll/,
        });
        await vertical.scrollIntoViewIfNeeded();

        await expect(vertical).toBeInViewport({ ratio: 1 });
        await expect(done).toBeInViewport({ ratio: 1 });
        const last = await boxOf(vertical);
        expect(last.y + last.height).toBeLessThanOrEqual((await boxOf(done)).y);
        expect(await sidewaysOverflow(page)).toEqual([]);
      });
    });
  },
);
