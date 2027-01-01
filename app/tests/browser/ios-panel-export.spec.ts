import type { Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import {
  croppingBackend,
  deliveryButton,
  expectCropReached,
  openMore,
  openReview,
  refusingBackend,
} from "./panel-export.ts";
import {
  BOOK_ID,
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
const ON_IOS = {
  ...readerBackend(DEFAULT_BACKEND),
  appInfo: () => fakeAppInfo("ios"),
};

testOnlyInItsWebview("ios");

test.use({ platform: "ios", hasTouch: true, isMobile: true });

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
        });
      });
    }
  });
}
