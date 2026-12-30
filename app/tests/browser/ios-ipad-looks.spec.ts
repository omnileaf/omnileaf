import type { Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const IPAD = { ...DEFAULT_BACKEND, ...onPlatform("ios").backend };

testOnlyInItsWebview("ios");

test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

async function titleGapUnderTabBar(page: Page, title: string): Promise<number> {
  const [bar, heading] = await Promise.all([
    boxOf(page.getByRole("navigation", { name: "Main" })),
    boxOf(page.getByRole("heading", { level: 1, name: title })),
  ]);
  return heading.y - (bar.y + bar.height);
}

test.describe("a first page's title on an iPad", () => {
  test.use({
    backend: {
      ...IPAD,
      librarySeries: () => ({ series: [], next: null }),
      librarySeriesCount: () => 0,
    },
  });

  for (const [title, path] of [
    ["Browse", "/browse"],
    ["Library", "/"],
    ["History", "/history"],
  ] as const) {
    test(`stands under the tab bar on ${title} with nothing in it`, async ({
      page,
    }) => {
      await page.goto(path);
      await expect(
        page.getByRole("heading", { level: 1, name: title }),
      ).toBeVisible();

      expect(await titleGapUnderTabBar(page, title)).toBeGreaterThanOrEqual(0);
    });
  }

  test("stands under the tab bar on Settings", async ({ page }) => {
    test.skip(
      viewportOf(page).width >= EXPANDED_MIN_WIDTH,
      "the sections are listed beside the page on wide screens",
    );
    await page.goto("/settings");
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeVisible();

    expect(await titleGapUnderTabBar(page, "Settings")).toBeGreaterThanOrEqual(
      0,
    );
  });
});

test.describe("General on an iPad", () => {
  test.use({ backend: IPAD });

  test("sets Language in the type of the rows round it", async ({ page }) => {
    await page.goto("/settings/general");
    const typeOf = (name: string) =>
      page
        .getByRole("main")
        .getByText(name, { exact: true })
        .evaluate((words) => {
          const { fontSize, fontWeight } = getComputedStyle(words);
          return {
            fontSize,
            fontWeight,
            left: words.getBoundingClientRect().x,
          };
        });

    expect(await typeOf("Language")).toEqual(await typeOf("History"));
  });
});

test.describe("a series page on an iPad", () => {
  test.use({
    backend: {
      ...new FakeShelf([{ state: "read" }]).backend(),
      ...onPlatform("ios").backend,
    },
  });

  test("runs its grey ground to the bottom of the window", async ({ page }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const ground = page.locator('main [data-ground="grouped"]');
    await page.getByRole("main").evaluate((main) => {
      main.scrollTo(0, main.scrollHeight);
    });

    await expect(ground).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-grouped-ground"),
    );
    await expect
      .poll(async () => {
        const { y, height } = await boxOf(ground);
        return Math.round(y + height);
      })
      .toBeGreaterThanOrEqual(viewportOf(page).height);
  });
});
