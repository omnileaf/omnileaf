import type { Locator, Page } from "@playwright/test";

import pseudo from "../../messages/en-XA.json" with { type: "json" };

import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
  tokenColour,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import { CommandFailure, emitFakeEvent } from "./fake-backend.ts";
import { pressControl, readerBook, servePages } from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const PAGES = 3;
const FIRST_PAGE = 0;
const LAST_PAGE = PAGES - 1;
const OLDER = 0;
const READING = 1;
const NEXT = 2;
const UNREAD = { state: "notStarted" } as const;
const READ = { state: "read" } as const;
const SERIES_PATH = `/series/${SERIES_ID}`;
const JUST_READ = "Just read";
const READ_JUST_NOW = "Read just now · 3 pages";
const BADGE_HEIGHT = "24px";
const TABLET = { width: 820, height: 1180 };

function seriesShelf(pages = PAGES): FakeShelf {
  return new FakeShelf([READ, UNREAD, UNREAD], {}, pages);
}

let shelf = seriesShelf();
const pagesSeen = new Map<string, number>();
const endTurns: string[] = [];
const readerFinishes: string[] = [];
const manualMarks: {
  command: "mark" | "undoable";
  books: readonly string[];
}[] = [];
let closeAfter: Promise<void> | undefined;
let saveFails = false;
let pagesPerBook = PAGES;
let catalogReads = 0;

function finishFromReader(id: string): void {
  if (shelf.finishReading(id)) {
    readerFinishes.push(id);
  }
}

function saveAtEnd(id: string, page: number): null {
  if (page === pagesPerBook - 1 && closeAfter === undefined && !saveFails) {
    finishFromReader(id);
  }
  return null;
}

function listedSeries(): Awaited<
  ReturnType<ReturnType<FakeShelf["backend"]>["librarySeries"]>
> {
  return {
    series: [
      {
        id: SERIES_ID,
        localNumber: 1,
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
      seriesOverview: (id) => shelf.backend().seriesOverview(id),
      markBooks: (ids, mark) => {
        manualMarks.push({ command: "mark", books: ids });
        return shelf.backend().markBooks(ids, mark);
      },
      markBooksUndoable: (ids, mark) => {
        manualMarks.push({ command: "undoable", books: ids });
        return shelf.backend().markBooksUndoable(ids, mark);
      },
      undoLibraryChange: (id) => shelf.backend().undoLibraryChange(id),
      seriesBooks: (id, listing, after) => {
        catalogReads += 1;
        return shelf.backend().seriesBooks(id, listing, after);
      },
      openBook: (id) => {
        const index = id === shelf.idOf(OLDER) ? OLDER : READING;
        const reading = shelf.books[index]?.reading ?? UNREAD;
        return {
          ...readerBook(
            {
              reading,
              startPage:
                reading.state === "read"
                  ? pagesPerBook - 1
                  : reading.state === "started" && reading.page !== null
                    ? reading.page - 1
                    : FIRST_PAGE,
            },
            pagesPerBook,
          ),
          id,
          title: shelf.titleOf(index),
          series: SERIES_ID,
          seriesTitle: SERIES_TITLE,
        };
      },
      readingRestored: (id, page) => {
        pagesSeen.set(id, page);
        return pagesPerBook === 1 ? saveAtEnd(id, page) : null;
      },
      pageShown: (id, page) => {
        pagesSeen.set(id, page);
        return saveAtEnd(id, page);
      },
      turnedPastEnd: (id) => {
        endTurns.push(id);
        return saveAtEnd(id, pagesSeen.get(id) ?? FIRST_PAGE);
      },
      closeBook: async (id) => {
        if (saveFails) {
          throw new CommandFailure({
            code: "internal",
            message: "progress could not be kept",
          });
        }
        if (closeAfter !== undefined) {
          await closeAfter;
          if (pagesSeen.get(id) === pagesPerBook - 1) {
            finishFromReader(id);
          }
        }
        return null;
      },
    },
  });

  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android’s Series return state");
    shelf = seriesShelf();
    pagesSeen.clear();
    endTurns.length = 0;
    readerFinishes.length = 0;
    manualMarks.length = 0;
    closeAfter = undefined;
    saveFails = false;
    pagesPerBook = PAGES;
    catalogReads = 0;
  });

  function bookLink(page: Page, index: number): Locator {
    return page
      .getByRole("list", {
        name: new RegExp(`^(Books|${pseudo.series_books_list})$`),
      })
      .getByRole("link", { name: new RegExp(shelf.titleOf(index)) });
  }

  function pageImage(page: Page, number: number): Locator {
    const digit = String(number);
    const names = [
      `Page ${digit}`,
      pseudo.reader_page[0]?.match["*"].replace("{formattedPage}", digit) ?? "",
    ];
    return page.getByRole("img", {
      name: new RegExp(`^(?:${names.join("|")})$`),
    });
  }

  async function openBook(
    page: Page,
    index: number,
    pageNumber = 1,
  ): Promise<void> {
    await servePages(page);
    await page.goto(SERIES_PATH);
    await bookLink(page, index).click();
    await expect(pageImage(page, pageNumber)).toBeVisible();
  }

  async function reachLastPage(page: Page): Promise<void> {
    await page.keyboard.press("End");
    await expect(pageImage(page, PAGES)).toBeVisible();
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
      expect(readerFinishes).toEqual([shelf.idOf(READING)]);
      expect(manualMarks).toEqual([]);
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

  test("fits the finish status and row controls at 200% text on a narrow phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.language", "en-XA");
    });
    await setTextScale(page, LARGEST_TEXT_SCALE);
    shelf.retitle(
      READING,
      "The Lantern Keepers Beyond the Northern Sea, Volume Two",
    );
    shelf.bookmark(READING);
    await openBook(page, READING);
    await reachLastPage(page);

    await page.goBack();

    const book = bookLink(page, READING);
    await book.scrollIntoViewIfNeeded();
    const summary = book.locator('[data-slot="item-description"]');
    await expect(summary).toContainText("Ŕéáð ĵûšţ ñöŵ");
    expect(
      await summary.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);

    const badge = book.getByText(pseudo.series_book_just_read, { exact: true });
    const title = book.getByText(shelf.titleOf(READING), { exact: true });
    const bookmark = book.getByRole("img", {
      name: pseudo.series_book_bookmarked,
    });
    const row = book.locator("..").locator("..");
    const more = row.getByRole("button");
    const [body, badgeBox, titleBox, bookmarkBox, moreBox] = await Promise.all([
      boxOf(book),
      boxOf(badge),
      boxOf(title),
      boxOf(bookmark),
      boxOf(more),
    ]);

    expect(titleBox.width).toBeGreaterThan(body.width / 2);
    expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(
      body.x + body.width,
    );
    expect(bookmarkBox.x + bookmarkBox.width).toBeLessThanOrEqual(
      body.x + body.width,
    );
    expect(moreBox.x).toBeGreaterThanOrEqual(body.x + body.width);
    await expect(more).toBeEnabled();
  });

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
    expect(readerFinishes).toEqual([shelf.idOf(READING)]);
    expect(manualMarks).toEqual([]);
  });

  test("has no decoration after an unfinished read", async ({ page }) => {
    await openBook(page, READING);

    await page.goBack();

    await expect(bookLink(page, READING)).toContainText("Unread · 3 pages");
    await expect(page.getByText(JUST_READ, { exact: true })).toHaveCount(0);
  });

  async function refreshReading(page: Page, index: number): Promise<void> {
    const book = shelf.idOf(index);
    shelf.finishReading(book);
    const readBefore = catalogReads;
    await emitFakeEvent(page, "reading-saved", { book, series: SERIES_ID });
    await expect.poll(() => catalogReads).toBeGreaterThan(readBefore);
  }

  test("has no decoration after revisiting or refreshing an older read book", async ({
    page,
  }) => {
    await openBook(page, OLDER, PAGES);

    await page.goBack();
    await expect(bookLink(page, OLDER)).toContainText("Read · 3 pages");
    await refreshReading(page, OLDER);

    await expect(bookLink(page, OLDER)).toContainText("Read · 3 pages");
    await expect(page.getByText(JUST_READ, { exact: true })).toHaveCount(0);
    expect(readerFinishes).toEqual([]);
    expect(manualMarks).toEqual([]);
  });

  async function markFromSeries(
    page: Page,
    action: "Mark read" | "Mark unread",
  ): Promise<void> {
    await page
      .getByRole("button", { name: `More for ${shelf.titleOf(READING)}` })
      .click();
    await panelAtRest(page);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: action, exact: true })
      .click();
  }

  test("a read state refreshed from elsewhere stays ordinary after reopening the last page without turning", async ({
    page,
  }) => {
    shelf.readTo(READING, PAGES);
    await openBook(page, READING, PAGES);

    await page.goBack();
    await expect(bookLink(page, READING)).toContainText("Page 3 of 3");
    await refreshReading(page, READING);

    await expect(bookLink(page, READING)).toContainText("Read · 3 pages");
    await expect(page.getByText(JUST_READ, { exact: true })).toHaveCount(0);
    expect(readerFinishes).toEqual([]);
    expect(manualMarks).toEqual([]);
  });

  test("a read state refreshed from elsewhere stays ordinary when saving the finished book fails", async ({
    page,
  }) => {
    saveFails = true;
    await openBook(page, READING);
    await reachLastPage(page);

    await page.goBack();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Don’t send" })
      .click();
    await expect(bookLink(page, READING)).toContainText("Unread · 3 pages");
    await refreshReading(page, READING);

    await expect(bookLink(page, READING)).toContainText("Read · 3 pages");
    await expect(page.getByText(JUST_READ, { exact: true })).toHaveCount(0);
    expect(readerFinishes).toEqual([]);
    expect(manualMarks).toEqual([]);
  });

  test("shows the finish when turning past the end of an unfinished book reopened on its last page", async ({
    page,
  }) => {
    shelf.readTo(READING, PAGES);
    await openBook(page, READING, PAGES);
    await page.keyboard.press("ArrowRight");

    await page
      .getByRole("link", { name: "Back to the series", exact: true })
      .click();

    await expect(bookLink(page, READING)).toContainText(READ_JUST_NOW);
  });

  test("keeps a past-end finish after paging back onto the last page", async ({
    page,
  }) => {
    shelf.readTo(READING, PAGES);
    await openBook(page, READING, PAGES);
    const back = page.getByRole("link", {
      name: "Back to the series",
      exact: true,
    });
    await page.keyboard.press("ArrowRight");
    await expect(back).toBeVisible();
    await expect.poll(() => endTurns).toEqual([shelf.idOf(READING)]);

    await page.keyboard.press("ArrowLeft");
    await expect(back).toBeHidden();
    await expect(pageImage(page, PAGES)).toBeVisible();
    await page.goBack();

    await expect(bookLink(page, READING)).toContainText(READ_JUST_NOW);
    expect(readerFinishes).toEqual([shelf.idOf(READING)]);
    expect(manualMarks).toEqual([]);
  });

  test("keeps a manual mark in Reader ordinary even when turning past the end", async ({
    page,
  }) => {
    shelf.readTo(READING, PAGES);
    await openBook(page, READING, PAGES);
    await pressControl(page.getByRole("button", { name: /^More for / }));
    await panelAtRest(page);
    await page
      .getByRole("dialog")
      .getByRole("menuitem", { name: "Mark read", exact: true })
      .click();
    await expect(
      page
        .getByRole("region", { name: /^Notifications/ })
        .getByText("Marked as read", { exact: true }),
    ).toBeVisible();

    await page.keyboard.press("ArrowRight");
    await page
      .getByRole("link", { name: "Back to the series", exact: true })
      .click();

    await expect(bookLink(page, READING)).toContainText("Read · 3 pages");
    await expect(page.getByText(JUST_READ, { exact: true })).toHaveCount(0);
    expect(readerFinishes).toEqual([]);
    expect(manualMarks).toEqual([
      { command: "undoable", books: [shelf.idOf(READING)] },
    ]);
  });

  test("keeps the finished book's marker when marking a mixed selection read and undoing it", async ({
    page,
  }) => {
    await openBook(page, READING);
    await reachLastPage(page);
    await page.goBack();
    await expect(bookLink(page, READING)).toContainText(READ_JUST_NOW);

    await page
      .getByRole("button", { name: `More for ${shelf.titleOf(READING)}` })
      .click();
    await panelAtRest(page);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Select", exact: true })
      .click();
    await page
      .getByRole("checkbox", { name: `Select ${shelf.titleOf(NEXT)}` })
      .check();
    await page
      .getByRole("group", { name: "Selected books" })
      .getByRole("button", { name: "Mark read", exact: true })
      .click();

    await expect(bookLink(page, NEXT)).toContainText("Read · 3 pages");
    await expect(bookLink(page, READING)).toContainText(READ_JUST_NOW);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(bookLink(page, NEXT)).toContainText("Unread · 3 pages");
    await expect(bookLink(page, READING)).toContainText(READ_JUST_NOW);
  });

  test("shows the finish when reading a one-page book for the first time", async ({
    page,
  }) => {
    pagesPerBook = 1;
    shelf = seriesShelf(pagesPerBook);
    await openBook(page, READING);

    await page.goBack();

    await expect(bookLink(page, READING)).toContainText(
      "Read just now · 1 page",
    );
  });

  test("clears the finish marker when the reader’s mark is replaced from Series", async ({
    page,
  }) => {
    await openBook(page, READING);
    await reachLastPage(page);
    await page.goBack();
    await expect(bookLink(page, READING)).toContainText(READ_JUST_NOW);

    await markFromSeries(page, "Mark unread");
    await expect(bookLink(page, READING)).toContainText("Unread · 3 pages");
    await markFromSeries(page, "Mark read");

    await expect(bookLink(page, READING)).toContainText("Read · 3 pages");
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
