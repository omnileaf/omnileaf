import type { Locator, Page } from "@playwright/test";

import { boxOf, DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import { NOT_STARTED, readerBook, servePages } from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const shelf = new FakeShelf([{ state: "notStarted" }]);
const BACK_LABEL = `Back to ${SERIES_TITLE}`;
const INVERSE_SURFACE_ON_DARK = "rgb(247, 250, 245)";
const INVERSE_INK_ON_DARK = "rgb(82, 86, 82)";
const TOOLTIP_HEIGHT = 24;
const BELOW_THE_BAR = 24;
const BAR_UNDER_THE_ARROW = 8;
const FROM_THE_EDGE = 12;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    openBook: (id) => ({
      ...readerBook(NOT_STARTED),
      id,
      series: SERIES_ID,
      seriesTitle: SERIES_TITLE,
    }),
  },
});

async function pointAtTheBackArrow(page: Page): Promise<Locator> {
  await servePages(page);
  await page.goto(`/series/${SERIES_ID}`);
  await page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(`${SERIES_TITLE} v01`) })
    .first()
    .click();
  const back = page.getByRole("link", { name: BACK_LABEL });
  await expect(back).toBeVisible();
  await back.hover();
  const tooltip = page.getByText(BACK_LABEL, { exact: true }).locator("..");
  await expect(tooltip).toBeVisible();
  await settle(tooltip);
  return tooltip;
}

test.describe(
  "the reader's back arrow tooltip on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's plain tooltip");
    });

    test("is Material's plain tooltip in the bars' dark colours, 24px tall at 4px corners with no arrow", async ({
      page,
    }) => {
      const tooltip = await pointAtTheBackArrow(page);

      await expect(tooltip).toHaveCSS(
        "background-color",
        INVERSE_SURFACE_ON_DARK,
      );
      await expect(tooltip).toHaveCSS("color", INVERSE_INK_ON_DARK);
      await expect(tooltip).toHaveCSS("border-top-left-radius", "4px");
      await expect(tooltip).toHaveCSS("font-size", "12px");
      expect((await boxOf(tooltip)).height).toBeCloseTo(TOOLTIP_HEIGHT, 0);
      await expect(tooltip.locator("svg")).toBeHidden();
    });

    test("opens 24px under the top bar, 12px in from the edge", async ({
      page,
    }) => {
      const tooltip = await pointAtTheBackArrow(page);
      const back = await boxOf(page.getByRole("link", { name: BACK_LABEL }));

      const box = await boxOf(tooltip);

      expect(box.y - (back.y + back.height)).toBeCloseTo(
        BAR_UNDER_THE_ARROW + BELOW_THE_BAR,
        0,
      );
      expect(box.x).toBeCloseTo(FROM_THE_EDGE, 0);
    });
  },
);
