import type { Locator, Page } from "@playwright/test";

import { expect, test, tokenColour } from "./fixtures.ts";
import { readerBook, servePages } from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const PAGES = 3;
const FIRST_PAGE = 0;
const LAST_PAGE = PAGES - 1;
const OLDER = 0;
const READING = 1;
const UNREAD = { state: "notStarted" } as const;
const READ = { state: "read" } as const;
const SERIES_PATH = `/series/${SERIES_ID}`;
const JUST_READ = "Just read";
const READ_JUST_NOW = "Read just now · 3 pages";
const BADGE_HEIGHT = "24px";
const TABLET = { width: 820, height: 1180 };

function seriesShelf(): FakeShelf {
  return new FakeShelf([READ, UNREAD, UNREAD], {}, PAGES);
}

let shelf = seriesShelf();
const pagesSeen = new Map<string, number>();
let closeAfter: Promise<void> | undefined;

function listedSeries(): Awaited<
  ReturnType<ReturnType<FakeShelf["backend"]>["librarySeries"]>
> {
  return {
    series: [
      {
        id: SERIES_ID,
        title: SERIES_TITLE,
        bookCount: 3,
        volumeCount: 0,
        chapterCount: 0,
        unreadCount: 2,
        cover: null,
        language: null,
        hasDownloads: false,
        isConnected: true,
        isAdult: false,
        continuesFrom: null,
      },
    ],
    next: null,
  };
}

test.describe("Just read on Android Series", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...shelf.backend(),
      librarySeries: listedSeries,
      seriesOverview: async (id) => {
        const catalog = shelf.backend();
        if (closeAfter === undefined) {
          for (const [book, reached] of pagesSeen) {
            if (reached === LAST_PAGE) {
              await catalog.markBooks([book], "read");
            }
          }
        }
        return catalog.seriesOverview(id);
      },
      seriesBooks: (id, listing, after) =>
        shelf.backend().seriesBooks(id, listing, after),
      openBook: (id) => {
        const index = id === shelf.idOf(OLDER) ? OLDER : READING;
        const reading = shelf.books[index]?.reading ?? UNREAD;
        return {
          ...readerBook(
            {
              reading,
              startPage: reading.state === "read" ? LAST_PAGE : FIRST_PAGE,
            },
            PAGES,
          ),
          id,
          title: shelf.titleOf(index),
          series: SERIES_ID,
          seriesTitle: SERIES_TITLE,
        };
      },
      pageShown: (id, page) => {
        pagesSeen.set(id, page);
        return null;
      },
      closeBook: async (id) => {
        await closeAfter;
        if (pagesSeen.get(id) === LAST_PAGE) {
          await shelf.backend().markBooks([id], "read");
        }
        return null;
      },
    },
  });

  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android’s Series return state");
    shelf = seriesShelf();
    pagesSeen.clear();
    closeAfter = undefined;
  });

  function bookLink(page: Page, index: number): Locator {
    return page
      .getByRole("list", { name: "Books", exact: true })
      .getByRole("link", { name: new RegExp(shelf.titleOf(index)) });
  }

  async function openBook(
    page: Page,
    index: number,
    pageNumber = 1,
  ): Promise<void> {
    await servePages(page);
    await page.goto(SERIES_PATH);
    await bookLink(page, index).click();
    await expect(
      page.getByRole("img", {
        name: `Page ${String(pageNumber)}`,
        exact: true,
      }),
    ).toBeVisible();
  }

  async function reachLastPage(page: Page): Promise<void> {
    await page.keyboard.press("End");
    await expect(
      page.getByRole("img", { name: `Page ${String(PAGES)}`, exact: true }),
    ).toBeVisible();
    await expect.poll(() => pagesSeen.get(shelf.idOf(READING))).toBe(LAST_PAGE);
  }

  for (const colorScheme of ["light", "dark"] as const) {
    test(`highlights only the book just finished in ${colorScheme} until leaving Series`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openBook(page, READING);
      await reachLastPage(page);
      await page.keyboard.press("ArrowRight");

      await page
        .getByRole("link", { name: "Back to the series", exact: true })
        .click();

      const book = bookLink(page, READING);
      await book.scrollIntoViewIfNeeded();
      await expect(book).toBeInViewport();
      const badge = book.getByText(JUST_READ, { exact: true });
      await expect(badge).toBeVisible();
      await expect(badge).toHaveCSS("height", BADGE_HEIGHT);
      await expect(badge).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-button-primary"),
      );
      await expect(
        book.getByText(READ_JUST_NOW, { exact: true }),
      ).toBeVisible();
      await expect(book).toHaveAccessibleName(
        `${shelf.titleOf(READING)} ${READ_JUST_NOW}`,
      );
      await expect(bookLink(page, OLDER)).toContainText("Read · 3 pages");
      await expect(page.getByText(JUST_READ, { exact: true })).toHaveCount(1);
      const row = page
        .getByRole("list", { name: "Books", exact: true })
        .getByRole("listitem")
        .filter({ hasText: shelf.titleOf(READING) });
      await expect(row.locator("[data-swiped]")).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-row-current"),
      );

      await page.getByRole("link", { name: "Back to the library" }).click();
      await expect(page).toHaveURL(/\/$/);
      await page
        .getByRole("link", { name: new RegExp(SERIES_TITLE) })
        .first()
        .click();

      await expect(bookLink(page, READING)).toContainText("Read · 3 pages");
      await expect(page.getByText(JUST_READ, { exact: true })).toHaveCount(0);
    });
  }

  test("keeps the finish state on a normal history return from the last page", async ({
    page,
  }) => {
    await openBook(page, READING);
    await reachLastPage(page);

    await page.goBack();

    await expect(bookLink(page, READING)).toContainText(READ_JUST_NOW);
  });

  test("updates the returned row when the reader finishes saving after navigation", async ({
    page,
  }) => {
    const closed = Promise.withResolvers<undefined>();
    closeAfter = closed.promise;
    await openBook(page, READING);
    await reachLastPage(page);

    await page.goBack();
    const book = bookLink(page, READING);
    await expect(book).toContainText("Unread · 3 pages");
    closed.resolve(undefined);

    await expect(book).toContainText(READ_JUST_NOW);
  });

  test("has no decoration after an unfinished read", async ({ page }) => {
    await openBook(page, READING);

    await page.goBack();

    await expect(bookLink(page, READING)).toContainText("Unread · 3 pages");
    await expect(page.getByText(JUST_READ, { exact: true })).toHaveCount(0);
  });

  test("has no decoration after revisiting the last page of an older read book", async ({
    page,
  }) => {
    await openBook(page, OLDER, PAGES);

    await page.goBack();

    await expect(bookLink(page, OLDER)).toContainText("Read · 3 pages");
    await expect(page.getByText(JUST_READ, { exact: true })).toHaveCount(0);
  });

  test("keeps the ordinary read row when finishing a book on a tablet", async ({
    page,
  }) => {
    await page.setViewportSize(TABLET);
    await openBook(page, READING);
    await reachLastPage(page);

    await page.goBack();

    await expect(bookLink(page, READING)).toContainText("Read · 3 pages");
    await expect(page.getByText(JUST_READ, { exact: true })).toHaveCount(0);
  });
});
