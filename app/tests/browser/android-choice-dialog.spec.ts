import type { Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  test,
} from "./fixtures.ts";

test.use({ backend: { ...DEFAULT_BACKEND } });

const PHONE_DIALOG_WIDTH = 312;
const TABLET_DIALOG_WIDTH = 420;

async function openSwipeLeftChoices(
  page: Page,
): Promise<Awaited<ReturnType<typeof boxOf>>> {
  await page.goto("/settings/reading");
  await page.getByRole("button", { name: /^Swipe left/ }).click();
  const dialog = page.getByRole("dialog", { name: "Swipe left" });
  await expect(dialog).toBeVisible();
  return boxOf(dialog);
}

test.describe(
  "a setting's choice dialog on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's choice dialog");
    });

    test("is 312px wide and centred", async ({ page }) => {
      const dialog = await openSwipeLeftChoices(page);
      const viewport = page.viewportSize()?.width ?? 0;

      expect(dialog.width).toBeCloseTo(PHONE_DIALOG_WIDTH, 0);
      expect(dialog.x).toBeCloseTo((viewport - PHONE_DIALOG_WIDTH) / 2, 0);
    });
  },
);

test.describe(
  "a setting's choice dialog on an Android tablet, which keeps its own look",
  { tag: "@native" },
  () => {
    test.use({ viewport: { width: MEDIUM_MIN_WIDTH + 100, height: 1000 } });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's tablet look");
    });

    test("keeps its 420px width", async ({ page }) => {
      const dialog = await openSwipeLeftChoices(page);

      expect(dialog.width).toBeCloseTo(TABLET_DIALOG_WIDTH, 0);
    });
  },
);
