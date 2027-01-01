import type { Browser, Page } from "@playwright/test";

import { SCREENS } from "../../playwright.config.ts";
import {
  DEFAULT_BACKEND,
  expect,
  selectByLongPress,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { openLibrary, seriesList } from "./library-pager.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(60);

interface TraceEvent {
  readonly name: string;
  readonly args?: { readonly elementCount?: number };
}

/** The most elements the engine works the style of out for in one go. */
async function largestStylePass(
  browser: Browser,
  page: Page,
  act: () => Promise<void>,
): Promise<number> {
  await browser.startTracing(page, { categories: ["devtools.timeline"] });
  await act();
  const trace = JSON.parse((await browser.stopTracing()).toString()) as {
    readonly traceEvents: readonly TraceEvent[];
  };
  return Math.max(
    ...trace.traceEvents
      .filter(({ name }) => name === "UpdateLayoutTree")
      .map(({ args }) => args?.elementCount ?? 0),
  );
}

test.describe("the work picking gives an Android phone", () => {
  testOnlyInItsWebview("android");
  test.use({
    platform: "android",
    ...SCREENS.phone,
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: pagedSeries(() => LIBRARY),
      librarySeriesCount: () => LIBRARY.length,
    },
  });

  test(
    "never works the whole page's style out again as picking starts or ends",
    { tag: "@native" },
    async ({ browser, page }) => {
      await openLibrary(page);
      const main = page.getByRole("main");
      await settle(main);
      const onThePage = await page.locator("body *").count();
      const bar = page.locator("[data-picking-bar]");

      const starting = await largestStylePass(browser, page, async () => {
        await selectByLongPress(
          page,
          seriesList(page).getByRole("listitem").first(),
        );
        await expect(bar).toBeVisible();
      });
      await settle(main);
      const ending = await largestStylePass(browser, page, async () => {
        await page.getByRole("button", { name: "Cancel selecting" }).tap();
        await expect(bar).toHaveCount(0);
      });

      expect(starting).toBeGreaterThan(0);
      expect(starting).toBeLessThan(onThePage);
      expect(ending).toBeGreaterThan(0);
      expect(ending).toBeLessThan(onThePage);
    },
  );
});
