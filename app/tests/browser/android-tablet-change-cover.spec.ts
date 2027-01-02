import type { Locator, Page } from "@playwright/test";

import {
  COVER_SERIES,
  coverFrame,
  coverPage,
  openCoverBooks,
  openCoverPhone,
  openCoverSheet,
  openSeriesMenu,
  placing,
} from "./change-cover.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { readRightToLeft } from "./right-to-left.ts";
import { pressBack } from "./shell-backs.ts";
import { overlaps, textClippedUnmarked } from "./text-fit.ts";

const SIDEWAYS = { width: 1280, height: 800 };
const UPRIGHT = { width: 800, height: 1280 };
const WIDEST_DIALOG = 560;
const BUTTONS_WIDTH = 470;
const BOOKS_WIDTH = 320;
const COVER_HEIGHT_PER_WIDTH = 1.5;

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

async function placeFirstPage(page: Page): Promise<void> {
  await openPagesBesideBooks(page);
  await pages(page).getByRole("button", { name: "Page 1", exact: true }).tap();
  await placing(page);
}

const SCREENS = [
  { screen: "the dialog", open: openCoverSheet },
  { screen: "the books and pages", open: openPagesBesideBooks },
  { screen: "the placing", open: placeFirstPage },
] as const;

async function openEditDialog(page: Page): Promise<Locator> {
  await page.goto(`/series/${COVER_SERIES}`);
  await (
    await openSeriesMenu(page)
  )
    .getByRole("menuitem", { name: "Edit details…" })
    .tap();
  const editor = page.getByRole("dialog", { name: "Edit details" });
  await settle(editor);
  return editor;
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
      const cancel = dialog.getByRole("button", { name: "Cancel" });
      await expect(cancel).toHaveCSS("padding-inline-end", "12px");
      await cancel.tap();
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

    for (const { screen, open } of SCREENS) {
      test(`keeps every word of ${screen} whole at the largest text`, async ({
        context,
      }) => {
        const { page } = await openCoverPhone(context);
        await setTextScale(page, LARGEST_TEXT_SCALE);

        await open(page);

        expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
        expect(await textClippedUnmarked(page)).toEqual([]);
        expect(await overlaps(page)).toEqual([]);
      });
    }

    test("keeps the frame a cover's shape and Set cover in reach at the largest text", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      await setTextScale(page, LARGEST_TEXT_SCALE);

      await placeFirstPage(page);

      const { width, height } = await boxOf(coverFrame(page));
      expect(height / width).toBeCloseTo(COVER_HEIGHT_PER_WIDTH, 2);
      const set = page.getByRole("button", { name: "Set cover" });
      await set.scrollIntoViewIfNeeded();
      await expect(set).toBeInViewport({ ratio: 1 });
    });

    test("puts the books on the right of their pages when read right to left", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      await readRightToLeft(page);
      await openPagesBesideBooks(page);

      const book = await boxOf(bookRow(page, /^Volume 1/u));
      const first = await boxOf(pages(page).getByRole("button").first());
      const second = await boxOf(pages(page).getByRole("button").nth(1));

      expect(book.x).toBeGreaterThanOrEqual(SIDEWAYS.width - BOOKS_WIDTH);
      expect(first.x + first.width).toBeLessThan(book.x);
      expect(second.x).toBeLessThan(first.x);
      expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
    });

    test("keeps a placed cover with the other edits in the Edit details dialog, until Save", async ({
      context,
    }) => {
      const { page, covers } = await openCoverPhone(context);
      const editor = await openEditDialog(page);
      await editor
        .getByRole("textbox", { name: "Title" })
        .fill("The Harbour Gate");
      const field = editor.getByRole("group", { name: "Cover" });
      await field.getByRole("button", { name: "Change cover" }).tap();
      await coverPage(page, "Change cover")
        .getByRole("button", { name: "Choose a page" })
        .tap();
      await settle(coverPage(page, "Choose a page"));
      await pages(page)
        .getByRole("button", { name: "Page 2", exact: true })
        .tap();
      await (
        await placing(page)
      )
        .getByRole("button", { name: "Set cover" })
        .tap();

      await expect(coverPage(page, "Place the cover")).toHaveCount(0);
      await expect(field.getByText("Edited")).toBeVisible();
      await expect(editor.getByRole("textbox", { name: "Title" })).toHaveValue(
        "The Harbour Gate",
      );
      expect(covers).toEqual([]);
      expect(await accessibilityViolations(page)).toEqual([]);
      await editor.getByRole("button", { name: "Save", exact: true }).tap();
      await expect(editor).toHaveCount(0);

      await expect(
        (await openEditDialog(page))
          .getByRole("group", { name: "Cover" })
          .getByText("Edited"),
      ).toBeVisible();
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
