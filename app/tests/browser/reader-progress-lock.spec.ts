import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
  settle,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
  NEXT_BOOK,
  NOT_STARTED,
  pressControl,
  READER_MORE,
  markStripSeen,
  readerBook,
  servePages,
  tallStripBook,
} from "./reader-book.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";
import {
  leaveBookmarkNotes,
  openBookmarkNotes,
  showReadingSettingsTab,
} from "./reading-settings-tabs.ts";

const LAST_PAGE = 8;
const START_PAGE = 2;
const STRIP_SHARE = 0.35;
const READER = `/read/${BOOK_ID}`;
let reports: string[] = [];
let savedPage: number | undefined;
let isStrip = false;
let bookmarks: number[] = [];
const notes = new Map<number, string>();
let pageCount = LAST_PAGE;
let hasNext = true;
let finished = false;
let shelf = new FakeShelf([NOT_STARTED.reading]);

test.use({
  reducedMotion: "reduce",
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: async () => ({
      ...(await shelf.backend().seriesOverview(SERIES_ID)),
      id: BOOK_SERIES_ID,
      title: BOOK_SERIES_TITLE,
    }),
    seriesBooks: async (_id, listing, after) => {
      const listed = await shelf
        .backend()
        .seriesBooks(SERIES_ID, listing, after);
      return {
        ...listed,
        books: listed.books.map((book) => ({
          ...book,
          id: BOOK_ID,
          title: BOOK_TITLE,
        })),
      };
    },
    openBook: (id) => {
      const book = isStrip
        ? tallStripBook(null, pageCount)
        : readerBook(NOT_STARTED, pageCount);
      if (id !== BOOK_ID) {
        return { ...book, id, title: NEXT_BOOK.title, bookmarkedPages: [] };
      }
      if (savedPage === undefined) {
        return {
          ...book,
          next: hasNext ? book.next : null,
          bookmarkedPages: bookmarks,
        };
      }
      return {
        ...book,
        bookmarkedPages: bookmarks,
        startPage: savedPage,
        reading: { state: "started", page: savedPage + 1 },
      };
    },
    readingRestored: (id, page) => {
      if (id === BOOK_ID) {
        reports.push(`restored ${String(page + 1)}`);
      }
      return null;
    },
    pageShown: (id, page) => {
      if (id === BOOK_ID) {
        reports.push(`shown ${String(page + 1)}`);
        savedPage = page;
        shelf.readTo(0, page + 1);
      }
      return null;
    },
    addBookmarksUndoable: (added) => {
      bookmarks = added.flatMap(({ pages }) => pages);
      return { added, undo: 1 };
    },
    bookmarkPages: (_id, pages) => {
      bookmarks = [...pages];
      return null;
    },
    bookmarkNote: (_id, page) => notes.get(page) ?? null,
    setBookmarkNote: (_id, page, text) => {
      bookmarks = [...new Set([...bookmarks, page])];
      notes.set(page, text);
      return null;
    },
    removeBookmarksUndoable: (book, pages) => {
      bookmarks = bookmarks.filter((page) => !pages.includes(page));
      for (const page of pages) {
        notes.delete(page);
      }
      return { cleared: [{ book, pages }], undo: 1 };
    },
    turnedPastEnd: () => {
      reports.push("past end");
      finished = savedPage === pageCount - 1;
      if (finished) {
        shelf.finishReading(shelf.idOf(0));
      }
      return null;
    },
    closeBook: (id) => {
      if (id === BOOK_ID) {
        reports.push("closed");
      }
      return null;
    },
  },
});

test.beforeEach(async ({ page }) => {
  reports = [];
  savedPage = undefined;
  isStrip = false;
  bookmarks = [];
  notes.clear();
  pageCount = LAST_PAGE;
  hasNext = true;
  finished = false;
  shelf = new FakeShelf([NOT_STARTED.reading]);
  await markStripSeen(page, {
    "omnileaf.readerSettings.all": JSON.stringify({ layout: "one" }),
  });
  await servePages(page);
});

function image(page: Page, number: number): Locator {
  return page.getByRole("img", { name: `Page ${String(number)}`, exact: true });
}

async function showControls(page: Page): Promise<void> {
  const controls = page.getByRole("button", { name: "Show the controls" });
  if (await controls.isVisible()) {
    await page.keyboard.press("m");
    await expect(controls).toHaveCount(0);
  }
}

async function openSettings(page: Page): Promise<Locator> {
  await showControls(page);
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  await showReadingSettingsTab(page, "Session");
  return page.getByRole("switch", { name: "Lock progress" });
}

async function closeSettings(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: /^(Close reading settings|Done)$/ })
    .click();
}

async function lockProgress(page: Page): Promise<void> {
  const lock = await openSettings(page);
  await expect(lock).not.toBeChecked();
  await lock.press("Space");
  await expect(lock).toBeChecked();
  await closeSettings(page);
}

test(
  "jumps to the end while locked and unlocks from Up next",
  { tag: "@native" },
  async ({ page }) => {
    await page.goto(READER);
    await expect(image(page, 1)).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(image(page, START_PAGE)).toBeVisible();
    await lockProgress(page);
    await showControls(page);
    await pressControl(page.getByRole("button", { name: READER_MORE }));
    await panelAtRest(page);
    await page
      .getByRole("menuitem", { name: "Jump to page" })
      .or(page.getByRole("button", { name: "Jump to page" }))
      .click();
    const jump = page.getByRole("dialog", { name: "Jump to page" });
    await settle(jump);
    await jump
      .getByRole("textbox", { name: "Page number" })
      .fill(String(LAST_PAGE));
    await jump.getByRole("button", { name: "Jump", exact: true }).click();
    await expect(image(page, LAST_PAGE)).toBeVisible();
    await showControls(page);
    await pressControl(
      page.getByRole("button", { name: "Bookmark this page" }),
    );
    await expect.poll(() => bookmarks).toEqual([LAST_PAGE - 1]);
    await page.getByRole("heading", { level: 1 }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("heading", { name: `End of ${BOOK_TITLE}`, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: `${BOOK_TITLE} finished` }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Unlock and return" }).click();
    await expect(image(page, START_PAGE)).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => reports)
      .toEqual(["restored 1", "shown 2", "shown 3"]);
  },
);

test(
  "shows Bookmark notes without the lock and keeps progress locked meanwhile",
  { tag: "@native" },
  async ({ page }) => {
    await page.goto(READER);
    await expect(image(page, 1)).toBeVisible();
    const lock = await openSettings(page);
    await lock.press("Space");
    await expect(lock).toBeChecked();

    await openBookmarkNotes(page);
    await expect(
      page.getByRole("textbox", { name: "Note for page 1" }),
    ).toBeVisible();
    await expect(lock).toHaveCount(0);
    await leaveBookmarkNotes(page, "Session");

    await expect(lock).toBeChecked();
  },
);

test(
  "saves and removes a note while locked without moving saved progress",
  { tag: "@native" },
  async ({ page }) => {
    await page.goto(READER);
    await expect(image(page, 1)).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(image(page, START_PAGE)).toBeVisible();
    await lockProgress(page);
    await page.getByRole("heading", { level: 1 }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(image(page, START_PAGE + 1)).toBeVisible();
    const openNotes = async (): Promise<Locator> => {
      await openSettings(page);
      await openBookmarkNotes(page);
      return page.getByRole("textbox", { name: "Note for page 3" });
    };

    const note = await openNotes();
    await note.fill("Browsing note");
    await page
      .getByRole("button", { name: "Add bookmark", exact: true })
      .click();
    await expect.poll(() => notes.get(START_PAGE)).toBe("Browsing note");
    const remove = page.getByRole("button", {
      name: "Remove bookmark on page 3",
    });
    await expect(remove).toBeEnabled();
    await remove.click();
    await expect.poll(() => bookmarks).toEqual([]);
    expect(notes.size).toBe(0);
    const { width, height } = viewportOf(page);
    if (Math.min(width, height) < MEDIUM_MIN_WIDTH) {
      await expect(note).toHaveCount(0);
    } else {
      await closeSettings(page);
    }

    expect(reports).toEqual(["restored 1", "shown 2"]);
    await expect(await openSettings(page)).toBeChecked();
    await page.getByRole("switch", { name: "Lock progress" }).press("Space");
    await closeSettings(page);
    await expect(image(page, START_PAGE)).toBeVisible();
    expect(reports).toEqual(["restored 1", "shown 2"]);
  },
);

test(
  "leaves the locked page saved when switching books and reopening",
  { tag: "@native" },
  async ({ page }) => {
    await page.goto(READER);
    await expect(image(page, 1)).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(image(page, START_PAGE)).toBeVisible();
    await lockProgress(page);
    await showControls(page);
    await page.getByRole("slider", { name: "Page", exact: true }).press("End");
    await expect(image(page, LAST_PAGE)).toBeVisible();
    await page.getByRole("heading", { level: 1 }).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(new RegExp(`/read/${NEXT_BOOK.id}$`));
    await expect(
      page.getByRole("heading", { level: 1, name: NEXT_BOOK.title }),
    ).toBeVisible();
    await expect(image(page, 1)).toBeVisible();
    await expect(await openSettings(page)).not.toBeChecked();
    await expect
      .poll(() => reports)
      .toEqual(["restored 1", "shown 2", "closed"]);

    await page.goto(READER);
    await expect(image(page, START_PAGE)).toBeVisible();
    await expect(await openSettings(page)).not.toBeChecked();
    await expect.poll(() => reports.at(-1)).toBe("restored 2");
  },
);

test(
  "restores the strip offset after browsing and a visibility interruption",
  { tag: "@native" },
  async ({ page }) => {
    isStrip = true;
    await page.goto(READER);
    const strip = page.locator("[data-strip]");
    await expect(strip).toBeVisible();
    const second = await image(page, START_PAGE).boundingBox();
    if (second === null) {
      throw new Error("strip page has no height");
    }
    const anchor = await strip.evaluate(
      (element, top) => {
        element.scrollTop = top;
        return element.scrollTop;
      },
      second.height * (1 + STRIP_SHARE),
    );
    await expect.poll(() => reports).toEqual(["restored 1", "shown 2"]);
    await lockProgress(page);
    await strip.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(image(page, LAST_PAGE)).toBeInViewport();
    await page.evaluate(() => {
      for (const value of ["hidden", "visible"]) {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          value,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }
    });

    const lock = await openSettings(page);
    await expect(lock).toBeChecked();
    await lock.press("Space");
    await closeSettings(page);
    await expect
      .poll(() => strip.evaluate((element) => element.scrollTop))
      .toBe(anchor);
    expect(reports).toEqual(["restored 1", "shown 2"]);
  },
);

test(
  "unlocks a strip that was turned into single pages meanwhile",
  { tag: "@native" },
  async ({ page }) => {
    isStrip = true;
    savedPage = 3;
    await page.goto(READER);
    await expect(page.locator("[data-strip]")).toBeVisible();
    const lock = await openSettings(page);
    await lock.press("Space");
    await expect(lock).toBeChecked();
    await showReadingSettingsTab(page, "Page");
    const mode = page.locator("[data-reading-mode]");
    if ((await mode.evaluate(({ tagName }) => tagName)) === "SELECT") {
      await mode.selectOption({ label: "Left to right" });
    } else {
      await mode.click();
      await page
        .getByRole("option", { name: "Left to right" })
        .or(page.getByRole("radio", { name: "Left to right" }))
        .click();
    }
    await expect(page.locator("[data-strip]")).toHaveCount(0);
    await closeSettings(page);
    await page.keyboard.press("End");
    await expect(image(page, LAST_PAGE)).toBeInViewport();

    const relock = await openSettings(page);
    await relock.press("Space");

    await expect(relock).not.toBeChecked();
    await closeSettings(page);
    await expect(image(page, 4)).toBeInViewport();
    expect(reports).toEqual(["restored 4"]);
  },
);

test(
  "reports the final page on an explicit turn after unlocking a spread",
  { tag: "@native" },
  async ({ page, platform }) => {
    pageCount = 3;
    shelf = new FakeShelf([NOT_STARTED.reading], {}, pageCount);
    await page.goto(READER);
    await expect(image(page, 1)).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(image(page, START_PAGE)).toBeVisible();
    await lockProgress(page);
    await showControls(page);
    await pressControl(
      page
        .getByRole("group", { name: "Quick settings" })
        .getByRole("button", { name: "Two pages" }),
    );
    await expect(image(page, pageCount)).toBeVisible();
    const lock = await openSettings(page);
    await lock.press("Space");
    await closeSettings(page);
    await expect(image(page, pageCount)).toBeVisible();
    expect(reports).toEqual(["restored 1", "shown 2"]);

    const relock = await openSettings(page);
    await relock.press("Space");
    await expect(relock).toBeChecked();
    await relock.press("Space");
    await closeSettings(page);
    await framesPassed(page);
    expect(reports).toEqual(["restored 1", "shown 2"]);

    await page.keyboard.press("ArrowRight");

    await expect(
      page.getByRole("heading", { name: `${BOOK_TITLE} finished` }),
    ).toBeVisible();
    await expect
      .poll(() => reports)
      .toEqual(["restored 1", "shown 2", "shown 3", "past end"]);
    expect(finished).toBe(true);

    if (platform === "android") {
      await page
        .getByRole("link", { name: "Back to the series", exact: true })
        .click();
      await expect(
        page.getByText("Read just now · 3 pages", { exact: true }),
      ).toBeVisible();
    }
  },
);

test(
  "opens a book again on the page kept after unlocking beside its last page",
  { tag: "@native" },
  async ({ page }) => {
    pageCount = 5;
    await page.addInitScript((key) => {
      localStorage.setItem(key, "series");
    }, `omnileaf.readerSettings.scope.${BOOK_SERIES_ID}`);
    savedPage = 3;
    await page.goto(READER);
    await expect(image(page, 4)).toBeVisible();
    await lockProgress(page);
    await showControls(page);
    await pressControl(
      page
        .getByRole("group", { name: "Quick settings" })
        .getByRole("button", { name: "Two pages" }),
    );
    await expect(image(page, pageCount)).toBeVisible();
    const lock = await openSettings(page);
    await lock.press("Space");
    await expect(lock).not.toBeChecked();
    await closeSettings(page);
    await framesPassed(page);
    expect(reports).toEqual(["restored 4"]);

    reports = [];
    await page.goto(READER);

    await expect(image(page, pageCount)).toBeVisible();
    await framesPassed(page);
    expect(reports.filter((report) => report !== "closed")).toEqual([
      "restored 4",
    ]);
  },
);

test(
  "offers navigation at the end of a locked one-book series without claiming it was read",
  { tag: "@native" },
  async ({ page }) => {
    hasNext = false;
    pageCount = 3;
    await page.goto(READER);
    await expect(image(page, 1)).toBeVisible();
    await lockProgress(page);
    await page.keyboard.press("End");
    await expect(image(page, pageCount)).toBeVisible();
    await page.keyboard.press("ArrowRight");

    await expect(
      page.getByRole("heading", { name: `End of ${BOOK_TITLE}` }),
    ).toBeVisible();
    await expect(
      page.getByText("You’ve read every book in this series"),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Back to the series", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Back to the library", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Unlock and return" }),
    ).toBeVisible();
  },
);

async function openStripOnPageTwo(
  page: Page,
): Promise<{ readonly strip: Locator; readonly anchor: number }> {
  isStrip = true;
  pageCount = 3;
  await page.setViewportSize({ width: 580, height: 480 });
  await page.goto(READER);
  const strip = page.locator("[data-strip]");
  await expect(strip).toBeVisible();
  const anchor = await image(page, START_PAGE).evaluate((image) => {
    const strip = image.closest("[data-strip]");
    const box = image.parentElement;
    if (strip === null || box === null) {
      throw new Error("strip page has no scroll surface");
    }
    const distanceFromNextPage = strip.clientHeight * 0.6;
    strip.scrollTop = box.offsetTop + box.offsetHeight - distanceFromNextPage;
    return strip.scrollTop;
  });
  await expect.poll(() => reports).toEqual(["restored 1", "shown 2"]);
  return { strip, anchor };
}

async function unlockStripFromPageTwo(
  page: Page,
): Promise<{ readonly strip: Locator; readonly anchor: number }> {
  const opened = await openStripOnPageTwo(page);
  await lockProgress(page);
  const lock = await openSettings(page);
  await lock.press("Space");
  await closeSettings(page);
  return opened;
}

test("retains the restored position and progress when strip height clamps the scroll", async ({
  page,
}) => {
  const { strip, anchor } = await unlockStripFromPageTwo(page);
  const grown = await strip.evaluate(
    (element) => element.scrollHeight - element.scrollTop + 300,
  );

  await page.setViewportSize({ width: 580, height: grown });
  await expect
    .poll(() => strip.evaluate((element) => element.scrollTop))
    .toBeLessThan(anchor);
  await framesPassed(page);
  expect(reports).toEqual(["restored 1", "shown 2"]);
  await page.setViewportSize({ width: 580, height: 480 });
  await expect
    .poll(() => strip.evaluate((element) => element.scrollTop))
    .toBe(anchor);
  await framesPassed(page);
  expect(reports).toEqual(["restored 1", "shown 2"]);

  await page.keyboard.press("ArrowDown");
  await expect
    .poll(() => reports)
    .toEqual(["restored 1", "shown 2", "shown 3"]);
});

test("keeps the reported page through a cropped strip remount until deliberate scrolling", async ({
  page,
}) => {
  await unlockStripFromPageTwo(page);
  await openSettings(page);
  await page.getByRole("switch", { name: "Crop white borders" }).click();
  await expect(image(page, START_PAGE)).toHaveAttribute(
    "src",
    /\/1\/sides-cropped$/,
  );
  await expect
    .poll(() =>
      image(page, START_PAGE).evaluate((image) => {
        const box = image.getBoundingClientRect();
        const strip = image.closest("[data-strip]");
        return strip === null
          ? 0
          : strip.clientHeight / 2 -
              (box.bottom - strip.getBoundingClientRect().top);
      }),
    )
    .toBeGreaterThan(0);
  await closeSettings(page);
  await framesPassed(page);
  expect(reports).toEqual(["restored 1", "shown 2"]);

  await page.keyboard.press("ArrowDown");
  await expect
    .poll(() => reports)
    .toEqual(["restored 1", "shown 2", "shown 3"]);
});

test("reads nothing when a locked strip changes size, and unlocks to the place it was locked at", async ({
  page,
}) => {
  const { strip, anchor } = await openStripOnPageTwo(page);
  await expect(
    page.getByRole("button", { name: "Show the controls" }),
  ).toBeVisible();
  const lock = await openSettings(page);
  await lock.press("Space");
  await expect(lock).toBeChecked();
  await strip.evaluate((element) => {
    element.scrollTop = 0;
  });
  await framesPassed(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await framesPassed(page);
  await page.setViewportSize({ width: 580, height: 480 });
  await framesPassed(page);
  expect(reports).toEqual(["restored 1", "shown 2"]);

  await lock.press("Space");
  await expect(lock).not.toBeChecked();
  await closeSettings(page);
  await expect
    .poll(() => strip.evaluate((element) => element.scrollTop))
    .toBe(anchor);
  await page.setViewportSize({ width: 390, height: 844 });
  await framesPassed(page);
  expect(reports).toEqual(["restored 1", "shown 2"]);
});
