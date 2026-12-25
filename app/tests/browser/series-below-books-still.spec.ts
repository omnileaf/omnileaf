import type { Locator, Page } from "@playwright/test";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import { expect, framesPassed, test } from "./fixtures.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import { NOT_STARTED, readerBook, servePages } from "./reader-book.ts";
import {
  chapters,
  SectionShelf,
  type ShelvedBook,
  volumes,
} from "./series-sections-shelf.ts";
import {
  BOOKS_PER_PAGE,
  FakeShelf,
  SERIES_ID,
  SERIES_TITLE,
} from "./series-shelf.ts";

const RELATED_HEADING = "Also in your library";
const RELATED = [
  {
    id: "0190a3e4-0000-8000-8000-0000000000a7",
    localNumber: 7,
    title: "Sample Series 07",
    cover: null,
    bookCount: 5,
    readCount: 3,
    reason: { kind: "sameWriter" as const },
    isAdult: false,
  },
];
const FEW = [1, 2, 3, 4, 5, 6];
const UNREAD = { state: "notStarted" } as const;

type BooksAnswer = FakeBackend["seriesBooks"];

let bookReads: HeldReads = { isHolding: false, waiting: [] };

test.beforeEach(() => {
  bookReads = { isHolding: false, waiting: [] };
});

function withRelated(
  backend: FakeBackend,
  answerBooks: BooksAnswer = backend.seriesBooks,
): FakeBackend {
  return {
    ...backend,
    seriesOverview: async (id) => ({
      ...(await backend.seriesOverview(id)),
      related: RELATED,
    }),
    seriesBooks: async (...asked) => {
      await answerOnceReleased(bookReads);
      return answerBooks(...asked);
    },
    openBook: (id) => ({
      ...readerBook(NOT_STARTED),
      id,
      series: SERIES_ID,
      seriesTitle: SERIES_TITLE,
    }),
  };
}

function shelved(books: readonly ShelvedBook[]): FakeBackend {
  return new SectionShelf(books).backend();
}

function related(page: Page): Locator {
  return page.getByRole("region", { name: RELATED_HEADING });
}

/** Notes where each frame draws the section, asking an intersection observer since it answers after the page's own resize observers have set their sizes. */
async function watchRelated(page: Page): Promise<void> {
  await page.addInitScript((heading) => {
    const seen: number[] = [];
    Object.assign(window, { relatedTops: seen });
    const eachFrame = () => {
      const shown = [...document.querySelectorAll("main h2")].find(
        (one) => one.textContent.trim() === heading,
      );
      if (shown !== undefined) {
        const drawn = new IntersectionObserver((entries) => {
          drawn.disconnect();
          seen.push(...entries.map((entry) => entry.boundingClientRect.top));
        });
        drawn.observe(shown);
      }
      requestAnimationFrame(eachFrame);
    };
    requestAnimationFrame(eachFrame);
  }, RELATED_HEADING);
}

async function placesSeen(page: Page): Promise<number[]> {
  await framesPassed(page);
  await framesPassed(page);
  const tops = await page.evaluate(
    () => Reflect.get(window, "relatedTops") as number[],
  );
  return [...new Set(tops)];
}

async function openWithBooksHeld(page: Page): Promise<void> {
  bookReads.isHolding = true;
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
  await expect.poll(() => bookReads.waiting.length).toBeGreaterThan(0);
  await framesPassed(page);
}

for (const { name, books } of [
  { name: "only chapters", books: chapters(...FEW) },
  { name: "volumes", books: volumes(...FEW) },
  {
    name: "volumes and chapters",
    books: [...volumes(...FEW), ...chapters(...FEW)],
  },
]) {
  test.describe(
    `a series with ${name}, whose books answer late`,
    { tag: "@native" },
    () => {
      test.use({ backend: withRelated(shelved(books)) });

      test("never moves Also in your library once it is drawn", async ({
        page,
      }) => {
        await watchRelated(page);
        await openWithBooksHeld(page);

        releaseEvery(bookReads);

        await expect(related(page)).toBeAttached();
        await expect(
          page.getByRole("main").locator('a[href*="/read/"]').first(),
        ).toBeAttached();
        expect(await placesSeen(page)).toHaveLength(1);
      });
    },
  );
}

test.describe(
  "a series longer than one page of books",
  { tag: "@native" },
  () => {
    let shelf = new FakeShelf([]);
    let laterPages = Promise.withResolvers<undefined>();

    test.beforeEach(() => {
      laterPages = Promise.withResolvers<undefined>();
      shelf = new FakeShelf(
        Array.from({ length: BOOKS_PER_PAGE + FEW.length }, () => UNREAD),
        { related: RELATED },
      );
      shelf.holdPagesAfterTheFirst(laterPages.promise);
    });

    test.use({
      backend: {
        ...new FakeShelf([]).backend(),
        seriesOverview: (id) => shelf.backend().seriesOverview(id),
        seriesBooks: (...asked) => shelf.backend().seriesBooks(...asked),
      },
    });

    test("shows Also in your library only under the last of them", async ({
      page,
    }) => {
      const lastBook = page.locator(
        `main a[href$="/read/${shelf.idOf(BOOKS_PER_PAGE + FEW.length - 1)}"]`,
      );
      const scrollToEnd = () =>
        page.getByRole("main").evaluate((main) => {
          main.scrollTo({ top: main.scrollHeight });
        });
      await page.goto(`/series/${SERIES_ID}`);
      await expect(
        page
          .getByRole("main")
          .locator(`a[href$="/read/${shelf.idOf(1)}"]`)
          .first(),
      ).toBeAttached();
      await scrollToEnd();
      await framesPassed(page);
      await expect(related(page)).toHaveCount(0);

      laterPages.resolve(undefined);

      await expect
        .poll(async () => {
          await scrollToEnd();
          return lastBook.count();
        })
        .toBeGreaterThan(0);
      await expect(related(page)).toBeAttached();
    });
  },
);

test.describe(
  "a series whose books could not be read",
  { tag: "@native" },
  () => {
    test.use({
      backend: withRelated(shelved(chapters(...FEW)), () => {
        throw new CommandFailure({
          code: "internal",
          message: "the books could not be read",
        });
      }),
    });

    test("still shows Also in your library", async ({ page }) => {
      await watchRelated(page);
      await openWithBooksHeld(page);

      releaseEvery(bookReads);

      await expect(related(page)).toBeVisible();
      await expect(
        page.getByText("Couldn’t load the books in this series."),
      ).toBeVisible();
      expect(await placesSeen(page)).toHaveLength(1);
    });
  },
);

test.describe("a series whose list comes empty", { tag: "@native" }, () => {
  test.use({
    backend: withRelated(shelved(chapters(...FEW)), () => ({
      books: [],
      next: null,
    })),
  });

  test("still shows Also in your library", async ({ page }) => {
    await openWithBooksHeld(page);

    releaseEvery(bookReads);

    await expect(related(page)).toBeVisible();
  });
});

test.describe("a series without books", { tag: "@native" }, () => {
  test.use({ backend: withRelated(shelved([])) });

  test("shows Also in your library without waiting for a list", async ({
    page,
    platform,
  }) => {
    test.skip(platform === "android", "an Android phone shows none there");
    await openWithBooksHeld(page);

    await expect(related(page)).toBeVisible();
  });
});

test.describe("a series come back to from a book", { tag: "@native" }, () => {
  test.use({ backend: withRelated(shelved(chapters(...FEW))) });

  test("shows Also in your library before its books are read again", async ({
    page,
  }) => {
    await servePages(page);
    await page.goto(`/series/${SERIES_ID}`);
    await expect(related(page)).toBeAttached();
    const book = page.getByRole("main").locator('a[href*="/read/"]').last();
    await book.click();
    await expect(page).toHaveURL(/\/read\//);
    bookReads.isHolding = true;

    await page.goBack();

    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
    await expect(related(page)).toBeAttached();
    expect(bookReads.isHolding).toBe(true);
  });
});
