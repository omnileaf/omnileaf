import type { Page } from "@playwright/test";

import { BackSwipes, moved, started } from "./back-swipe.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import {
  cropDialog,
  croppingBackend,
  deliveryButton,
  expectCropReached,
  openCrop,
  openMore,
  openReview,
  refusingBackend,
  reviewDialog,
} from "./panel-export.ts";
import {
  BOOK_ID,
  READER_MORE,
  readerBackend,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";

const HOME_INDICATOR = 21;
const SAVE_A_PANEL = "Save a panel";
const DEVICES = {
  iPhone: { width: 390, height: 844 },
  "iPad upright": { width: 834, height: 1194 },
  "iPad on its side": { width: 1194, height: 834 },
};
const EDGE = 16;
const WIDEST_BUTTON = 470;
const LARGE_BUTTON = 50;
const PAST_HALFWAY = 0.7;
const backSwipes = new BackSwipes();
const ON_IOS = {
  ...readerBackend(DEFAULT_BACKEND),
  appInfo: () => fakeAppInfo("ios"),
  watchBackSwipes: backSwipes.watch,
};

testOnlyInItsWebview("ios");

test.use({ platform: "ios", hasTouch: true, isMobile: true });

test.beforeEach(() => {
  backSwipes.forget();
});

async function openReader(page: Page): Promise<void> {
  await page.addInitScript((home) => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.setProperty(
        "--system-inset-bottom",
        `${String(home)}px`,
      );
    });
  }, HOME_INDICATOR);
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
}

async function rowsOfMore(page: Page): Promise<string[]> {
  await openMore(page);
  const open = page.getByRole("dialog").or(page.getByRole("menu")).first();
  const rows = open.getByRole("button").or(open.getByRole("menuitem"));
  return (await rows.allInnerTexts()).map((row) => row.trim());
}

for (const [device, viewport] of Object.entries(DEVICES)) {
  test.describe(`on an ${device}`, () => {
    test.use({ viewport, screen: viewport, backend: croppingBackend(ON_IOS) });

    test("offers Save a panel after the rows about the page, as Android does", async ({
      page,
    }) => {
      await openReader(page);

      const rows = await rowsOfMore(page);

      expect(rows.filter((row) => row === SAVE_A_PANEL)).toHaveLength(1);
      expect(rows[rows.indexOf(SAVE_A_PANEL) - 1]).toBe("Split spread");
    });

    test("chooses the area on a page of its own", async ({ page }) => {
      await openReader(page);

      const dialog = await openCrop(page);

      const accent = await tokenColour(page, "--color-accent");
      expect(await boxOf(dialog)).toEqual({ x: 0, y: 0, ...viewport });
      await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(
        0,
      );
      const back = await boxOf(dialog.getByRole("button", { name: "Back" }));
      expect(back.x).toBe(EDGE);
      const heading = await boxOf(dialog.getByRole("heading"));
      expect(heading.x + heading.width / 2).toBeCloseTo(viewport.width / 2, 0);
      expect(heading.y + heading.height / 2).toBeCloseTo(
        back.y + back.height / 2,
        0,
      );
      const words = await boxOf(
        dialog.getByText("Drag on the page or move the corners."),
      );
      expect(words.x + words.width / 2).toBeCloseTo(viewport.width / 2, 0);
      const picture = await boxOf(dialog.locator("[data-panel-crop-surface]"));
      expect(picture.y).toBeGreaterThan(words.y + words.height);
      expect(picture.height).toBeGreaterThan(viewport.height / 2);
      const button = await boxOf(
        dialog.getByRole("button", { name: "Review crop" }),
      );
      const width = Math.min(viewport.width - 2 * EDGE, WIDEST_BUTTON);
      expect(button.width).toBeCloseTo(width, 0);
      expect(button.x).toBeCloseTo((viewport.width - width) / 2, 0);
      expect(button.height).toBeCloseTo(LARGE_BUTTON, 0);
      await expect(dialog.locator("[data-panel-crop-selection]")).toHaveCSS(
        "outline-color",
        accent,
      );
    });

    test("reviews the crop with Share image under Save image", async ({
      page,
    }) => {
      await openReader(page);

      const review = await openReview(page);

      await settle(review);
      expect(await boxOf(review)).toEqual({ x: 0, y: 0, ...viewport });
      const save = review.getByRole("button", {
        name: "Save image",
        exact: true,
      });
      const share = review.getByRole("button", {
        name: "Share image",
        exact: true,
      });
      const [above, below] = [await boxOf(save), await boxOf(share)];
      expect(below).toEqual({ ...above, y: below.y });
      expect(below.y).toBeGreaterThanOrEqual(above.y + above.height);
      await expect(share).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    });

    for (const way of ["Back", "Escape", "a swipe from the edge"] as const) {
      test(`leaves the review for the area and the area for the book with ${way}`, async ({
        page,
      }) => {
        test.skip(
          way === "a swipe from the edge" && device !== "iPhone",
          "only an iPhone's reader follows a swipe from the edge",
        );
        await openReader(page);
        const leave = async (): Promise<void> => {
          if (way === "Back") {
            await page.getByRole("button", { name: "Back", exact: true }).tap();
          } else if (way === "Escape") {
            await page.keyboard.press("Escape");
          } else {
            await backSwipes.send(started(), moved(PAST_HALFWAY), {
              kind: "released",
              progress: PAST_HALFWAY,
              velocity: 0,
            });
          }
        };
        await settle(await openReview(page));

        await leave();
        await expect(cropDialog(page)).toBeVisible();
        await expect(reviewDialog(page)).toHaveCount(0);
        await settle(cropDialog(page));
        await leave();

        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}`));
        await expect(
          page.getByRole("button", { name: READER_MORE }),
        ).toBeFocused();
      });
    }

    test("offers to save and to share the crop", async ({ page }) => {
      await openReader(page);

      const review = await openReview(page);

      await expect(deliveryButton(review, "Save")).toBeEnabled();
      await expect(deliveryButton(review, "Share")).toBeEnabled();
    });

    for (const scale of [1, LARGEST_TEXT_SCALE]) {
      test.describe(`with text at ${String(scale)}`, () => {
        test.use({ backend: refusingBackend(ON_IOS) });

        test("reaches every button of the crop and the words of a refused save", async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await openReader(page);

          await expectCropReached(page, HOME_INDICATOR);
          expect(await sidewaysOverflow(page)).toEqual([]);
        });
      });
    }
  });
}
