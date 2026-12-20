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
const PHONE_RADIO_INSET = 24;
const TABLET_RADIO_INSET = 16;
const TEXT_BUTTON_HEIGHT = 40;

async function radioInsets(page: Page, dialog: { x: number }) {
  const marks = page
    .getByRole("dialog", { name: "Swipe left" })
    .locator("[data-radio-mark]");
  return Promise.all(
    (await marks.all()).map(async (mark) => (await boxOf(mark)).x - dialog.x),
  );
}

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

    test("sets each radio 24px in from the dialog's edge", async ({ page }) => {
      const dialog = await openSwipeLeftChoices(page);

      expect(await radioInsets(page, dialog)).toEqual([
        PHONE_RADIO_INSET,
        PHONE_RADIO_INSET,
        PHONE_RADIO_INSET,
      ]);
    });

    test("draws Cancel as Material's 40px text button in label-large type", async ({
      page,
    }) => {
      await openSwipeLeftChoices(page);
      const cancel = page
        .getByRole("dialog", { name: "Swipe left" })
        .getByRole("button", { name: "Cancel" });

      await expect(cancel).toHaveCSS("font-size", "14px");
      await expect(cancel).toHaveCSS("line-height", "20px");
      await expect(cancel).toHaveCSS("font-weight", "500");
      await expect(cancel).toHaveCSS("letter-spacing", "0.1px");
      expect((await boxOf(cancel)).height).toBe(TEXT_BUTTON_HEIGHT);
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

    test("keeps its radios 16px in", async ({ page }) => {
      const dialog = await openSwipeLeftChoices(page);

      expect([...new Set(await radioInsets(page, dialog))]).toEqual([
        TABLET_RADIO_INSET,
      ]);
    });
  },
);
