import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  READER_MORE,
  readerBackend,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { devToolsFinger } from "./touch-finger.ts";

const SMALL_PHONE = { width: 320, height: 640 };
const FINGER_STEPS = 8;
const PULL_PX = 260;

async function pullFrom(target: Locator, by: number): Promise<void> {
  const { x, y, width, height } = await boxOf(target);
  const finger = await devToolsFinger(
    target.page(),
    { x: x + width / 2, y: y + height / 2 },
    { steps: FINGER_STEPS },
  );
  await finger.to(0, by);
  await finger.release();
}

test.describe(
  "the reader's More sheet on a small Android phone",
  { tag: "@native" },
  () => {
    test.use({
      viewport: SMALL_PHONE,
      backend: readerBackend(DEFAULT_BACKEND),
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's phone sheet");
    });

    async function openMore(page: Page): Promise<Locator> {
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await waitForTheBook(page);
      await page.getByRole("button", { name: READER_MORE }).click();
      const sheet = page.getByRole("dialog");
      await settle(sheet);
      return sheet;
    }

    test("scrolls under a finger to its last action at the largest text", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      const sheet = await openMore(page);
      const last = sheet.getByRole("menuitem", { name: "Back to the library" });
      await expect(last).not.toBeInViewport({ ratio: 1 });

      await pullFrom(sheet.getByRole("menuitem").nth(2), -PULL_PX);

      await expect(last).toBeInViewport({ ratio: 1 });
      await last.tap();
      await expect(page).toHaveURL("/");
    });

    test("still closes when its actions fit and are pulled down", async ({
      page,
    }) => {
      const sheet = await openMore(page);

      await pullFrom(sheet.getByRole("menuitem").first(), PULL_PX);

      await expect(sheet).toHaveCount(0);
    });
  },
);
