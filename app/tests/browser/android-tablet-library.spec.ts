import type { Locator, Page } from "@playwright/test";

import type { LibraryView, OnCovers } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { devToolsFinger } from "./touch-finger.ts";

const SIDEWAYS = { width: 1280, height: 800 } as const;
const NARROWER = { width: 1024, height: 768 } as const;
const MANY_SERIES = 240;
const ROW_GAP = 16;
const CHIPS_TO_COVERS = 20;
const BAR = 48;
const NOTHING_BUT_A_COUNT = /^\s*\d*\s*$/;
const HANDLE = "[data-fast-scroll-handle]";

const EVERY_MARK: OnCovers = {
  showsUnreadCount: true,
  showsVolumeAndChapterCounts: true,
  showsLanguage: true,
  showsReadingProgress: true,
  showsDownloaded: true,
  showsContinueButton: false,
};

const sample = freshSampleLibraryOn("android", { content: "designs" });

function libraryWith(change: Partial<LibraryView>): FakeBackend {
  return {
    ...sample.backend,
    libraryView: async () => ({
      ...(await sample.backend.libraryView()),
      ...change,
    }),
  };
}

test.beforeEach(() => {
  sample.startAfresh();
});

function tiles(page: Page): Locator {
  return page.locator("main [data-series-id]");
}

function tile(page: Page, title: string): Locator {
  return tiles(page).filter({ hasText: title }).first();
}

function coverOf(series: Locator): Locator {
  return series.locator(".aspect-cover").first();
}

function style(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
}

async function openLibrary(page: Page): Promise<void> {
  await serveSampleArt(page);
  await page.goto("/");
  await expect(tiles(page).first()).toBeVisible();
  await settle(page.locator("main"));
}

test.describe(
  "the Library on an Android tablet held sideways",
  { tag: "@native" },
  () => {
    testOnlyInItsWebview("android");
    test.use({
      platform: "android",
      viewport: SIDEWAYS,
      backend: libraryWith({ onCovers: EVERY_MARK }),
    });

    test("draws the search field as Android's, with no shortcut", async ({
      page,
    }) => {
      await openLibrary(page);
      const field = page.getByRole("searchbox");
      const group = field.locator("xpath=..");

      const [box, icon] = await Promise.all([
        boxOf(group),
        boxOf(group.locator("svg, [data-icon]").first()),
      ]);

      expect(box.height).toBe(40);
      expect([icon.width, icon.height]).toEqual([24, 24]);
      expect([
        await style(field, "font-size"),
        await style(field, "line-height"),
      ]).toEqual(["16px", "24px"]);
      await expect(group.locator("kbd")).toHaveCount(0);
    });

    test("draws the bar's buttons 40 px high, More round and without a line", async ({
      page,
    }) => {
      await openLibrary(page);
      const named = (name: string) => page.getByRole("button", { name });
      const filter = named("Sort and filter");
      const view = named("View options");
      const more = named("More for the library");

      const [filterBox, viewBox, moreBox] = await Promise.all(
        [filter, view, more].map(boxOf),
      );

      expect([filterBox?.height, viewBox?.height]).toEqual([40, 40]);
      expect([moreBox?.width, moreBox?.height]).toEqual([40, 40]);
      expect(await style(filter, "padding-inline-start")).toBe("16px");
      expect(await style(view, "padding-inline-start")).toBe("16px");
      expect(await style(more, "border-top-width")).toBe("0px");
    });

    test("keeps the title, the count and the bar's buttons on one row, 48 px high", async ({
      page,
    }) => {
      await openLibrary(page);

      const title = await boxOf(
        page.getByRole("heading", { name: "Library", exact: true }),
      );
      const count = await boxOf(page.getByText(/^\d+ series$/u));
      const field = await boxOf(
        page.getByRole("searchbox").locator("xpath=.."),
      );

      expect(count.x).toBeGreaterThan(title.x + title.width);
      expect(count.y).toBeGreaterThanOrEqual(title.y);
      expect(count.y + count.height).toBeLessThanOrEqual(
        title.y + title.height,
      );
      expect(field.y).toBeLessThan(title.y + title.height);
      expect(
        (await boxOf(page.getByRole("main").locator("header").first())).height,
      ).toBe(BAR);
    });

    test("fills Filter while filters are on and starts the covers 20 px under them", async ({
      page,
    }) => {
      await openLibrary(page);
      const filter = page.getByRole("button", { name: /^Sort and filter/u });
      expect(await style(filter, "background-color")).toBe("rgba(0, 0, 0, 0)");

      await filter.click();
      const sheet = page.getByRole("dialog", { name: "Sort and filter" });
      await sheet.getByRole("radio", { name: "Unread" }).click();
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
      await page.mouse.move(0, 0);
      await settle(page.locator("main"));

      expect(await style(filter, "background-color")).toBe(
        await tokenColour(page, "--color-native-button-secondary"),
      );
      const chip = await boxOf(
        page
          .getByRole("list", { name: "Filters in use" })
          .locator("li")
          .first(),
      );
      const cover = await boxOf(coverOf(tiles(page).first()));
      expect(cover.y - chip.y - chip.height).toBe(CHIPS_TO_COVERS);
    });

    test("draws the phone's tabs with only an arrow at their end", async ({
      page,
    }) => {
      await openLibrary(page);
      const all = page.getByRole("tab", { name: "All", exact: true });
      const arrow = page.getByRole("button", { name: "Every category" });

      const box = await boxOf(all);

      expect(box.height).toBe(48);
      expect(box.width).toBeGreaterThanOrEqual(80);
      expect(await style(all, "padding-inline-start")).toBe("16px");
      expect(await style(all, "color")).toBe(
        await tokenColour(page, "--color-accent"),
      );
      expect(
        await all.evaluate((tab) => getComputedStyle(tab, "::after").height),
      ).toBe("3px");
      await expect(arrow).toHaveText("");
    });

    test("lists every category in a sheet and opens the chosen one", async ({
      page,
    }) => {
      await openLibrary(page);

      await page.getByRole("button", { name: "Every category" }).click();
      const sheet = page.getByRole("dialog", { name: "Categories" });
      await settle(sheet);
      const last = sheet.getByRole("radio").last();
      const name = (await last.innerText()).trim();
      await last.click();

      await expect(sheet).toHaveCount(0);
      await expect(
        page.getByRole("tab", { name, exact: true }),
      ).toHaveAttribute("aria-selected", "true");
    });

    test("draws the covers and their marks as the phone does", async ({
      page,
    }) => {
      await openLibrary(page);
      const series = tile(page, "Sample Series 01");
      const cover = coverOf(series);
      const title = series.getByText("Sample Series 01", { exact: true });

      const [box, unread, downloaded] = await Promise.all([
        boxOf(cover),
        boxOf(series.locator("[role=img][aria-label$=unread]")),
        boxOf(series.locator("[role=img][aria-label^=Downloaded]")),
      ]);

      expect(await style(cover, "border-radius")).toBe("4px");
      expect(await style(cover, "border-top-width")).toBe("0px");
      expect([unread.height, unread.x - box.x, unread.y - box.y]).toEqual([
        16, 4, 4,
      ]);
      expect([
        downloaded.width,
        box.x + box.width - downloaded.x - downloaded.width,
        downloaded.y - box.y,
      ]).toEqual([20, 4, 4]);
      expect([
        await style(title.first(), "font-size"),
        await style(title.first(), "line-height"),
        await style(title.first(), "font-weight"),
      ]).toEqual(["14px", "20px", "400"]);
      await expect(series).toContainText("3 volumes");
    });

    test("starts every title in a row at one height, 16 px between the rows", async ({
      page,
    }) => {
      await openLibrary(page);
      const rowsOfTitles = () =>
        tiles(page).evaluateAll((series) => {
          const rows = new Map<number, { end: number; titles: number[] }>();
          for (const one of series) {
            const { top, bottom } = one.getBoundingClientRect();
            const row = rows.get(top) ?? { end: bottom, titles: [] };
            const title = one.querySelector("p")?.getBoundingClientRect().top;
            row.end = Math.max(row.end, bottom);
            row.titles.push(Math.round(title ?? Number.NaN));
            rows.set(top, row);
          }
          return [...rows].map(([start, row]) => ({ start, ...row }));
        });
      await expect
        .poll(async () => (await rowsOfTitles()).length)
        .toBeGreaterThan(1);

      const [first, second] = await rowsOfTitles();

      expect(new Set(first?.titles).size).toBe(1);
      expect(first?.titles.length).toBeGreaterThan(1);
      expect((second?.start ?? 0) - (first?.end ?? 0)).toBeCloseTo(ROW_GAP, 0);
    });

    test("says a cover's title first, then its volumes and what is unread", async ({
      page,
    }) => {
      await openLibrary(page);

      await expect(
        tile(page, "Sample Series 01").getByRole("link"),
      ).toHaveAccessibleName(/^Sample Series 01.*3 volumes.*unread/u);
    });

    test("reaches the same parts in a narrower window, where search and the filter are icons", async ({
      page,
    }) => {
      await page.setViewportSize(NARROWER);
      await openLibrary(page);

      const buttons = [
        page.getByRole("link", { name: "Search" }).last(),
        ...["Sort and filter", "View options", "More for the library"].map(
          (name) => page.getByRole("button", { name }),
        ),
      ];

      for (const button of buttons) {
        await expect(button).toBeVisible();
        await expect(button).toHaveText(NOTHING_BUT_A_COUNT);
      }
      expect(await sidewaysOverflow(page, "body")).toEqual([]);
    });

    test("keeps a cover at its size under the finger", async ({ page }) => {
      await openLibrary(page);
      const link = tiles(page).first().locator("[data-pickable-link]");
      const box = await boxOf(link);

      const finger = await devToolsFinger(
        page,
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
        { steps: 1 },
      );

      await expect(link).toHaveAttribute("data-ripple");
      expect(await link.getAttribute("data-pressed")).toBeNull();
      await finger.release();
    });

    test("keeps every part whole at the largest text", async ({ page }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openLibrary(page);

      expect(await sidewaysOverflow(page, "body")).toEqual([]);
      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test.describe("with more series than eight screens hold", () => {
      test.use({
        backend: {
          ...libraryWith({}),
          librarySeries: pagedSeries(() => sampleSeries(MANY_SERIES)),
          librarySeriesCount: () => MANY_SERIES,
        },
      });

      test("shows the scroll handle only while the page moves", async ({
        page,
      }) => {
        await openLibrary(page);
        const handle = page.locator(HANDLE);
        await expect(handle).toHaveCount(1);
        await expect(handle).toBeHidden();

        await page.mouse.move(SIDEWAYS.width / 2, SIDEWAYS.height / 2);
        await page.mouse.wheel(0, SIDEWAYS.height);

        await expect(handle).toBeVisible();
        await expect(handle).toBeHidden();
      });
    });
  },
);
