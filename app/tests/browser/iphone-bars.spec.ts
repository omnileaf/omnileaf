import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  pixelOf,
  screenshotPixels,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { entry } from "./history-entries.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const HOME_BAR = 34;
const SERIES_COUNT = 40;
const CENTRE_TOLERANCE_PX = 1;
const EDGE_FADE_PX = 24;
const UNDER_THE_BAR_PX = 6;
const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  appInfo: () => fakeAppInfo("ios"),
  librarySeries: pagedSeries(() => sampleSeries(SERIES_COUNT)),
  librarySeriesCount: () => SERIES_COUNT,
  readingHistory: () => ({
    entries: [entry(4, "2026-10-08T21:40:00Z", { state: "end" })],
    next: null,
  }),
};

const DARK_INK = 128;
const SEARCHES = [
  {
    place: "Search",
    open: (page: Page) => page.goto("/search"),
  },
  {
    place: "History",
    open: async (page: Page) => {
      await page.goto("/history");
      await page.getByRole("button", { name: "Search history" }).click();
    },
  },
] as const;

testOnlyInItsWebview("ios");
test.use({ backend: BACKEND });

test.beforeEach(async ({ page }) => {
  test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "the iPhone's bars");
  await page.addInitScript((inset) => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.setProperty(
        "--system-inset-bottom",
        `${String(inset)}px`,
      );
    });
  }, HOME_BAR);
});

function scrollPage(page: Page, top: number): Promise<void> {
  return page.getByRole("main").evaluate((main, to) => {
    main.scrollTo({ top: to, behavior: "instant" });
  }, top);
}

function fadeOf(bar: Locator) {
  return bar.evaluate((element) => {
    const style = getComputedStyle(element);
    const fade = getComputedStyle(element, "::before");
    return {
      bar: style.backgroundColor,
      line: style.borderBlockEndWidth,
      blur: style.backdropFilter,
      reach: fade.insetBlockEnd,
      isDrawn: fade.content !== "none",
      image: fade.backgroundImage,
    };
  });
}

const CLEAR = "rgba(0, 0, 0, 0)";

function softEdge(ground: string) {
  return {
    bar: CLEAR,
    line: "0px",
    blur: "none",
    reach: `-${String(EDGE_FADE_PX)}px`,
    isDrawn: true,
    image: `linear-gradient(to top, rgba(0, 0, 0, 0), ${ground} ${String(EDGE_FADE_PX)}px)`,
  };
}

test("floats the tab bar above the home bar's whole room", async ({ page }) => {
  await page.goto("/");

  const bar = await boxOf(page.getByRole("navigation", { name: "Main" }));

  expect(viewportOf(page).height - (bar.y + bar.height)).toBeCloseTo(
    HOME_BAR,
    0,
  );
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`in ${colorScheme}`, () => {
    test.use({ colorScheme });

    test("fades the Library softly under its bar, with no band and no line", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await scrollPage(page, 600);

      await expect
        .poll(() => fadeOf(page.locator("[data-title-bar]")))
        .toEqual(softEdge(await tokenColour(page, "--color-background")));
    });

    test("fades the page out around the tab bar, in the page's own ground", async ({
      page,
    }) => {
      await page.goto("/");
      const edge = page.locator("[data-bottom-edge]");
      const nav = await boxOf(page.getByRole("navigation", { name: "Main" }));

      await expect(edge).toHaveCSS("pointer-events", "none");
      const box = await boxOf(edge);
      expect(box.y).toBeCloseTo(nav.y - EDGE_FADE_PX, 0);
      expect(box.y + box.height).toBeCloseTo(viewportOf(page).height, 0);
      await expect(edge).toHaveCSS(
        "background-image",
        new RegExp(
          RegExp.escape(await tokenColour(page, "--color-background")),
        ),
      );

      await page.goto("/settings");
      await expect(edge).toHaveCSS(
        "background-image",
        new RegExp(
          RegExp.escape(
            await tokenColour(page, "--native-color-grouped-ground"),
          ),
        ),
      );
    });

    test("keeps Back and the title in view on a Settings page that scrolls", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 500 });
      await page.goto("/settings/reading");
      const back = page.getByRole("link", { name: "Back to Settings" });
      const atRest = await boxOf(back);
      await expect(async () => {
        await scrollPage(page, 200);
        expect(
          await page.getByRole("main").evaluate((main) => main.scrollTop),
        ).toBeGreaterThan(50);
      }).toPass();

      expect((await boxOf(back)).y).toBeCloseTo(atRest.y, 0);
      await expect
        .poll(() => fadeOf(page.locator("header").filter({ has: back })))
        .toEqual(
          softEdge(await tokenColour(page, "--native-color-grouped-ground")),
        );
    });
  });
}

test("shows nothing of the covers below the tab bar", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("main").getByRole("img").first()).toBeVisible();
  const { width, height } = viewportOf(page);

  await expect(async () => {
    const ground = await pixelOf(
      page,
      await tokenColour(page, "--color-background"),
    );
    const line = await screenshotPixels(page, {
      x: 0,
      y: height - UNDER_THE_BAR_PX,
      width,
      height: 1,
    });
    expect(line.rgba).toEqual(
      line.rgba.map((_, at) => ground[at % ground.length]),
    );
  }).toPass();
});

for (const { place, open } of SEARCHES) {
  test(`keeps the search field of ${place} in front of the fade`, async ({
    page,
  }) => {
    await open(page);
    const field = page.getByRole("searchbox");
    const icon = await boxOf(
      page
        .locator("[data-slot=input-group]")
        .filter({ has: field })
        .locator("svg, [data-icon]")
        .first(),
    );

    await expect(async () => {
      const drawn = await screenshotPixels(page, icon);
      expect(Math.min(...drawn.rgba)).toBeLessThan(DARK_INK);
    }).toPass();
    await expect(page.locator("[data-bottom-edge]")).toHaveCount(1);
  });
}

test("centres the Library's folded title on the screen", async ({ page }) => {
  await page.goto("/");
  await scrollPage(page, 600);
  const words = page
    .locator("[data-title-bar]")
    .getByText("Library", { exact: true });
  await expect(words).toHaveCSS("opacity", "1");

  const middle = await words.evaluate((title) => {
    const range = document.createRange();
    range.selectNodeContents(title);
    const { left, right } = range.getBoundingClientRect();
    return (left + right) / 2;
  });

  expect(Math.abs(middle - viewportOf(page).width / 2)).toBeLessThanOrEqual(
    CENTRE_TOLERANCE_PX,
  );
});
