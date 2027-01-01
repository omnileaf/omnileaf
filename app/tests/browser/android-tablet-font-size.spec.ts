import type { Locator, Page } from "@playwright/test";

import {
  COVERS_PER_ROW,
  DEFAULT_LIBRARY_VIEW,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  expect,
  setAndroidFontSize,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID } from "./series-shelf.ts";

const UPRIGHT = { width: 800, height: 1280 } as const;
const WIDE_UPRIGHT = { width: 840, height: 1180 } as const;
const SIDEWAYS = { width: 1280, height: 800 } as const;
const TABLETS = [UPRIGHT, WIDE_UPRIGHT, SIDEWAYS];
const LARGE = 1.5;
/** The app's own larger text over a larger size of Android's, which together make the large one. */
const LARGE_TOGETHER = { app: 1.15, android: 1.3 } as const;
const MANY_SERIES = 120;
const CUT_OFF = 40;
const ONE_PIXEL = 1;
const PICKED = ["Sample Series 0002", "Sample Series 0004"];
const MOST_COVERS: LibraryView["coversPerRow"] = {
  phone: COVERS_PER_ROW.phone.most,
  tablet: COVERS_PER_ROW.tablet.most,
  desktop: COVERS_PER_ROW.desktop.most,
};
const VIEWS = [
  { covers: "fitted covers", change: {} },
  {
    covers: "the most covers a row",
    change: { fitsCoversToWidth: false, coversPerRow: MOST_COVERS },
  },
  {
    covers: "the most compact covers a row",
    change: {
      display: "compact",
      fitsCoversToWidth: false,
      coversPerRow: MOST_COVERS,
    },
  },
] as const satisfies readonly {
  covers: string;
  change: Partial<LibraryView>;
}[];

function libraryWith(change: Partial<LibraryView>) {
  return {
    ...sampleLibraryOn("android"),
    librarySeries: pagedSeries(() => sampleSeries(MANY_SERIES)),
    librarySeriesCount: () => MANY_SERIES,
    libraryView: (): LibraryView => ({ ...DEFAULT_LIBRARY_VIEW, ...change }),
  };
}

function tiles(page: Page): Locator {
  return page.locator("main [data-series-id]");
}

function tile(page: Page, title: string): Locator {
  return tiles(page).filter({ hasText: title });
}

async function openLibrary(page: Page): Promise<void> {
  await serveSampleArt(page);
  await page.goto("/");
  await expect(tiles(page).first()).toBeVisible();
  await settle(page.locator("main"));
}

async function firstInView(page: Page): Promise<Locator> {
  const id = await tiles(page).evaluateAll(
    (all) =>
      all
        .find((one) => one.getBoundingClientRect().bottom > 0)
        ?.getAttribute("data-series-id") ?? "",
  );
  return page.locator(`main [data-series-id="${id}"]`);
}

async function topOf(one: Locator): Promise<number> {
  return (await boxOf(one)).y;
}

/** Scrolls until a series has started above the page, clear of the space between two rows. */
async function cutOffAtTheTop(page: Page, one: Locator): Promise<void> {
  const past = (await topOf(one)) + CUT_OFF;
  await page.locator("main").evaluate((main, by) => {
    main.scrollTop += by;
  }, past);
  await expect.poll(async () => Math.round(await topOf(one))).toBe(-CUT_OFF);
}

function columnsOf(list: Locator): Promise<number> {
  return list.evaluate(
    (element) =>
      getComputedStyle(element)
        .gridTemplateColumns.split(" ")
        .filter((track) => track !== "").length,
  );
}

async function setAppTextSize(page: Page, scale: number): Promise<void> {
  await page.addStyleTag({
    content: `:root { --text-scale: ${String(scale)} !important; }`,
  });
}

async function columnsAt(page: Page, list: Locator) {
  const columns = async (app: number, android: number) => {
    await setAppTextSize(page, app);
    await setAndroidFontSize(page, android);
    return columnsOf(list);
  };
  return {
    asItWas: await columns(1, 1),
    android: await columns(1, LARGE),
    app: await columns(LARGE, 1),
    together: await columns(LARGE_TOGETHER.app, LARGE_TOGETHER.android),
  };
}

test.describe(
  "covers on an Android tablet at Android's font size",
  { tag: "@native" },
  () => {
    testOnlyInItsWebview("android");
    test.skip(
      ({ isMobile }) => !isMobile,
      "only a touch screen's browser zooms the type",
    );

    for (const viewport of TABLETS) {
      const where = `${String(viewport.width)} by ${String(viewport.height)}`;

      for (const { covers, change } of VIEWS) {
        test.describe(`${covers} at ${where}`, () => {
          test.use({
            platform: "android",
            viewport,
            backend: libraryWith(change),
          });

          test("grow as they do with the app's own text, counting each once", async ({
            page,
          }) => {
            await openLibrary(page);

            const columns = await columnsAt(
              page,
              page.getByRole("list", { name: "Series" }),
            );

            expect(columns.android).toBe(columns.app);
            expect(columns.android).toBeLessThan(columns.asItWas);
            expect(columns.together).toBe(columns.app);
          });
        });
      }

      test.describe(`a series' covers at ${where}`, () => {
        test.use({
          platform: "android",
          viewport,
          backend: new SectionShelf(volumes(1, 30)).backend(),
        });

        test("grow as they do with the app's own text, counting each once", async ({
          page,
        }) => {
          await page.goto("/");
          await page.goto(`/series/${SERIES_ID}`);
          const list = page.getByRole("list", { name: "Volumes" });
          await expect(list).toBeVisible();

          const columns = await columnsAt(page, list);

          expect(columns.android).toBe(columns.app);
          expect(columns.android).toBeLessThan(columns.asItWas);
          expect(columns.together).toBe(columns.app);
        });
      });

      test.describe(`an open Library at ${where}`, () => {
        test.use({
          platform: "android",
          viewport,
          backend: libraryWith({}),
        });

        test("keeps the first series on screen as Android's font size changes and back", async ({
          page,
        }) => {
          await openLibrary(page);
          await page.mouse.move(viewport.width / 2, viewport.height / 2);
          await expect(async () => {
            await page.mouse.wheel(0, 300);
            await expect(tile(page, "Sample Series 0060")).toBeInViewport({
              timeout: 200,
            });
          }).toPass();
          await settle(page.locator("main"));
          const first = await firstInView(page);
          await cutOffAtTheTop(page, first);
          await settle(page.locator("main"));
          const stood = await topOf(first);

          await setAndroidFontSize(page, LARGE);
          await settle(page.locator("main"));
          expect(Math.abs((await topOf(first)) - stood)).toBeLessThan(
            ONE_PIXEL,
          );
          await setAndroidFontSize(page, 1);
          await settle(page.locator("main"));

          await expect(first).toBeInViewport();
        });

        test("keeps the picks as Android's font size changes and back", async ({
          page,
        }) => {
          await openLibrary(page);
          await page
            .getByRole("button", { name: "More for the library" })
            .click();
          await page.getByRole("menuitem", { name: "Select series" }).click();
          for (const title of PICKED) {
            await tile(page, title).click();
          }
          const picks = PICKED.map((title) =>
            tile(page, title).getByRole("checkbox"),
          );

          for (const scale of [LARGE, 1]) {
            await setAndroidFontSize(page, scale);
            await settle(page.locator("main"));
            for (const pick of picks) {
              await expect(pick).toBeChecked();
            }
            await expect(page.getByText("2 selected")).toBeVisible();
          }
        });
      });
    }
  },
);
