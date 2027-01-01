import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(9);
const CENTRE_TOLERANCE_PX = 2;

function action(page: Page, name: string): Locator {
  return page
    .getByRole("group", { name: "Selected series" })
    .getByRole("button", { name });
}

test.describe("selecting series on an iPad", () => {
  testOnlyInItsWebview("ios");
  test.skip(({ hasTouch }) => !hasTouch, "an iPad has a touch screen");
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      ...onPlatform("ios").backend,
      seriesLabels: () => ({
        keepsLabels: true,
        categories: [],
        tags: [],
        suggestedTags: [],
      }),
      librarySeries: () => ({ series: LIBRARY, next: null }),
      librarySeriesCount: () => LIBRARY.length,
    },
  });

  async function startSelecting(page: Page): Promise<void> {
    await page.goto("/");
    await expect(
      page.getByRole("list", { name: "Series" }).getByRole("listitem"),
    ).toHaveCount(LIBRARY.length);
    await page.getByRole("button", { name: "More for the library" }).click();
    await page.getByRole("menuitem", { name: "Select series" }).click();
    await page
      .getByRole("list", { name: "Series" })
      .getByRole("checkbox")
      .first()
      .click();
    await expect(page.getByText("1 selected").first()).toBeVisible();
  }

  test("keeps every part in the page's own regions for a screen reader", async ({
    page,
  }) => {
    await startSelecting(page);

    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("centres Categories, Tags and Mark as read in capsules at the bottom, keeping the tab bar", async ({
    page,
  }) => {
    test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
    await startSelecting(page);

    const group = page.getByRole("group", { name: "Selected series" });
    const names = ["Categories", "Tags", "Mark as read", "Delete"];
    const boxes = await Promise.all(
      names.map(async (name) =>
        boxOf(group.getByRole("button", { name, exact: true })),
      ),
    );
    const left = Math.min(...boxes.map((box) => box.x));
    const right = Math.max(...boxes.map((box) => box.x + box.width));
    expect(
      Math.abs((left + right) / 2 - viewportOf(page).width / 2),
    ).toBeLessThan(CENTRE_TOLERANCE_PX);
    for (const box of boxes) {
      expect(box.height).toBeCloseTo(48, 0);
    }
    const glass = await page
      .getByRole("button", { name: "Select all" })
      .evaluate((button) => {
        const { backgroundColor, boxShadow } = getComputedStyle(button);
        return { backgroundColor, boxShadow };
      });
    for (const name of names) {
      const button = group.getByRole("button", { name, exact: true });
      await expect(button).toHaveCSS("background-color", glass.backgroundColor);
      await expect(button).toHaveCSS("box-shadow", glass.boxShadow);
    }
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  });

  for (const colorScheme of ["light", "dark"] as const) {
    for (const contrast of ["no-preference", "more"] as const) {
      test(`draws only Delete in red, in ${colorScheme} with contrast ${contrast}`, async ({
        page,
      }) => {
        test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
        await page.emulateMedia({ colorScheme, contrast });
        await startSelecting(page);

        await expect(action(page, "Delete")).toHaveCSS(
          "color",
          await tokenColour(page, "--color-danger"),
        );
        await expect(action(page, "Mark as read")).toHaveCSS(
          "color",
          await tokenColour(page, "--color-foreground"),
        );
      });
    }
  }

  test("holds the tab bar between Select all and Done on their row", async ({
    page,
  }) => {
    test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
    await startSelecting(page);

    const [selectAll, bar, done] = await Promise.all([
      boxOf(page.getByRole("button", { name: "Select all" })),
      boxOf(page.getByRole("navigation", { name: "Main" })),
      boxOf(page.getByRole("button", { name: "Done" })),
    ]);

    expect(bar.x).toBeGreaterThan(selectAll.x + selectAll.width);
    expect(done.x).toBeGreaterThan(bar.x + bar.width);
    expect(bar.y + bar.height / 2).toBeCloseTo(
      selectAll.y + selectAll.height / 2,
      0,
    );
    expect(bar.x + bar.width / 2).toBeCloseTo(viewportOf(page).width / 2, 0);
  });

  test("sets Select all and Done on one row with the count under them, and Done ends the selection", async ({
    page,
  }) => {
    test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
    await startSelecting(page);

    const done = page.getByRole("button", { name: "Done" });
    const [first, last, below] = await Promise.all([
      boxOf(page.getByRole("button", { name: "Select all" })),
      boxOf(done),
      boxOf(page.getByText("1 selected").first()),
    ]);

    expect(last.x).toBeGreaterThan(first.x + first.width);
    expect(last.y).toBeCloseTo(first.y, 0);
    expect(below.y).toBeGreaterThanOrEqual(first.y + first.height);
    await expect(
      page.getByRole("button", { name: "Cancel selecting" }),
    ).toBeHidden();

    await done.dispatchEvent("click");

    await expect(page.getByText("1 selected")).toBeHidden();
    await expect(page.getByRole("button", { name: "Select all" })).toBeHidden();
    await expect(
      page.getByRole("list", { name: "Series" }).getByRole("checkbox"),
    ).toHaveCount(0);
  });
});
