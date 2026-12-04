import type { Locator, Page } from "@playwright/test";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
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
const MISSING = [{ first: 5, last: 6 }];
const FIRST_PAGE_SIZE = 100;
const LARGE_CATALOG_SIZE = 2_000;
const AFTER_FIRST = String(FIRST_PAGE_SIZE);
const LOADING_DETAILS = "Loading volume and chapter numbers…";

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
    test.use({ backend: shelf.backend() });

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

  test.describe("with an unavailable volume listing", () => {
    const shelf = new SectionShelf(
      [...volumes(4, 7), ...chapters(97)],
      MISSING,
    );
    const backend = shelf.backend();
    test.use({
      backend: {
        ...backend,
        seriesBooks: (id, listing, after) => {
          if (listing.section === "volumes") {
            throw new CommandFailure({
              code: "internal",
              message: "the volumes could not be listed",
            });
          }
          return backend.seriesBooks(id, listing, after);
        },
      },
    });

    test("keeps the known gap and the independent chapter numbers", async ({
      page,
    }) => {
      await showDetails(page);

      await expect(value(page, "Volumes")).toHaveText("5–6 not in the folder");
      await expect(value(page, "Chapters")).toHaveText("97, after Volume 7");
      await expect(
        panel(page).getByText("Some numbering couldn’t be loaded.", {
          exact: true,
        }),
      ).toBeVisible();
    });
  });

  test.describe("with a long paged catalog", () => {
    const shelf = new SectionShelf(
      volumes(
        ...Array.from({ length: LARGE_CATALOG_SIZE }, (_, index) =>
          index < FIRST_PAGE_SIZE ? index + 1 : index + 4,
        ),
      ),
    );
    const backend = shelf.backend();
    const asked: (string | null)[] = [];
    let second: PromiseWithResolvers<undefined>;
    let secondRead: PromiseWithResolvers<undefined>;

    const paged: FakeBackend["seriesBooks"] = async (id, listing, after) => {
      const result = await backend.seriesBooks(id, listing, null);
      if (listing.section !== "volumes") {
        return { books: result.books.slice(0, FIRST_PAGE_SIZE), next: null };
      }
      asked.push(after);
      const start = after === null ? 0 : Number(after);
      const end = start + FIRST_PAGE_SIZE;
      if (after === AFTER_FIRST) {
        await second.promise;
        secondRead.resolve(undefined);
      }
      return {
        books: result.books.slice(start, end),
        next: end < result.books.length ? String(end) : null,
      };
    };

    test.use({ backend: { ...backend, seriesBooks: paged } });

    test.beforeEach(() => {
      asked.length = 0;
      second = Promise.withResolvers<undefined>();
      secondRead = Promise.withResolvers<undefined>();
    });

    test("reads the numbering by page on first expansion and reuses it when reopened", async ({
      page,
    }) => {
      await page.goto(SERIES);
      await expect(
        panel(page).getByRole("heading", { level: 1 }),
      ).toBeVisible();
      await expect(
        page
          .getByRole("list", { name: "Volumes", exact: true })
          .getByRole("link", { name: /^Volume 1\b/ }),
      ).toBeVisible();
      await framesPassed(page);
      expect(asked).toEqual([]);

      await details(page).click();
      await expect(
        panel(page).getByText(LOADING_DETAILS, { exact: true }),
      ).toBeVisible();
      await expect.poll(() => asked).toEqual([null, AFTER_FIRST]);
      await expect(value(page, "Volumes")).toHaveCount(0);
      second.resolve(undefined);

      const expected = "1–100 and 104–2,003";
      await expect(value(page, "Volumes")).toHaveText(expected);
      await details(page).click();
      await details(page).click();
      await expect(value(page, "Volumes")).toHaveText(expected);
      expect(asked).toHaveLength(LARGE_CATALOG_SIZE / FIRST_PAGE_SIZE);
    });

    test("stops requesting pages after Details is closed", async ({ page }) => {
      await showDetails(page);
      await expect.poll(() => asked).toEqual([null, AFTER_FIRST]);

      await details(page).click();
      await expect(details(page)).toHaveAttribute("aria-expanded", "false");
      second.resolve(undefined);
      await secondRead.promise;
      await framesPassed(page);

      expect(asked).toEqual([null, AFTER_FIRST]);
      await expect(value(page, "Volumes")).toHaveCount(0);
    });
  });
});
