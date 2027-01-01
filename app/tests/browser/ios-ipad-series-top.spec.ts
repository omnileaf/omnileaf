import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { sampleLibraryOn } from "./screens.ts";
import { sidewaysOverflow } from "./sideways-overflow.ts";

const UPRIGHT = { width: 834, height: 1194 };
const ON_ITS_SIDE = { width: 1180, height: 820 };
const COVER = { width: 92, height: 138 };
const COVER_GAP = 20;
const TITLE_SIZE = "22px";
const SAMPLE = sampleLibraryOn("ios");
const PAGES = [
  ["a series", `/series/${sampleSeriesId(4)}`, "About this series"],
  ["a volume", `/series/${sampleSeriesId(21)}/volume/1`, "About this volume"],
] as const;
const [SERIES, VOLUME] = PAGES;
const SMALL_HEADS = [
  [...SERIES, "upright", UPRIGHT],
  [...VOLUME, "upright", UPRIGHT],
  [...VOLUME, "on its side", ON_ITS_SIDE],
] as const;

testOnlyInItsWebview("ios");
test.use({ backend: SAMPLE });
test.beforeEach(({ page }, { project }) => {
  const width = project.use.viewport?.width ?? viewportOf(page).width;
  test.skip(width < MEDIUM_MIN_WIDTH, "iPads only");
});

function titleOf(page: Page): Locator {
  return page.getByRole("main").getByRole("heading", { level: 1 });
}

function coverOf(page: Page, about: string): Locator {
  return page
    .getByRole("region", { name: about })
    .getByRole("img", { name: /cover/i })
    .first();
}

for (const [shown, path, about, held, viewport] of SMALL_HEADS) {
  test.describe(`${shown} on an iPad held ${held}`, () => {
    test.use({ viewport });

    test("stands its small cover at the start with its name and facts beside it", async ({
      page,
    }) => {
      await page.goto(path);
      await expect(titleOf(page)).toBeVisible();
      const cover = await boxOf(coverOf(page, about));
      const region = await boxOf(page.getByRole("region", { name: about }));
      const title = await boxOf(titleOf(page));
      const facts = await boxOf(
        page.getByRole("region", { name: about }).locator("h1 ~ *").last(),
      );

      expect(cover.width).toBeCloseTo(COVER.width, 0);
      expect(cover.height).toBeCloseTo(COVER.height, 0);
      expect(cover.x).toBeCloseTo(region.x, 0);
      for (const line of [title, facts]) {
        expect(line.x).toBeCloseTo(cover.x + cover.width + COVER_GAP, 0);
      }
      expect(title.y).toBeGreaterThanOrEqual(cover.y);
      expect(facts.y + facts.height).toBeCloseTo(cover.y + cover.height, 0);
      await expect(titleOf(page)).toHaveCSS("font-size", TITLE_SIZE);
    });

    test("keeps the largest text beside the cover and inside the window", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.goto(path);
      await expect(titleOf(page)).toBeVisible();
      const cover = await boxOf(coverOf(page, about));
      const title = await boxOf(titleOf(page));

      expect(title.x).toBeGreaterThanOrEqual(cover.x + cover.width);
      expect(title.y).toBeGreaterThanOrEqual(cover.y);
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  });
}

test.describe("a volume's facts on an iPad held on its side", () => {
  const [, path] = VOLUME;
  test.use({ viewport: ON_ITS_SIDE });

  test("stay on one line each, with the folder whole", async ({ page }) => {
    await page.goto(path);
    const about = page.getByRole("region", { name: "About this volume" });
    const facts = about.getByText(/^Volume · /u);
    const folder = about.getByText(/ › /u).last();
    await expect(facts).toBeVisible();

    const lines = await facts.evaluate((words) => {
      const range = document.createRange();
      range.selectNodeContents(words);
      return new Set([...range.getClientRects()].map(({ top }) => top)).size;
    });
    expect(lines).toBe(1);
    expect(
      await folder.evaluate((words) => words.scrollWidth - words.clientWidth),
    ).toBeLessThanOrEqual(1);
  });
});

test.describe("a series' colours on an iPad", () => {
  const [, path, about] = SERIES;

  test.describe("held upright", () => {
    test.use({ viewport: UPRIGHT });

    test("stay out from behind its name", async ({ page }) => {
      await page.goto(path);
      await expect(titleOf(page)).toBeVisible();

      await expect(page.locator("[data-series-band]")).toBeHidden();
    });
  });

  test.describe("held on its side", () => {
    test.use({ viewport: ON_ITS_SIDE });

    test("lie behind its large cover, above its name", async ({ page }) => {
      await page.goto(path);
      await expect(titleOf(page)).toBeVisible();
      const [band, cover, title] = await Promise.all([
        boxOf(page.locator("[data-series-band]")),
        boxOf(coverOf(page, about)),
        boxOf(titleOf(page)),
      ]);

      expect(cover.width).toBeGreaterThan(COVER.width);
      expect(title.y).toBeGreaterThanOrEqual(cover.y + cover.height);
      expect(title.x).toBeCloseTo(cover.x, 0);
      expect(band.y + band.height).toBeLessThanOrEqual(title.y);
    });
  });
});

test.describe("the covers of a series' chapters on an iPad", () => {
  const [, path] = VOLUME;
  const series = path.replace(/\/volume\/1$/u, "");

  for (const scale of [1, LARGEST_TEXT_SCALE]) {
    test(`say whole where each chapter is, with text at ${String(scale * 100)}%`, async ({
      page,
    }) => {
      await setTextScale(page, scale);
      await page.goto(series);
      const places = page.getByRole("main").getByText(/^In Volume \d/u);
      await expect(places.first()).toBeVisible();

      const cut = await places.evaluateAll((lines) =>
        lines
          .filter(
            (line) =>
              line.scrollWidth > line.clientWidth + 1 ||
              line.scrollHeight > line.clientHeight + 1,
          )
          .map((line) => line.textContent),
      );
      expect(cut).toEqual([]);
    });
  }
});

test.describe("a series still loading on an iPad held upright", () => {
  let answer: () => void;
  test.use({
    viewport: UPRIGHT,
    backend: {
      ...SAMPLE,
      seriesOverview: async (id: string) => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return SAMPLE.seriesOverview(id);
      },
    },
  });

  test("keeps the places the cover, its name and what follows them take", async ({
    page,
  }) => {
    const [, path, about] = SERIES;
    await page.goto(path);
    const loading = page.getByRole("status", { name: "Loading the series" });
    await expect(loading).toBeVisible();
    const parts = loading.locator("[data-slot=skeleton]");
    const [cover, title] = await Promise.all([
      boxOf(parts.nth(0)),
      boxOf(parts.nth(1)),
    ]);

    answer();
    await expect(titleOf(page)).toBeVisible();
    const [shownCover, shownTitle] = await Promise.all([
      boxOf(coverOf(page, about)),
      boxOf(titleOf(page)),
    ]);

    expect(shownCover.x).toBeCloseTo(cover.x, 0);
    expect(shownCover.y).toBeCloseTo(cover.y, 0);
    expect(shownCover.width).toBeCloseTo(cover.width, 0);
    expect(shownCover.height).toBeCloseTo(cover.height, 0);
    expect(shownTitle.x).toBeCloseTo(title.x, 0);
  });
});
