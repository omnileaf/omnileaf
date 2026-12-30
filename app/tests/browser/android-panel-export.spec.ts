import type { Locator, Page } from "@playwright/test";

import {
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
import {
  cropDialog,
  croppingBackend,
  deliveryButton,
  openCrop,
  openReview,
  reviewDialog,
} from "./panel-export.ts";
import { BOOK_ID, READER_MORE, servePages } from "./reader-book.ts";

const EDGE_PX = 16;
const NARROW_PHONE = { width: 320, height: 640 };
const PICTURE_SHARE = 0.5;
const TABLETS = [
  { width: 820, height: 1180 },
  { width: 1280, height: 800 },
] as const;
const TABLET_BUTTON = 470;

test.use({ backend: croppingBackend(DEFAULT_BACKEND) });

function screenOf(page: Page): Promise<{ width: number; height: number }> {
  return page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
}

async function expectWholeScreen(page: Page, dialog: Locator): Promise<void> {
  const { width, height } = await screenOf(page);
  expect(await boxOf(dialog)).toEqual({ x: 0, y: 0, width, height });
}

async function expectInTheMiddle(page: Page, button: Locator): Promise<void> {
  const { width: screen } = await screenOf(page);
  const { x, width } = await boxOf(button);
  expect(width).toBeCloseTo(TABLET_BUTTON, 0);
  expect(x).toBeCloseTo((screen - TABLET_BUTTON) / 2, 0);
}

async function expectFullWidth(page: Page, button: Locator): Promise<void> {
  const { width } = await screenOf(page);
  const box = await boxOf(button);
  expect(box.x).toBeCloseTo(EDGE_PX, 0);
  expect(box.width).toBeCloseTo(width - 2 * EDGE_PX, 0);
}

test.describe("saving a panel on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(async ({ page, platform }) => {
    test.skip(
      platform !== "android" || screenSizeOf(page) !== "phone",
      "an Android phone's own pages",
    );
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
  });

  test("chooses the area on a page of its own", async ({ page }) => {
    const dialog = await openCrop(page);
    const accent = await tokenColour(page, "--color-accent");

    await expectWholeScreen(page, dialog);
    await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await expectFullWidth(
      page,
      dialog.getByRole("button", { name: "Review crop" }),
    );
    const heading = await boxOf(dialog.getByRole("heading"));
    const back = await boxOf(dialog.getByRole("button", { name: "Back" }));
    expect(heading.x).toBeGreaterThanOrEqual(back.x + back.width);
    const words = await boxOf(
      dialog.getByText("Drag on the page or move the corners."),
    );
    const picture = await boxOf(dialog.locator("[data-panel-crop-surface]"));
    expect(picture.y).toBeGreaterThan(words.y + words.height);
    expect(picture.height).toBeGreaterThan(
      (await screenOf(page)).height * PICTURE_SHARE,
    );
    await expect(dialog.locator("[data-panel-crop-selection]")).toHaveCSS(
      "outline-color",
      accent,
    );
    await expect(
      dialog.getByRole("button", { name: "Top left corner" }).locator("span"),
    ).toHaveCSS("background-color", accent);
  });

  test("reviews the crop on a page of its own", async ({ page }) => {
    const review = await openReview(page);
    await settle(review);
    const save = review.getByRole("button", {
      name: "Save image",
      exact: true,
    });
    const share = review.getByRole("button", {
      name: "Share image",
      exact: true,
    });

    await expectWholeScreen(page, review);
    await expectFullWidth(page, save);
    await expectFullWidth(page, share);
    expect((await boxOf(share)).y).toBeGreaterThan((await boxOf(save)).y);
    await expect(share).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(review.getByRole("button", { name: "Edit" })).toHaveCount(0);
  });

  test("goes back from the review to the area, then to the book", async ({
    page,
  }) => {
    const review = await openReview(page);
    await settle(review);

    await review.getByRole("button", { name: "Back" }).tap();
    await expect(cropDialog(page)).toBeVisible();
    await expect(reviewDialog(page)).toHaveCount(0);
    await cropDialog(page).getByRole("button", { name: "Back" }).tap();

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: READER_MORE })).toBeFocused();
  });

  test.describe("on a narrow phone at the largest text", () => {
    test.use({ viewport: NARROW_PHONE });

    test("keeps every button and the picture on the screen", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      const dialog = await openCrop(page);

      expect(await sidewaysOverflow(page)).toEqual([]);
      const reviewButton = dialog.getByRole("button", {
        name: "Review crop",
      });
      await expect(reviewButton).toBeInViewport({ ratio: 1 });
      await expect(dialog.locator("[data-panel-crop-surface]")).toBeInViewport({
        ratio: 1,
      });
      await reviewButton.tap();
      const review = reviewDialog(page);
      await expect(deliveryButton(review, "Save")).toBeInViewport({
        ratio: 1,
      });
      await expect(deliveryButton(review, "Share")).toBeInViewport({
        ratio: 1,
      });
    });
  });
});

for (const tablet of TABLETS) {
  test.describe(
    `saving a panel on an Android tablet ${String(tablet.width)}px wide`,
    { tag: "@native" },
    () => {
      test.use({ viewport: tablet });
      test.beforeEach(async ({ page, platform }) => {
        test.skip(platform !== "android", "an Android tablet's own pages");
        await servePages(page);
        await page.goto(`/read/${BOOK_ID}`);
      });

      test("chooses the area on the whole screen", async ({ page }) => {
        const dialog = await openCrop(page);
        await settle(dialog);

        await expectWholeScreen(page, dialog);
        await expect(
          dialog.getByRole("button", { name: "Cancel" }),
        ).toHaveCount(0);
        await expectInTheMiddle(
          page,
          dialog.getByRole("button", { name: "Review crop" }),
        );
        const picture = await boxOf(
          dialog.locator("[data-panel-crop-surface]"),
        );
        expect(picture.height).toBeGreaterThan(tablet.height * PICTURE_SHARE);
      });

      test("reviews the crop with Share under Save, then goes back a step at a time", async ({
        page,
      }) => {
        const review = await openReview(page);
        await settle(review);
        const save = review.getByRole("button", {
          name: "Save image",
          exact: true,
        });
        const share = review.getByRole("button", {
          name: "Share image",
          exact: true,
        });

        await expectWholeScreen(page, review);
        await expectInTheMiddle(page, save);
        await expectInTheMiddle(page, share);
        expect((await boxOf(share)).y).toBeGreaterThan((await boxOf(save)).y);
        await review.getByRole("button", { name: "Back" }).tap();
        await expect(cropDialog(page)).toBeVisible();
        await cropDialog(page).getByRole("button", { name: "Back" }).tap();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      });

      test("keeps every button and the picture on the screen at the largest text", async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        const review = await openReview(page);
        await settle(review);

        expect(await sidewaysOverflow(page)).toEqual([]);
        for (const delivery of ["Save", "Share"] as const) {
          await expect(deliveryButton(review, delivery)).toBeInViewport({
            ratio: 1,
          });
        }
      });
    },
  );
}
