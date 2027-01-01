import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";
import { sidewaysOverflow } from "./sideways-overflow.ts";

const HELD = {
  upright: { width: 834, height: 1194 },
  "on its side": { width: 1180, height: 820 },
  "on its side, at its largest": { width: 1366, height: 1024 },
};
const FOUND = 3;
const CLEAR_OF_THE_EDGE = 4;
const SPACE_BETWEEN_GROUPS = 24;

testOnlyInItsWebview("ios");
test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});
test.use({
  backend: sampleLibraryOn("ios", { content: "designs-harbour-search" }),
});

function mainBar(page: Page): Locator {
  return page.getByRole("navigation", { name: "Main" });
}

function field(page: Page): Locator {
  return page.getByRole("searchbox", { name: "Search your library" });
}

function found(page: Page): Locator {
  return page.locator("[data-search-results-pane] ul").first();
}

async function expectPlate(page: Page, plate: Locator): Promise<void> {
  await expect(plate).toHaveCSS(
    "background-color",
    await tokenColour(page, "--native-color-group"),
  );
}

for (const [held, viewport] of Object.entries(HELD)) {
  test.describe(`Search on an iPad held ${held}`, () => {
    test.use({ viewport });

    test("has a round Back level with the tabs and its name over the field", async ({
      page,
    }) => {
      await page.goto("/search");
      const back = page.getByRole("link", { name: "Back to the library" });
      const title = page.getByRole("heading", { level: 1, name: "Search" });
      await expect(title).toBeVisible();
      const [bar, arrow, name, input] = await Promise.all([
        boxOf(mainBar(page)),
        boxOf(back),
        boxOf(title),
        boxOf(field(page)),
      ]);

      expect(arrow.width).toBeCloseTo(arrow.height, 0);
      expect(arrow.y + arrow.height / 2).toBeCloseTo(bar.y + bar.height / 2, 0);
      expect(name.y).toBeGreaterThanOrEqual(bar.y + bar.height);
      expect(input.y).toBeGreaterThanOrEqual(name.y + name.height);
      await expect(back).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-bar-button"),
      );
      await back.click();
      await expect(page).toHaveURL(/\/$/);
    });

    test("lists what it finds as rows on one plate over the grey ground", async ({
      page,
    }) => {
      await page.goto("/search?q=harbour");
      const results = found(page);
      await expect(results.getByRole("listitem")).toHaveCount(FOUND);
      const lefts = await results
        .getByRole("listitem")
        .evaluateAll((rows) =>
          rows.map((row) => row.getBoundingClientRect().x),
        );

      expect(new Set(lefts).size).toBe(1);
      await expectPlate(page, results);
      await expect(page.locator('main [data-ground="grouped"]')).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-grouped-ground"),
      );
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`Search on an iPad in the ${colorScheme} theme`, () => {
    test.use({ colorScheme });

    for (const path of ["/search?q=harbour", "/search?q=zzzzqq"]) {
      test(`has no accessibility violations at ${path}`, async ({ page }) => {
        await page.goto(path);
        await expect(
          page.getByRole("heading", { level: 1, name: "Search" }),
        ).toBeVisible();
        await expect(
          page.locator("[data-search-results-pane]").getByRole("heading"),
        ).toBeVisible();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  });
}

test("keeps Search inside an iPad's window with text at twice its size", async ({
  page,
}) => {
  await setTextScale(page, LARGEST_TEXT_SCALE);
  await page.goto("/search?q=harbour");
  await expect(found(page).getByRole("listitem")).toHaveCount(FOUND);
  const [bar, name] = await Promise.all([
    boxOf(mainBar(page)),
    boxOf(page.getByRole("heading", { level: 1, name: "Search" })),
  ]);

  expect(name.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(await sidewaysOverflow(page)).toEqual([]);
});

test("keeps the search words clear of their field's edges with text at twice its size", async ({
  page,
}) => {
  await setTextScale(page, LARGEST_TEXT_SCALE);
  await page.goto("/search");
  const input = field(page);
  await expect(input).toBeVisible();
  const [edge, words, lineHeight] = await Promise.all([
    boxOf(page.locator('[data-slot="input-group"]').filter({ has: input })),
    boxOf(input),
    input.evaluate((el) => Number.parseFloat(getComputedStyle(el).lineHeight)),
  ]);

  expect(words.height).toBeGreaterThanOrEqual(lineHeight);
  expect(words.y - edge.y).toBeGreaterThanOrEqual(CLEAR_OF_THE_EDGE);
  expect(
    edge.y + edge.height - (words.y + words.height),
  ).toBeGreaterThanOrEqual(CLEAR_OF_THE_EDGE);
});

test("sets the filter words as far below the plate as other groups stand apart", async ({
  page,
}) => {
  await page.goto("/search");
  const plate = page.getByRole("region", { name: "You can search for" });
  const filters = page.getByRole("region", { name: "Type a filter to narrow" });
  await expect(filters).toBeVisible();
  const [above, below] = await Promise.all([boxOf(plate), boxOf(filters)]);

  expect(below.y - (above.y + above.height)).toBeCloseTo(
    SPACE_BETWEEN_GROUPS,
    0,
  );
});
