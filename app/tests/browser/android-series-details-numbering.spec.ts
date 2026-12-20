import type { Locator, Page } from "@playwright/test";

import type { SeriesDetailSources } from "../../src/lib/ipc/bindings.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
} from "./fixtures.ts";
import {
  chapters,
  notPlacedYet,
  SectionShelf,
  volumes,
} from "./series-sections-shelf.ts";
import { SERIES_ID } from "./series-shelf.ts";

const SERIES = `/series/${SERIES_ID}`;
const NO_SOURCES: SeriesDetailSources = {
  title: null,
  year: null,
  creators: null,
  volumes: null,
  chapters: null,
  format: null,
};
const MISSING = [{ first: 5, last: 6 }];
const FIRST_PAGE_SIZE = 100;
const LARGE_CATALOG_SIZE = 2_000;

function panel(page: Page): Locator {
  return page.getByRole("region", { name: "About this series" });
}

function details(page: Page): Locator {
  return panel(page).getByRole("button", { name: "Details", exact: true });
}

function value(page: Page, term: string): Locator {
  return panel(page)
    .locator("dl > div")
    .filter({ has: page.getByRole("term").filter({ hasText: term }) })
    .getByRole("definition");
}

async function showDetails(page: Page): Promise<void> {
  await page.goto(SERIES);
  await details(page).click();
}

test.describe("numbering in Android Series Details", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's Series details");
  });

  test.describe("with confirmed ranges and folded volume chapters", () => {
    const shelf = new SectionShelf(
      [
        ...volumes(1, 2, 3, 7),
        { kind: "volume", numbers: { first: 8, last: 12 } },
        { kind: "chapter", numbers: { first: 4, last: 4 }, volume: 4 },
        ...chapters(97, 98, 99, 100, 101, 102),
        { kind: "special", title: "Summer Short" },
      ],
      MISSING,
    );
    const backend = shelf.backend();
    let sent: SeriesDetailSources | undefined;
    test.use({
      backend: {
        ...backend,
        seriesOverview: async (id) => {
          const overview = await backend.seriesOverview(id);
          return sent === undefined
            ? overview
            : { ...overview, detailSources: sent };
        },
      },
    });

    test.beforeEach(() => {
      sent = undefined;
    });

    test("shows confirmed and missing volumes and loose chapters with no invented source", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 320, height: 740 });
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await showDetails(page);

      const volumes = value(page, "Volumes");
      await volumes.scrollIntoViewIfNeeded();
      await expect(volumes).toBeInViewport();
      await expect(volumes).toHaveText("1–4 and 7–12 · 5–6 not in the folder");
      await expect(value(page, "Chapters")).toHaveText(
        "97–102, after Volume 12",
      );
      await expect(
        panel(page).getByText("From the file names", { exact: true }),
      ).toHaveCount(0);
      const fits = (term: string) =>
        value(page, term).evaluate(
          (line) => line.scrollWidth <= line.clientWidth,
        );
      expect(await fits("Volumes")).toBe(true);
      expect(await fits("Chapters")).toBe(true);
    });

    test("draws no number source when the engine sends none for them", async ({
      page,
    }) => {
      sent = { ...NO_SOURCES, title: "folderName" };
      await showDetails(page);

      await expect(value(page, "Title")).toContainText("From the folder name");
      await expect(value(page, "Volumes")).toHaveText(
        "1–4 and 7–12 · 5–6 not in the folder",
      );
      await expect(value(page, "Chapters")).toHaveText(
        "97–102, after Volume 12",
      );
      await expect(
        panel(page).getByText("From the file names", { exact: true }),
      ).toHaveCount(0);
    });

    test("says where the volume and chapter numbers came from when the engine sends it", async ({
      page,
    }) => {
      sent = { ...NO_SOURCES, volumes: "fileName", chapters: "files" };
      await showDetails(page);

      const volumes = value(page, "Volumes");
      await expect(volumes).toContainText(
        "1–4 and 7–12 · 5–6 not in the folder",
      );
      await expect(
        volumes.getByText("From the file names", { exact: true }),
      ).toBeVisible();
      const chapters = value(page, "Chapters");
      await expect(chapters).toContainText("97–102, after Volume 12");
      await expect(
        chapters.getByText("From the files (ComicInfo.xml)", { exact: true }),
      ).toBeVisible();
    });
  });

  test.describe("with sparse and partly unnumbered books", () => {
    test.use({
      backend: new SectionShelf([
        ...volumes(3, 7),
        { kind: "chapter" },
        ...chapters(8.5, 10),
      ]).backend(),
    });

    test("reports the known numbers without claiming the gaps or the unnumbered chapter", async ({
      page,
    }) => {
      await showDetails(page);

      await expect(value(page, "Volumes")).toHaveText("3 and 7");
      await expect(value(page, "Chapters")).toHaveText(
        "8.5 and 10, after Volume 7",
      );
      await expect(
        panel(page).getByText("not in the folder", { exact: false }),
      ).toHaveCount(0);
    });
  });

  test.describe("with only loose chapters", () => {
    test.use({ backend: new SectionShelf(chapters(97, 99)).backend() });

    test("leaves the chapter placement unspecified when there is no last volume", async ({
      page,
    }) => {
      await showDetails(page);

      await expect(value(page, "Volumes")).toHaveCount(0);
      await expect(value(page, "Chapters")).toHaveText("97 and 99");
    });
  });

  test.describe("with books that have no displayed numbering", () => {
    test.use({
      backend: new SectionShelf(notPlacedYet("Harbour Almanac")).backend(),
    });

    test("omits Volumes and Chapters", async ({ page }) => {
      await showDetails(page);

      await expect(value(page, "Title")).toBeVisible();
      await expect(value(page, "Volumes")).toHaveCount(0);
      await expect(value(page, "Chapters")).toHaveCount(0);
    });
  });

  test.describe("with an older overview response", () => {
    const shelf = new SectionShelf(
      [...volumes(4, 7), ...chapters(97)],
      MISSING,
    );
    const backend = shelf.backend();
    const listings: Parameters<FakeBackend["seriesBooks"]>[1][] = [];
    test.use({
      backend: {
        ...backend,
        seriesOverview: async (id) => {
          const overview = { ...(await backend.seriesOverview(id)) };
          delete overview.numbering;
          return overview;
        },
        seriesBooks: (id, listing, after) => {
          listings.push(listing);
          return backend.seriesBooks(id, listing, after);
        },
      },
    });

    test("keeps the already-known gaps without enumerating sections", async ({
      page,
    }) => {
      listings.length = 0;
      await page.goto(SERIES);
      await expect(
        page
          .getByRole("list", { name: "Volumes", exact: true })
          .getByRole("link", { name: /^Volume 4\b/ }),
      ).toBeVisible();
      expect(listings.map(({ section }) => section)).toEqual(["volumes"]);

      await details(page).click();
      await expect(value(page, "Volumes")).toHaveText("5–6 not in the folder");
      await expect(value(page, "Chapters")).toHaveCount(0);
      expect(listings.map(({ section }) => section)).toEqual(["volumes"]);
    });
  });

  test.describe("with a 2,000-book catalog", () => {
    const shelf = new SectionShelf(
      volumes(
        ...Array.from({ length: LARGE_CATALOG_SIZE }, (_, index) =>
          index < FIRST_PAGE_SIZE ? index + 1 : index + 4,
        ),
      ),
      [{ first: 101, last: 103 }],
    );
    const backend = shelf.backend();
    const asked: (string | null)[] = [];

    test.use({
      backend: {
        ...backend,
        seriesOverview: async (id) => ({
          ...(await backend.seriesOverview(id)),
          numbering: {
            volumes: {
              ranges: [
                { first: 1, last: 100 },
                { first: 104, last: 2_003 },
              ],
              moreRanges: 0,
            },
            looseChapters: { ranges: [], moreRanges: 0 },
          },
        }),
        seriesBooks: async (id, listing, after) => {
          asked.push(after);
          const { books } = await backend.seriesBooks(id, listing, null);
          const start = after === null ? 0 : Number(after);
          const end = start + FIRST_PAGE_SIZE;
          return {
            books: books.slice(start, end),
            next:
              listing.section === "volumes" && end < books.length
                ? String(end)
                : null,
          };
        },
      },
    });

    test("opens and reopens using the overview without requesting more books", async ({
      page,
    }) => {
      asked.length = 0;
      await page.goto(SERIES);
      await expect(
        page
          .getByRole("list", { name: "Volumes", exact: true })
          .getByRole("link", { name: /^Volume 1\b/ }),
      ).toBeVisible();
      await framesPassed(page);
      expect(asked).toEqual([null]);

      const expected = "1–100 and 104–2,003 · 101–103 not in the folder";
      await details(page).click();
      await expect(value(page, "Volumes")).toHaveText(expected);
      await details(page).click();
      await details(page).click();
      await expect(value(page, "Volumes")).toHaveText(expected);
      expect(asked).toEqual([null]);
    });
  });

  test.describe("when a catalog refresh overlaps loading the book list", () => {
    const shelf = new SectionShelf(volumes(1, 2, 3));
    const backend = shelf.backend();
    let latest: boolean;
    let oldBooks: PromiseWithResolvers<undefined>;
    let oldStarted: PromiseWithResolvers<undefined>;
    let oldReturned: PromiseWithResolvers<undefined>;

    test.use({
      backend: {
        ...backend,
        seriesOverview: async (id) => {
          const shown = await backend.seriesOverview(id);
          const missingVolumes = latest ? [] : [{ first: 2, last: 2 }];
          const ranges = latest
            ? [{ first: 1, last: 3 }]
            : [
                { first: 1, last: 1 },
                { first: 3, last: 3 },
              ];
          return {
            ...shown,
            missingVolumes,
            numbering: {
              volumes: { ranges, moreRanges: 0 },
              looseChapters: { ranges: [], moreRanges: 0 },
            },
          };
        },
        seriesBooks: async (id, listing, after) => {
          const page = await backend.seriesBooks(id, listing, after);
          if (!latest && listing.section == null) {
            oldStarted.resolve(undefined);
            await oldBooks.promise;
            oldReturned.resolve(undefined);
            return {
              ...page,
              books: page.books.filter((book) => book.numbers?.first !== 2),
            };
          }
          return page;
        },
      },
    });

    test.beforeEach(() => {
      latest = false;
      oldBooks = Promise.withResolvers<undefined>();
      oldStarted = Promise.withResolvers<undefined>();
      oldReturned = Promise.withResolvers<undefined>();
    });

    test("keeps present and missing volumes in the same snapshot", async ({
      page,
    }) => {
      await showDetails(page);
      await oldStarted.promise;
      const shown = value(page, "Volumes");
      await expect(shown).toHaveText("1 and 3 · 2 not in the folder");

      latest = true;
      await emitFakeEvent(page, "library-changed");
      await expect(shown).toHaveText("1–3");

      oldBooks.resolve(undefined);
      await oldReturned.promise;
      await framesPassed(page);
      await expect(shown).toHaveText("1–3");
    });
  });

  test.describe("with many disjoint missing volumes", () => {
    const missing = Array.from({ length: 15 }, (_, index) => {
      const volume = (index + 1) * 2;
      return { first: volume, last: volume };
    });
    const held = Array.from({ length: 16 }, (_, index) => 2 * index + 1);
    test.use({
      backend: new SectionShelf(volumes(...held), missing).backend(),
    });

    test("bounds the missing-volume description and counts the remaining gaps", async ({
      page,
    }) => {
      await showDetails(page);

      const volumes = value(page, "Volumes");
      await expect(volumes).toContainText("23, plus 4 more ranges");
      await expect(volumes).toContainText(
        "24, plus 3 more ranges not in the folder",
      );
      await expect(volumes).not.toContainText("26");
    });
  });

  test.describe("with more ranges than one Details row can show", () => {
    const shelf = new SectionShelf([...volumes(1, 3), ...chapters(97)]);
    const backend = shelf.backend();
    test.use({
      backend: {
        ...backend,
        seriesOverview: async (id) => ({
          ...(await backend.seriesOverview(id)),
          numbering: {
            volumes: {
              ranges: [
                { first: 1, last: 1 },
                { first: 3, last: 3 },
              ],
              moreRanges: 1,
            },
            looseChapters: {
              ranges: [{ first: 97, last: 97 }],
              moreRanges: 2,
            },
          },
        }),
      },
    });

    test("says how many exact ranges continue beyond the displayed numbers", async ({
      page,
    }) => {
      await showDetails(page);

      await expect(value(page, "Volumes")).toHaveText(
        "1 and 3, plus 1 more range",
      );
      await expect(value(page, "Chapters")).toHaveText(
        "97, plus 2 more ranges, after Volume 3",
      );
    });

    test("leaves the phone numbering outside a wider Android Details panel", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 640, height: 740 });
      await showDetails(page);

      await expect(value(page, "Title")).toBeVisible();
      await expect(value(page, "Volumes")).toHaveCount(0);
      await expect(value(page, "Chapters")).toHaveCount(0);
    });
  });
});
