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
