import type { Locator, Page } from "@playwright/test";

import { fakeProtocolRoute } from "./fake-backend.ts";
import {
  boxOf,
  expect,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import {
  BOOK_ID,
  NOT_STARTED,
  pressControl,
  readerBook,
} from "./reader-book.ts";

const LANDSCAPE = { width: 720, height: 360 };
/** An iPhone held sideways opens the settings nearly to the top, so iOS has an iPad's window here. */
const WINDOWS = {
  linux: { width: 360, height: 480 },
  macos: { width: 360, height: 480 },
  ios: { width: 700, height: 760 },
  android: { width: 700, height: 480 },
} as const;
const CLOSE_BUTTON = {
  linux: "Done",
  macos: "Done",
  ios: "Done",
  android: "Close reading settings",
} as const;
const ARTWORK =
  '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="360"><rect width="720" height="360" fill="#f4f1ea"/><path d="M0 360 360 0l360 360Z" fill="#364e67"/></svg>';

function drawer(page: Page): Locator {
  return page.getByRole("dialog", { name: "Reading settings" });
}

async function expectPreview(
  page: Page,
  artwork: Locator,
  originalWidth: number,
): Promise<void> {
  await settle(drawer(page));
  await expect
    .poll(async () => {
      const image = await boxOf(artwork);
      const sheet = await boxOf(drawer(page));
      return (
        image.y >= 0 &&
        image.y + image.height <= sheet.y + 1 &&
        image.width >= originalWidth * 0.3
      );
    })
    .toBe(true);
}

for (const platform of ["linux", "macos", "ios", "android"] as const) {
  const native = platform === "ios" || platform === "android";
  const size = WINDOWS[platform];
  test.describe(`${platform} settings drawer`, () => {
    testOnlyInItsWebview(platform);
    test.use({
      backend: {
        ...onPlatform(platform).backend,
        openBook: () => {
          const book = readerBook(NOT_STARTED);
          return {
            ...book,
            pages: book.pages.map((item) => ({ ...item, size: LANDSCAPE })),
          };
        },
      },
    });

    test("keeps landscape artwork exposed and restores its position after resize and close", async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({
        reducedMotion:
          native || platform === "macos" ? "reduce" : "no-preference",
      });
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
        localStorage.setItem("omnileaf.readerGuide.rightToLeft", "seen");
        localStorage.setItem(
          "omnileaf.readingDirection.0190a3e4-0000-8000-8000-0000000000a1",
          "leftToRight",
        );
      });
      await page.route(fakeProtocolRoute("omni"), (route) =>
        route.fulfill({
          contentType: "image/svg+xml",
          body: ARTWORK,
        }),
      );
      await page.goto(`/read/${BOOK_ID}`);
      const artwork = page.locator('img[alt="Page 1"][data-decoded]');
      const preview = page.locator("[data-reader-preview]");
      await expect(artwork).toBeVisible();
      const original = await boxOf(artwork);
      expect(original.width / original.height).toBeCloseTo(2, 1);
      await pressControl(
        page.getByRole("button", { name: "Reading settings", exact: true }),
      );
      await settle(drawer(page));
      await drawer(page).getByRole("combobox", { name: "Page filter" }).click();
      await page.getByRole("option", { name: "Sepia" }).click();

      await expect(artwork).toHaveCSS(
        "filter",
        "grayscale(0) sepia(0.94) saturate(1) brightness(1) contrast(1)",
      );
      await expectPreview(page, artwork, original.width);

      await page.setViewportSize({ width: native ? 390 : 900, height: 540 });
      if (native) {
        await expectPreview(page, artwork, 390);
      } else {
        await expect(
          page.getByRole("complementary", { name: "Reading settings" }),
        ).toBeVisible();
        await expect(preview).toHaveCSS("transform", "none");
      }

      await page.setViewportSize(size);
      await expectPreview(page, artwork, original.width);
      await expect(artwork).toHaveCSS(
        "filter",
        "grayscale(0) sepia(0.94) saturate(1) brightness(1) contrast(1)",
      );
      await drawer(page)
        .getByRole("button", { name: CLOSE_BUTTON[platform], exact: true })
        .click();

      await expect(drawer(page)).toBeHidden();
      await expect(preview).toHaveCSS("transform", "none");
      await expect(artwork).toHaveCSS("filter", "none");
      await expect.poll(() => boxOf(artwork)).toEqual(original);
      await expect(page.locator("[data-shown-page]")).toHaveAttribute(
        "data-shown-page",
        "1",
      );
    });
  });
}
