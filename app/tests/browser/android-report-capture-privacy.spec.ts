import type { Page } from "@playwright/test";

import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import { notices } from "./failed-actions.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { CommandFailure, emitFakeEvent } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { foundByTitle } from "./found-series.ts";
import { pressControl, waitForTheBook } from "./reader-book.ts";
import { sampleLibraryOn } from "./screens.ts";
import { REAL_NAMES } from "./screenshot-mode-names.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const REPORT = "/settings/about/report";
const PREVIEW_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==";
const TYPED_TITLE = "Sample Series 01";
const ADULT_TITLES = new Set(["Sample Series 0003", "Sample Series 0007"]);

let captured: string[];
let finishCapture: () => void;
let shownPage: Page | undefined;
let isEngineOn: boolean;

function heldCaptures(backend: FakeBackend): FakeBackend {
  return {
    ...backend,
    setScreenshotMode: (on) => {
      const told = backend.setScreenshotMode(on);
      const page = shownPage;
      if (on !== isEngineOn && page !== undefined) {
        setTimeout(() => {
          void emitFakeEvent(page, "library-changed").catch(() => undefined);
        }, 0);
      }
      isEngineOn = on;
      return told;
    },
    captureProblemReportScreenshot: async (id) => {
      captured.push(id);
      await new Promise<void>((resolve) => {
        finishCapture = resolve;
      });
      return PREVIEW_PNG;
    },
  };
}

interface Drawn {
  readonly leaks: readonly string[];
  readonly media: number;
}

async function drawnWhileCapturing(page: Page): Promise<Drawn> {
  await expect.poll(() => captured.length).toBe(1);
  await expect(page.locator("body")).toHaveAttribute(
    "data-report-capture-active",
    /./u,
  );
  const shown = await page.evaluate(() => ({
    text: document.body.innerText,
    media: [
      ...document.querySelectorAll("img, picture, canvas, video, iframe"),
    ].filter(
      (element) =>
        getComputedStyle(element).visibility !== "hidden" &&
        element.getClientRects().length > 0,
    ).length,
  }));
  return {
    leaks: REAL_NAMES.filter((name) => name.test(shown.text)).map(String),
    media: shown.media,
  };
}

/** Every container a notice can show in carries the region mark, so the picture is safe only if each one is hidden, notice or not. */
async function noticeRegionsShown(page: Page): Promise<string[]> {
  return page
    .locator("[data-notice-region]")
    .evaluateAll((regions) =>
      regions
        .filter((region) => getComputedStyle(region).visibility !== "hidden")
        .map((region) => region.outerHTML.slice(0, 80)),
    );
}

/** The drawn text at the moment of the picture, or "refused" when the capture would not take it. */
async function drawnOrRefused(page: Page): Promise<string> {
  await expect
    .poll(
      async () =>
        captured.length > 0 ||
        (await page
          .getByText(
            /Couldn’t take a screenshot\. Try again\.|The screen was still changing\. Try again\./u,
          )
          .count()) > 0,
    )
    .toBe(true);
  if (captured.length === 0) {
    return "refused";
  }
  return page.evaluate(() => document.body.innerText);
}

async function startCapturing(page: Page): Promise<void> {
  await page.goto(REPORT);
  await page.getByRole("button", { name: "Add a screenshot" }).click();
  await expect(
    page
      .getByRole("region", { name: "Screenshot for the report" })
      .getByRole("button", { name: "Capture" }),
  ).toBeFocused();
}

async function capture(page: Page): Promise<void> {
  await page
    .getByRole("region", { name: "Screenshot for the report" })
    .getByRole("button", { name: "Capture" })
    .click();
}

async function openASeries(page: Page): Promise<void> {
  await page.locator('main a[href^="/series/"]').first().click();
  await expect(page).toHaveURL(/\/series\/[^/]+$/u);
}

test.describe(
  "Android report screenshots of a real screen",
  { tag: "@native" },
  () => {
    test.beforeEach(({ page, platform }) => {
      test.skip(platform !== "android", "Android report screenshots");
      captured = [];
      finishCapture = () => undefined;
      shownPage = page;
      isEngineOn = false;
    });

    test.describe("in the sample library", () => {
      test.use({
        backend: heldCaptures({
          ...sampleLibraryOn("android"),
          bookmarkPages: () => {
            throw new CommandFailure({
              code: "internal",
              message: "the bookmark was not kept",
            });
          },
        }),
      });

      const SCREENS: readonly (readonly [
        string,
        (page: Page) => Promise<void>,
      ])[] = [
        ["the Library", () => Promise.resolve()],
        ["a series' page", openASeries],
        [
          "History",
          async (page) => {
            await page.getByRole("link", { name: "History" }).click();
            await expect(page).toHaveURL(/\/history$/u);
          },
        ],
        [
          "the reader",
          async (page) => {
            await openASeries(page);
            await page.locator('main a[href^="/read/"]').first().click();
            await expect(page).toHaveURL(/\/read\//u);
            await waitForTheBook(page);
          },
        ],
      ];

      for (const [where, goTo] of SCREENS) {
        test(`pictures ${where} with stand-ins for every name and no picture drawn`, async ({
          page,
        }) => {
          await startCapturing(page);
          await goTo(page);

          await capture(page);

          expect(await drawnWhileCapturing(page)).toEqual({
            leaks: [],
            media: 0,
          });
          finishCapture();
        });
      }

      test("leaves a notice showing in the app out of the picture", async ({
        page,
      }) => {
        await page.goto(REPORT);
        await page.getByRole("button", { name: "Save as a file" }).click();
        const notice = page.getByText("Report saved");
        await expect(notice).toBeVisible();
        await page.getByRole("button", { name: "Add a screenshot" }).click();
        await expect(notice).toBeVisible();

        await capture(page);

        expect(await drawnWhileCapturing(page)).toEqual({
          leaks: [],
          media: 0,
        });
        await expect(notice).toBeHidden();
        expect(await noticeRegionsShown(page)).toEqual([]);
        finishCapture();
      });

      test("leaves the reader's own notice out of the picture", async ({
        page,
      }) => {
        await startCapturing(page);
        await openASeries(page);
        await page.locator('main a[href^="/read/"]').first().click();
        await pressControl(
          page
            .locator("main > header")
            .getByRole("button", { name: "Bookmark this page" }),
        );
        const failure = /^Couldn’t change the bookmark on page \d+$/u;
        const notice = page.getByText(failure);
        await expect(notice).toBeVisible();
        await expect(
          notices(page)
            .filter({ has: notice })
            .getByRole("button", { name: "Try again" }),
        ).toBeVisible();

        await capture(page);

        expect(await drawnWhileCapturing(page)).toEqual({
          leaks: [],
          media: 0,
        });
        await expect(notice).toBeHidden();
        expect(await noticeRegionsShown(page)).toEqual([]);
        finishCapture();
      });

      test("pictures a search without the words typed into it", async ({
        page,
      }) => {
        await startCapturing(page);
        await page.getByRole("link", { name: "Search the library" }).click();
        const field = page.getByRole("searchbox").first();
        await field.fill(TYPED_TITLE);
        await expect(page.getByText(TYPED_TITLE).first()).toBeAttached();

        await capture(page);

        expect(await drawnWhileCapturing(page)).toEqual({
          leaks: [],
          media: 0,
        });
        await expect(field).toHaveCSS("color", "rgba(0, 0, 0, 0)");
        finishCapture();
      });
    });

    test.describe("searching for a series for adults by its title", () => {
      const ADULT_SERIES = sampleSeries(3)
        .slice(-1)
        .map((series) => ({ ...series, isAdult: true }));
      const ADULT_TITLE = "Sample Series 0003";
      const found = () => (isEngineOn ? [] : ADULT_SERIES);

      test.use({
        backend: heldCaptures({
          ...DEFAULT_BACKEND,
          librarySearch: () => ({ series: foundByTitle(found()), next: null }),
          librarySearchCount: () => found().length,
        }),
      });

      test("keeps the typed title out of the lines Screenshot mode brings in", async ({
        page,
      }) => {
        await startCapturing(page);
        await page.getByRole("link", { name: "Search the library" }).click();
        await page.getByRole("searchbox").first().fill(ADULT_TITLE);
        await expect(page.getByText(ADULT_TITLE).first()).toBeVisible();

        await capture(page);

        const drawn = await drawnOrRefused(page);
        expect(drawn.includes(ADULT_TITLE)).toBe(false);
        finishCapture();
      });
    });

    test.describe("in a library with series for adults", () => {
      const LIBRARY = sampleSeries(12).map((series) => ({
        ...series,
        isAdult: ADULT_TITLES.has(series.title),
      }));
      const admitted = (adult: string) =>
        LIBRARY.filter((series) =>
          adult === "hide"
            ? !series.isAdult
            : adult === "only"
              ? series.isAdult
              : true,
        );

      test.use({
        backend: heldCaptures({
          ...DEFAULT_BACKEND,
          librarySeries: (after, listing) =>
            pagedSeries(() => admitted(listing.filter.adult))(after, listing),
          librarySeriesCount: (filter) => admitted(filter.adult).length,
          libraryView: () => DEFAULT_LIBRARY_VIEW,
        }),
      });

      test("leaves series for adults out of the picture", async ({ page }) => {
        await startCapturing(page);
        const series = page
          .getByRole("list", { name: "Series" })
          .getByRole("listitem");
        await expect(series).toHaveCount(LIBRARY.length);

        await capture(page);
        await expect.poll(() => captured.length).toBe(1);

        await expect(series).toHaveCount(LIBRARY.length - ADULT_TITLES.size);
        finishCapture();
      });
    });
  },
);
