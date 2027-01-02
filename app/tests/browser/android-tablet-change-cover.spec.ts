import type { Locator, Page } from "@playwright/test";

import {
  coverPage,
  openCoverBooks,
  openCoverPhone,
  openCoverSheet,
  placing,
} from "./change-cover.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { pressBack } from "./shell-backs.ts";

const SIDEWAYS = { width: 1280, height: 800 };
const UPRIGHT = { width: 800, height: 1280 };
const WIDEST_DIALOG = 560;
const BUTTONS_WIDTH = 470;
const BOOKS_WIDTH = 320;

function pages(page: Page): Locator {
  return page.getByRole("list", { name: "Pages" });
}

function bookRow(page: Page, name: RegExp): Locator {
  return page
    .getByRole("list", { name: "Books" })
    .last()
    .getByRole("button", { name });
}

/** How many pages stand in the first row. */
async function columns(page: Page): Promise<number> {
  const tops = await pages(page)
    .getByRole("button")
    .evaluateAll((cells) =>
      cells.map((cell) => Math.round(cell.getBoundingClientRect().top)),
    );
  return tops.filter((top) => top === tops[0]).length;
}

async function openPagesBesideBooks(page: Page): Promise<void> {
  const sheet = await openCoverSheet(page);
  await sheet.getByRole("button", { name: "Choose a page" }).tap();
  await settle(coverPage(page, "Choose a page"));
  await expect(pages(page).getByRole("button").first()).toBeVisible();
}

test.describe(
  "changing a cover on an Android tablet on its side",
  { tag: "@native" },
  () => {
    test.use({ viewport: SIDEWAYS });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android tablets");
    });

    test("asks in a dialog, which Cancel closes", async ({ context }) => {
      const { page } = await openCoverPhone(context);

      const dialog = await openCoverSheet(page);
      const box = await boxOf(dialog);

      expect(box.width).toBeLessThanOrEqual(WIDEST_DIALOG);
      expect(box.x + box.width / 2).toBeCloseTo(SIDEWAYS.width / 2, 0);
      expect(box.y + box.height).toBeLessThan(SIDEWAYS.height);
      expect(await accessibilityViolations(page)).toEqual([]);
      await dialog.getByRole("button", { name: "Cancel" }).tap();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("shows the books beside the pages of the one chosen, on one screen", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      await openPagesBesideBooks(page);

      const first = bookRow(page, /^Volume 1/u);
      const third = bookRow(page, /^Volume 3/u);
      await expect(first).toHaveAttribute("aria-current", "true");
      expect(await columns(page)).toBe(6);
      const list = await boxOf(pages(page));
      expect(list.x).toBeCloseTo(BOOKS_WIDTH, 0);
      await third.tap();

      await expect(third).toHaveAttribute("aria-current", "true");
      await expect(first).not.toHaveAttribute("aria-current");
      await expect(
        coverPage(page, "Choose a page").getByRole("heading", { level: 2 }),
      ).toHaveText("Choose a page");
      expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
      expect(await accessibilityViolations(page)).toEqual([]);
      await pressBack(page);
      await expect(coverPage(page, "Change cover")).toBeVisible();
      await expect(pages(page)).toHaveCount(0);
    });

    test("dims a book that is gone and keeps the pages shown", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      await openPagesBesideBooks(page);

      const gone = bookRow(page, /^Volume 6/u);
      await expect(gone).toBeDisabled();
      await gone.tap({ force: true });

      await expect(bookRow(page, /^Volume 1/u)).toHaveAttribute(
        "aria-current",
        "true",
      );
    });

    test("places a page over the whole window with its buttons together in the middle", async ({
      context,
    }) => {
      const { page, covers } = await openCoverPhone(context);
      await openPagesBesideBooks(page);
      await pages(page)
        .getByRole("button", { name: "Page 3", exact: true })
        .tap();
      const placer = await placing(page);

      const set = placer.getByRole("button", { name: "Set cover" });
      const box = await boxOf(set);
      const stage = await boxOf(page.locator("[data-cover-stage]"));
      expect(box.width).toBeCloseTo(BUTTONS_WIDTH, 0);
      expect(box.x + box.width / 2).toBeCloseTo(SIDEWAYS.width / 2, 0);
      expect(stage.width).toBeCloseTo(SIDEWAYS.width, 0);
      await set.tap();

      await expect(
        page.getByText("Cover changed", { exact: true }),
      ).toBeVisible();
      expect(covers).toMatchObject([{ kind: "page" }]);
    });

    test("keeps to one screen at a time once the tablet is turned upright, and back", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      await openPagesBesideBooks(page);

      await page.setViewportSize(UPRIGHT);
      await expect(page.getByRole("list", { name: "Books" })).toHaveCount(0);
      await expect(pages(page)).toBeVisible();
      await pressBack(page);
      await expect(coverPage(page, "Choose a book")).toBeVisible();
      await page.setViewportSize(SIDEWAYS);

      await expect(coverPage(page, "Choose a page")).toBeVisible();
      await expect(pages(page)).toBeVisible();
    });
  },
);

test.describe(
  "changing a cover on an upright Android tablet",
  { tag: "@native" },
  () => {
    test.use({ viewport: UPRIGHT });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android tablets");
    });

    test("asks in the phone's sheet", async ({ context }) => {
      const { page } = await openCoverPhone(context);

      const sheet = await openCoverSheet(page);
      const box = await boxOf(sheet);

      expect(box.y + box.height).toBeCloseTo(UPRIGHT.height, 0);
      await expect(sheet.getByRole("button", { name: "Cancel" })).toHaveCount(
        0,
      );
    });

    test("goes through the phone's two screens, with five pages a row", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      const books = await openCoverBooks(page);

      await expect(pages(page)).toHaveCount(0);
      await books.getByRole("button", { name: /^Volume 3/u }).tap();
      await settle(coverPage(page, "Choose a page"));

      await expect(pages(page).getByRole("button").first()).toBeVisible();
      expect(await columns(page)).toBe(5);
      await pressBack(page);
      await expect(coverPage(page, "Choose a book")).toBeVisible();
    });
  },
);
