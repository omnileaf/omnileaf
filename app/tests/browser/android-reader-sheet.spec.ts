import type { Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  settle,
  test,
} from "./fixtures.ts";
import { openLongStrip, tallStripBackend } from "./reader-book.ts";

const ROW_START = 16;
const TWO_LINE_ROW_PX = 72;

test.use({ backend: tallStripBackend(DEFAULT_BACKEND) });

async function openStripSettings(page: Page): Promise<void> {
  await openLongStrip(page);
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
}

test.describe(
  "A long strip's Reading settings on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    test("sets Reading mode as a flush two-line row that opens a choice dialog", async ({
      page,
    }) => {
      await openStripSettings(page);
      const sheet = page.getByRole("dialog", { name: "Reading settings" });
      const row = sheet.getByRole("button", { name: /^Reading mode/ });

      await expect(row).toHaveAttribute("aria-haspopup", "dialog");
      await expect(row).toContainText("Automatic (long strip)");
      await expect(sheet.getByRole("combobox")).toHaveCount(1);
      await expect(sheet.getByRole("combobox")).toHaveAccessibleName(
        "Duration",
      );
      await settle(sheet);
      expect((await boxOf(row)).height).toBeGreaterThanOrEqual(TWO_LINE_ROW_PX);
      expect((await boxOf(row)).x).toBe((await boxOf(sheet)).x);
      expect((await boxOf(row.getByText("Reading mode"))).x).toBe(
        (await boxOf(sheet)).x + ROW_START,
      );

      await row.click();
      await page
        .getByRole("dialog", { name: "Reading mode" })
        .getByRole("radio", { name: "Long strip", exact: true })
        .click();
      await expect(row).toContainText("Long strip");
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`has no accessibility violations with its mode dialog open in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await openStripSettings(page);
        await page.getByRole("button", { name: /^Reading mode/ }).click();
        await expect(
          page.getByRole("dialog", { name: "Reading mode" }),
        ).toBeVisible();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);
