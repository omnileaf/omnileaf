import type { Locator, Page } from "@playwright/test";

import { boxOf, expect, lengthOf, settle, test } from "./fixtures.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const UNDER_THE_LEAD = 8;
const UNDER_THE_NOTE = 24;

async function openSheet(page: Page): Promise<Locator> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sort and filter" }).click();
  const sheet = page.getByRole("dialog", { name: "Sort and filter" });
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

async function linesOf(
  locator: Locator,
): Promise<{ top: number; bottom: number }> {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      top: box.top + Number.parseFloat(style.paddingTop),
      bottom: box.bottom - Number.parseFloat(style.paddingBottom),
    };
  });
}

async function sharesOf(group: Locator): Promise<number[]> {
  return group.getByRole("radio").evaluateAll((segments) =>
    segments.map((segment) => {
      const range = document.createRange();
      range.selectNodeContents(segment);
      return (
        segment.getBoundingClientRect().width -
        range.getBoundingClientRect().width
      );
    }),
  );
}

test.describe(
  "the order names and padding of a series' sort and filter sheet on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: new SectionShelf([
        ...volumes(1, 2),
        ...chapters(13, 14),
      ]).backend(),
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material sheet");
    });

    test("offers In order and Newest first", async ({ page }) => {
      const sheet = await openSheet(page);
      const order = sheet.getByRole("radiogroup", { name: "Order" });

      await expect(order.getByRole("radio").nth(0)).toHaveAccessibleName(
        "In order",
      );
      await expect(order.getByRole("radio").nth(1)).toHaveAccessibleName(
        "Newest first",
      );
    });

    test("leaves 8px under its lead before Sort", async ({ page }) => {
      const sheet = await openSheet(page);

      const [lead, sort] = await Promise.all([
        linesOf(sheet.getByText("For every tab of this series.")),
        boxOf(sheet.getByRole("heading", { name: "Sort", exact: true })),
      ]);

      expect(sort.y - lead.bottom).toBeCloseTo(UNDER_THE_LEAD, 0);
    });

    test("ends 24px under its note, clear of the gesture bar", async ({
      page,
    }) => {
      const sheet = await openSheet(page);

      const [note, sheetBox, safeBottom] = await Promise.all([
        linesOf(sheet.getByText("Missing-volume gaps show only with All.")),
        boxOf(sheet),
        lengthOf(page, "--spacing-safe-bottom"),
      ]);

      expect(sheetBox.y + sheetBox.height - note.bottom).toBeCloseTo(
        UNDER_THE_NOTE + safeBottom,
        0,
      );
    });

    for (const name of ["Order", "Show"]) {
      test(`gives each ${name} segment its label and an equal share of the rest of the row`, async ({
        page,
      }) => {
        const sheet = await openSheet(page);

        const shares = await sharesOf(
          sheet.getByRole("radiogroup", { name, exact: true }),
        );

        const [first = 0] = shares;
        for (const share of shares) {
          expect(share).toBeCloseTo(first, 0);
        }
      });
    }
  },
);
