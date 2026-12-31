import type { Locator, Page } from "@playwright/test";

import {
  CommandFailure,
  type FakeBackend,
  fakeProtocolRoute,
} from "./fake-backend.ts";
import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  LARGE_MIN_WIDTH,
  LARGEST_TEXT_SCALE,
  setTextScale,
  screenSizeOf,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  bookId,
  bookTitle,
  entry,
  MINUTE,
  seriesId,
  seriesTitle,
  THURSDAY_EVENING,
  type WireEntry,
} from "./history-entries.ts";
import { groupToggle } from "./history-group.ts";

const ENTRIES_PER_PAGE = 50;
const REMOVED_MARK = 1_790_000_000_000;
const CLEARED_MARK = 1_780_000_000_000;
const UNBROKEN_TITLE =
  "Sample_Series_Scanned_From_The_Collectors_Edition_Box_Set_Volumes_01_To_24";

const BOOKS: readonly WireEntry[] = [
  entry(4, "2026-10-08T21:40:00.000Z", {
    state: "page",
    page: 14,
    pageCount: 192,
  }),
  entry(7, "2026-10-08T08:12:00.000Z", { state: "end" }),
  entry(1, "2026-10-07T22:05:00.000Z", {
    state: "page",
    page: 3,
    pageCount: 24,
  }),
  entry(3, "2026-10-05T19:30:00.000Z", {
    state: "page",
    page: 18,
    pageCount: 40,
  }),
  entry(6, "2026-09-29T20:10:00.000Z", {
    state: "page",
    page: 40,
    pageCount: 180,
  }),
];

let removed = new Set<string>();
let isCleared = false;
let asked: string[] = [];

function nameByNumber(
  { numbers }: WireEntry,
  of: Parameters<FakeBackend["readingHistory"]>[1],
): string {
  return of.kind === "books" && numbers !== null
    ? (of.names?.volume ?? "")
        .toLowerCase()
        .replace("{first}", String(numbers.first))
    : "";
}

function booksBackend(books: readonly WireEntry[]): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    readingHistory: (after, of) => {
      const matching = of.kind === "books" ? of.matching.toLowerCase() : "";
      const shown = books.filter(
        (one) =>
          !isCleared &&
          !removed.has(one.book) &&
          (one.seriesTitle.toLowerCase().includes(matching) ||
            one.bookTitle.toLowerCase().includes(matching) ||
            nameByNumber(one, of).includes(matching)),
      );
      const start = after === null ? 0 : Number(after);
      const end = start + ENTRIES_PER_PAGE;
      return {
        entries: shown.slice(start, end),
        next: end < shown.length ? String(end) : null,
      };
    },
    removeFromHistory: (book) => {
      removed.add(book);
      asked.push(`remove ${book}`);
      return REMOVED_MARK;
    },
    restoreToHistory: (book, mark) => {
      removed.delete(book);
      asked.push(`restore ${book} ${String(mark)}`);
      return null;
    },
    clearHistory: () => {
      isCleared = true;
      asked.push("clear");
      return CLEARED_MARK;
    },
    restoreHistory: (mark) => {
      isCleared = false;
      asked.push(`restore all ${String(mark)}`);
      return null;
    },
  };
}

test.beforeEach(() => {
  removed = new Set();
  isCleared = false;
  asked = [];
});

function isDesktop(page: Page): boolean {
  return viewportOf(page).width >= LARGE_MIN_WIDTH;
}

function groups(page: Page): Locator {
  return page.getByRole("main").getByRole("heading", { level: 2 });
}

function rows(page: Page): Locator {
  return page.getByRole("main").getByRole("listitem");
}

function rowOf(page: Page, number: number): Locator {
  return rows(page).filter({ hasText: seriesTitle(number) });
}

async function openHistory(page: Page): Promise<void> {
  await page.clock.setFixedTime(THURSDAY_EVENING);
  await page.goto("/history");
  await expect(
    page.getByRole("heading", { level: 1, name: "History" }),
  ).toBeVisible();
}

interface DrawnWords {
  readonly top: number;
  readonly end: number;
  readonly lines: number;
  readonly isClipped: boolean;
  readonly clippedAt: number;
  readonly columnEnd: number;
}

/** Measures words by their glyphs, since a clamp cuts them off without changing the text the page holds. */
function drawnWords(row: Locator, words: string): Promise<DrawnWords> {
  return row.evaluate((item, wanted) => {
    const texts = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text = texts.currentNode as Text;
      const at = text.data.indexOf(wanted);
      if (at === -1 || text.parentElement === null) {
        continue;
      }
      const range = document.createRange();
      range.setStart(text, at);
      range.setEnd(text, at + wanted.length);
      const drawn = range.getBoundingClientRect();
      const box = text.parentElement.getBoundingClientRect();
      const style = getComputedStyle(text.parentElement);
      const column = text.parentElement.closest("a")?.getBoundingClientRect();
      const isClamped = style.overflowY !== "visible";
      return {
        top: Math.round(drawn.top),
        end: drawn.right,
        lines: Math.round(box.height / Number.parseFloat(style.lineHeight)),
        isClipped: isClamped && drawn.bottom > box.bottom + 1,
        clippedAt: Math.floor(box.bottom),
        columnEnd: column?.right ?? 0,
      };
    }
    throw new Error(`no ${wanted} in the row`);
  }, words);
}

async function openMenuOf(page: Page, number: number): Promise<Locator> {
  await rowOf(page, number)
    .getByRole("button", {
      name: `More for ${seriesTitle(number)}, ${bookTitle(number)}`,
    })
    .click();
  return isDesktop(page) ? page.getByRole("menu") : page.getByRole("dialog");
}

function menuAction(menu: Locator, page: Page, name: string): Locator {
  return isDesktop(page)
    ? menu.getByRole("menuitem", { name })
    : menu.getByRole("button", { name });
}

async function search(page: Page, text: string): Promise<void> {
  const field = page.getByRole("searchbox", { name: "Search History" });
  if (!(await field.isVisible())) {
    await page.getByRole("button", { name: "Search History" }).click();
  }
  await field.fill(text);
}

test.describe("with books read", () => {
  test.use({ backend: booksBackend(BOOKS) });

  test("lists each book read once, newest first, under Today, Yesterday, This week and Earlier", async ({
    page,
  }) => {
    await openHistory(page);

    await expect(groups(page)).toHaveText([
      "Today",
      "Yesterday",
      "This week",
      "Earlier",
    ]);
    await expect(rows(page)).toHaveCount(BOOKS.length);
  });

  test("totals the time read under each heading, once per day", async ({
    page,
  }) => {
    await openHistory(page);

    await expect(
      page.getByRole("region", { name: "Today" }).getByTestId("group-total"),
    ).toHaveText("20 min");
    await expect(
      page
        .getByRole("region", { name: "This week" })
        .getByTestId("group-total"),
    ).toHaveText("20 min");
  });

  test("draws no bar under a finished book on a desktop", async ({ page }) => {
    await openHistory(page);

    await expect(rowOf(page, 4).locator("[role='progressbar']")).toHaveCount(1);
    await expect(rowOf(page, 7).locator("[role='progressbar']")).toHaveCount(0);
  });

  test("says where each book was left and when", async ({ page }) => {
    await openHistory(page);

    await expect(rowOf(page, 4)).toContainText(
      /Volume 4 · page 14 of 192 · 9:40\sPM/,
    );
    await expect(rowOf(page, 7)).toContainText("Volume 7 · finished ·");
    await expect(rowOf(page, 3)).toContainText(
      "Volume 3 · page 18 of 40 · Monday",
    );
    await expect(rowOf(page, 6)).toContainText(
      /Volume 6 · page 40 of 180 · Sep 29/,
    );
  });

  test("names each entry as continuing the book, saying the page once", async ({
    page,
  }) => {
    await openHistory(page);

    await expect(rowOf(page, 4).getByRole("link")).toHaveAccessibleName(
      /^Continue Sample Series 04, Volume 4 · page 14 of 192 · 9:40\sPM$/,
    );
    await expect(rowOf(page, 7).getByRole("link")).toHaveAccessibleName(
      /^Continue Sample Series 07, Volume 7 · finished · 8:12\sAM$/,
    );
    await expect(rowOf(page, 4).locator("[role='progressbar']")).toHaveCount(1);
    await expect(rowOf(page, 4).getByRole("progressbar")).toHaveCount(0);
  });

  test("continues a book from its entry", async ({ page }) => {
    await openHistory(page);

    await rowOf(page, 4).getByRole("link").click();

    await expect(page).toHaveURL(new RegExp(`/read/${bookId(4)}$`));
  });

  test("offers Continue reading, Open the series and Remove from History in an entry's menu", async ({
    page,
  }) => {
    await openHistory(page);

    const menu = await openMenuOf(page, 7);

    await expect(menuAction(menu, page, "Continue reading")).toBeVisible();
    await expect(menuAction(menu, page, "Open the series")).toBeVisible();
    await expect(menuAction(menu, page, "Remove from History")).toBeVisible();
  });

  test("opens the series from an entry's menu", async ({ page }) => {
    await openHistory(page);

    const menu = await openMenuOf(page, 7);
    await menuAction(menu, page, "Open the series").click();

    await expect(page).toHaveURL(new RegExp(`/series/${seriesId(7)}$`));
  });

  test("removes an entry at once, and puts it back with Undo", async ({
    page,
  }) => {
    await openHistory(page);

    const menu = await openMenuOf(page, 7);
    await menuAction(menu, page, "Remove from History").click();
    await expect(rowOf(page, 7)).toHaveCount(0);
    await expect(page.getByText("Removed from History")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();

    await expect(rowOf(page, 7)).toHaveCount(1);
    expect(asked).toEqual([
      `remove ${bookId(7)}`,
      `restore ${bookId(7)} ${String(REMOVED_MARK)}`,
    ]);
  });

  test("clears History at once, and brings it back with Undo", async ({
    page,
  }) => {
    await openHistory(page);

    await page.getByRole("button", { name: "Clear History" }).click();
    await expect(
      page.getByRole("heading", { name: "History is empty" }),
    ).toBeVisible();
    await expect(
      page.getByText("Books you open from now on show up here."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();

    await expect(rows(page)).toHaveCount(BOOKS.length);
    expect(asked).toEqual(["clear", `restore all ${String(CLEARED_MARK)}`]);
  });

  test.describe("with Undo turned off in Advanced settings", () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem(
          "omnileaf.undo",
          JSON.stringify({
            isOffered: false,
            windowSeconds: 10,
            holdsWhileHoveredOrFocused: true,
          }),
        );
      });
    });

    test("removes an entry for good, with a notice and no Undo", async ({
      page,
    }) => {
      await openHistory(page);

      const menu = await openMenuOf(page, 7);
      await menuAction(menu, page, "Remove from History").click();

      await expect(rowOf(page, 7)).toHaveCount(0);
      await expect(page.getByText("Removed from History")).toBeVisible();
      await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
      expect(asked).toEqual([`remove ${bookId(7)}`]);
    });

    test("clears History for good, with no Undo", async ({ page }) => {
      await openHistory(page);

      await page.getByRole("button", { name: "Clear History" }).click();

      await expect(
        page.getByRole("heading", { name: "History is empty" }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
      expect(asked).toEqual(["clear"]);
    });
  });

  test("finds books by series or book title, and says when nothing matches", async ({
    page,
  }) => {
    await openHistory(page);

    await search(page, "series 04");
    await expect(rows(page)).toHaveCount(1);
    await search(page, "harbor");

    await expect(
      page.getByRole("heading", {
        name: "Nothing in History matches “harbor”",
      }),
    ).toBeVisible();
    await expect(
      page.getByText("History searches series and book titles."),
    ).toBeVisible();
  });

  test("searches with Ctrl F on a desktop", async ({ page }) => {
    test.skip(!isDesktop(page), "desktops search from the keyboard");
    await openHistory(page);
    await rows(page).first().getByRole("link").focus();

    await page.keyboard.press("Control+f");

    await expect(
      page.getByRole("searchbox", { name: "Search History" }),
    ).toBeFocused();
  });

  test("moves between entries with the arrow keys and removes one with Delete on a desktop", async ({
    page,
  }) => {
    test.skip(!isDesktop(page), "desktops move through History by key");
    await openHistory(page);
    await rowOf(page, 4).getByRole("link").focus();

    await page.keyboard.press("ArrowDown");
    await expect(rowOf(page, 7).getByRole("link")).toBeFocused();
    await page.keyboard.press("Delete");

    await expect(rowOf(page, 7)).toHaveCount(0);
    await expect(page.getByText("Removed from History")).toBeVisible();
  });

  test("brings back every entry removed with Delete in a row with one Ctrl Z", async ({
    page,
  }) => {
    test.skip(!isDesktop(page), "desktops move through History by key");
    await openHistory(page);
    await rowOf(page, 4).getByRole("link").focus();
    await page.keyboard.press("Delete");
    await expect(rowOf(page, 4)).toHaveCount(0);
    await expect(rowOf(page, 7).getByRole("link")).toBeFocused();
    await page.keyboard.press("Delete");
    await expect(rowOf(page, 7)).toHaveCount(0);
    await expect(page.getByText("2 removed from History")).toBeVisible();

    await page.keyboard.press("Control+z");

    await expect(rows(page)).toHaveCount(BOOKS.length);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${theme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await openHistory(page);
      await expect(rows(page)).toHaveCount(BOOKS.length);

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe("with a volume whose file only gives its number", () => {
  const volume: WireEntry = {
    ...entry(4, "2026-10-08T21:40:00.000Z", { state: "end" }),
    bookTitle: "v12",
    kind: "volume",
    numbers: { first: 12, last: 12 },
  };
  test.use({ backend: booksBackend([volume, ...BOOKS.slice(1)]) });

  test("finds it by the name its row shows", async ({ page }) => {
    await openHistory(page);

    await search(page, "volume 12");

    await expect(rows(page)).toHaveCount(1);
    await expect(rowOf(page, 4)).toContainText("Volume 12");
  });
});

test.describe("before anything is read", () => {
  test.use({ backend: booksBackend([]) });

  test("says nothing is read yet, with a way to the library", async ({
    page,
  }) => {
    await openHistory(page);

    await expect(
      page.getByRole("heading", { name: "Nothing read yet" }),
    ).toBeVisible();
    await expect(
      page.getByText("Books you open show up here, newest first."),
    ).toBeVisible();
    await page.getByRole("link", { name: "Go to the library" }).click();

    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe("while History is read", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      readingHistory: () => new Promise(() => undefined),
    },
  });

  test("shows rows in the list's own shape", async ({ page }) => {
    await openHistory(page);

    await expect(
      page.getByRole("status", { name: "Loading History" }),
    ).toBeVisible();
  });
});

test.describe("with a long history", () => {
  const many = Array.from({ length: 2 * ENTRIES_PER_PAGE + 10 }, (_, index) =>
    entry(
      index + 1,
      new Date(
        THURSDAY_EVENING.getTime() - (index + 1) * 60 * MINUTE * 1000,
      ).toISOString(),
      { state: "page", page: 14, pageCount: 30 },
    ),
  );

  test.use({ backend: booksBackend(many) });

  test("reads older books as the list scrolls to its end", async ({ page }) => {
    await openHistory(page);
    await expect(rows(page)).toHaveCount(ENTRIES_PER_PAGE);

    for (const shown of [2 * ENTRIES_PER_PAGE, many.length]) {
      await rows(page).last().scrollIntoViewIfNeeded();
      await expect(rows(page)).toHaveCount(shown);
    }
  });
});

test.describe("with a series whose title runs unbroken", () => {
  test.use({
    backend: booksBackend([
      {
        ...entry(1, "2026-10-08T21:40:00.000Z", {
          state: "page",
          page: 3,
          pageCount: 24,
        }),
        seriesTitle: UNBROKEN_TITLE,
        bookTitle: `${UNBROKEN_TITLE} Volume 1`,
      },
    ]),
  });

  test("wraps an unbroken series title and its book's line inside the row", async ({
    page,
  }) => {
    await openHistory(page);
    const row = rows(page).filter({ hasText: UNBROKEN_TITLE });

    const hidden = await Promise.all(
      [
        row.getByText(UNBROKEN_TITLE, { exact: true }),
        row.getByText(`${UNBROKEN_TITLE} Volume 1`),
      ].map((line) =>
        line.evaluate((span) => span.scrollWidth - span.clientWidth),
      ),
    );

    expect(hidden).toEqual([0, 0]);
  });
});

test.describe("a book with a long title", () => {
  const LONG_BOOK_TITLE =
    "Sample Series 01 Volume 01 of the Collected Harbour Edition With Extra Pages";

  test.use({
    backend: booksBackend([
      {
        ...entry(1, "2026-10-08T15:13:00.000Z", {
          state: "page",
          page: 9,
          pageCount: 24,
        }),
        bookTitle: LONG_BOOK_TITLE,
      },
      entry(2, "2026-10-08T14:02:00.000Z", {
        state: "page",
        page: 9,
        pageCount: 24,
      }),
    ]),
  });

  test("clamps the title at two lines and keeps the page and the time under it at the largest text size", async ({
    page,
  }) => {
    test.skip(isDesktop(page), "the system text size reaches phones");
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openHistory(page);
    const row = rowOf(page, 1);

    const [title, place, time] = await Promise.all([
      drawnWords(row, LONG_BOOK_TITLE),
      drawnWords(row, "page 9 of 24"),
      drawnWords(row, ":13"),
    ]);

    expect([title.lines, place.isClipped, time.isClipped]).toEqual([
      2,
      false,
      false,
    ]);
    expect(place.top).toBeGreaterThanOrEqual(title.clippedAt);
    expect(time.end).toBeLessThanOrEqual(title.columnEnd);
  });

  test("keeps the page and the time whole beside a title too long for its line at the usual text size", async ({
    page,
  }) => {
    await openHistory(page);
    const row = rowOf(page, 1);

    const [title, place, time] = await Promise.all([
      drawnWords(row, LONG_BOOK_TITLE),
      drawnWords(row, "page 9 of 24"),
      drawnWords(row, ":13"),
    ]);

    expect([title.lines, place.isClipped, time.isClipped]).toEqual([
      1,
      false,
      false,
    ]);
    expect(time.end).toBeLessThanOrEqual(title.columnEnd);
  });

  test("keeps a short title, the page and the time on one line at the usual text size", async ({
    page,
  }) => {
    await openHistory(page);
    const row = rowOf(page, 2);

    const tops = await Promise.all(
      [bookTitle(2), "page 9 of 24", ":02"].map(
        async (words) => (await drawnWords(row, words)).top,
      ),
    );

    expect(new Set(tops).size).toBe(1);
  });
});

test.describe("when History can't be read", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      readingHistory: () => {
        throw new CommandFailure({
          code: "internal",
          message: "the library database is unreadable",
        });
      },
    },
  });

  test("says History couldn't be loaded", async ({ page }) => {
    await openHistory(page);

    await expect(
      page.getByText("Couldn’t load your history. Try again later."),
    ).toBeVisible();
  });
});

test.describe("with Screenshot mode on", () => {
  let coverRequests = 0;

  test.use({
    backend: booksBackend(
      BOOKS.map((one) => ({ ...one, cover: `thumb/v1/${one.book}/1/1` })),
    ),
  });

  test.beforeEach(async ({ page }) => {
    coverRequests = 0;
    await page.route(fakeProtocolRoute("omni"), (route) => {
      coverRequests += 1;
      return route.abort();
    });
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.screenshotMode",
        JSON.stringify({ activity: { kind: "on" } }),
      );
    });
  });

  test("shows stand-ins for every series and book, asks for no cover and keeps the times real", async ({
    page,
  }) => {
    await openHistory(page);
    await expect(rows(page)).toHaveCount(BOOKS.length);

    await expect(rows(page).first()).toContainText(/9:40\sPM/);
    expect(await page.content()).not.toContain("Sample Series");
    expect(coverRequests).toBe(0);
  });
});

test.describe("with several books from a series", { tag: "@native" }, () => {
  const second = {
    ...entry(5, "2026-10-08T07:00:00Z", { state: "end" }),
    series: seriesId(4),
    seriesNumber: 4,
    seriesTitle: seriesTitle(4),
  };
  const yesterday = {
    ...entry(8, "2026-10-07T07:00:00Z", { state: "end" }),
    series: seriesId(4),
    seriesNumber: 4,
    seriesTitle: seriesTitle(4),
  };
  test.use({
    backend: booksBackend(
      [
        ...BOOKS.slice(0, 2),
        second,
        ...BOOKS.slice(2, 3),
        yesterday,
        ...BOOKS.slice(3),
      ].map((one) => ({ ...one, cover: `thumb/v1/${one.book}/1/1` })),
    ),
  });

  test("discloses that day's books in reading order and resumes the chosen volume", async ({
    page,
    platform,
  }) => {
    test.skip(
      platform === "android" && screenSizeOf(page) === "phone",
      "an Android phone's row opens the latest book",
    );
    await openHistory(page);
    const today = page.getByRole("region", { name: "Today" });
    const disclosure = today.getByRole("button", {
      name: /^Sample Series 04 2 books · 9:40\sPM$/,
    });

    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await expect(today.getByRole("link")).toHaveCount(1);
    await expect(
      page
        .getByRole("region", { name: "Yesterday" })
        .getByRole("link", { name: /Volume 8/ }),
    ).toBeVisible();
    await disclosure.focus();
    await disclosure.press("Enter");
    await expect(disclosure).toBeFocused();
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    await expect(today.getByRole("link")).toHaveText([
      /Volume 4 · page 14 of 192/,
      /Volume 5 · finished/,
      /Volume 7 · finished/,
    ]);
    await disclosure.press("Space");
    await expect(today.getByRole("link")).toHaveCount(1);
    await disclosure.press("Enter");
    expect(await accessibilityViolations(page)).toEqual([]);
    await today.getByRole("link", { name: /Volume 5/ }).click();
    await expect(page).toHaveURL(new RegExp(`/read/${bookId(5)}$`));
  });

  test("keeps focus on the remaining book after Delete and restores the group with Undo", async ({
    page,
  }) => {
    await openHistory(page);
    const today = page.getByRole("region", { name: "Today" });
    await groupToggle(today, 4, 2).click();
    const first = today.locator(`[data-history-book="${bookId(4)}"]`);
    const second = today.locator(`[data-history-book="${bookId(5)}"]`);
    await first.focus();

    await page.keyboard.press("Delete");

    await expect(first).toHaveCount(0);
    await expect(second).toBeFocused();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(groupToggle(today, 4, 2)).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(first).toBeVisible();
  });

  test("uses stand-ins for the disclosure and its expanded books", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.screenshotMode",
        JSON.stringify({ activity: { kind: "on" } }),
      );
    });
    const coverRequests: string[] = [];
    await page.route(fakeProtocolRoute("omni"), (route) => {
      coverRequests.push(route.request().url());
      return route.abort();
    });
    await openHistory(page);
    const disclosure = page.getByRole("button", { name: /2 books/ });

    await disclosure.click();
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");

    expect(await page.content()).not.toContain("Sample Series");
    expect(await page.content()).not.toContain("Volume 5");
    expect(coverRequests).toEqual([]);
  });
});

async function movePointerAcrossClosingMenu(trigger: Locator): Promise<void> {
  await trigger.evaluate((button) => {
    const menuId = button.getAttribute("aria-controls");
    const item =
      menuId === null
        ? null
        : document.getElementById(menuId)?.querySelector('[role="menuitem"]');
    if (!item) {
      throw new Error(
        "The open History menu has no action to receive the pointer",
      );
    }
    button.addEventListener(
      "focus",
      () => {
        queueMicrotask(() => {
          item.dispatchEvent(
            new PointerEvent("pointermove", {
              bubbles: true,
              pointerType: "mouse",
            }),
          );
        });
      },
      { once: true },
    );
  });
}

test.describe("with a series split across pages", () => {
  const firstPage = Array.from({ length: ENTRIES_PER_PAGE }, (_, index) =>
    entry(
      index + 1,
      new Date(
        THURSDAY_EVENING.getTime() - index * MINUTE * 1000,
      ).toISOString(),
      { state: "end" },
    ),
  );
  const nextBook = {
    ...entry(51, "2026-10-08T20:30:00Z", { state: "end" }),
    series: seriesId(1),
    seriesNumber: 1,
    seriesTitle: seriesTitle(1),
  };
  const finalSeries = {
    ...readToday(52, 121),
    series: seriesId(50),
    seriesNumber: 50,
    seriesTitle: seriesTitle(50),
  };
  const paged = booksBackend([...firstPage, nextBook, finalSeries]);
  let paging:
    | {
        requested: PromiseWithResolvers<undefined>;
        ready: PromiseWithResolvers<undefined>;
      }
    | undefined;
  test.use({
    backend: {
      ...paged,
      readingHistory: async (after, of) => {
        if (after !== null) {
          paging?.requested.resolve(undefined);
          await paging?.ready.promise;
        }
        return paged.readingHistory(after, of);
      },
    },
  });

  test.afterEach(() => {
    paging?.ready.resolve(undefined);
    paging = undefined;
  });

  function holdPaging() {
    paging = {
      requested: Promise.withResolvers<undefined>(),
      ready: Promise.withResolvers<undefined>(),
    };
    return paging;
  }

  for (const book of [1, 50]) {
    test(`keeps open actions and visible focus after paging groups book ${String(book)}`, async ({
      page,
    }) => {
      const { requested, ready } = holdPaging();
      await openHistory(page);
      await expect(rows(page)).toHaveCount(ENTRIES_PER_PAGE);
      if (book === 1) {
        await search(page, seriesTitle(book));
        await expect(page.locator("[data-history-series]")).toHaveAttribute(
          "aria-expanded",
          "false",
        );
        await search(page, "");
        await expect(rows(page)).toHaveCount(ENTRIES_PER_PAGE);
      }
      await rows(page).last().scrollIntoViewIfNeeded();
      await requested.promise;
      const more = page.getByRole("button", {
        name: `More for ${seriesTitle(book)}, ${bookTitle(book)}`,
      });
      await more.click();
      const actions = isDesktop(page)
        ? page.getByRole("menu")
        : page.getByRole("dialog");
      await expect(actions).toBeVisible();

      ready.resolve(undefined);

      await expect(
        page
          .locator("[data-history-series]")
          .filter({ hasText: seriesTitle(book) }),
      ).toBeAttached();
      await expect(actions).toBeVisible();
      await expect(
        menuAction(actions, page, "Remove from History"),
      ).toBeVisible();
      if (book === 50 && isDesktop(page)) {
        await movePointerAcrossClosingMenu(more);
      }
      await page.keyboard.press("Escape");
      await expect(actions).toBeHidden();
      await expect(more).toBeFocused();
      await expect(more).toBeInViewport();

      if (book === 1 && isDesktop(page)) {
        await more.press("Enter");
        await expect(actions).toBeVisible();
        await page.keyboard.press("Shift+Tab");
        await expect(actions).toBeHidden();
        await expect(
          page.getByRole("link", { name: /Volume 1 ·/ }),
        ).toBeFocused();
      }
    });
  }

  test("continues reading from actions opened by keyboard before paging groups the book", async ({
    page,
  }) => {
    const { requested, ready } = holdPaging();
    await openHistory(page);
    await expect(rows(page)).toHaveCount(ENTRIES_PER_PAGE);
    await rows(page).last().scrollIntoViewIfNeeded();
    await requested.promise;
    const more = page.getByRole("button", {
      name: `More for ${seriesTitle(50)}, ${bookTitle(50)}`,
    });
    await more.press("Enter");
    const actions = isDesktop(page)
      ? page.getByRole("menu")
      : page.getByRole("dialog");
    const continueReading = menuAction(actions, page, "Continue reading");
    await expect(continueReading).toBeVisible();

    ready.resolve(undefined);
    await expect(
      page.getByRole("button", { name: /^Sample Series 50 2 books/ }),
    ).toHaveAttribute("aria-expanded", "true");
    if (isDesktop(page)) {
      await page.keyboard.press("Home");
      await expect(continueReading).toBeFocused();
      await page.keyboard.press("Enter");
    } else {
      await continueReading.click();
    }

    await expect(page).toHaveURL(new RegExp(`/read/${bookId(50)}$`));
  });

  test("merges a later page into the same series and keeps the focused book", async ({
    page,
  }) => {
    await openHistory(page);
    await expect(rows(page)).toHaveCount(ENTRIES_PER_PAGE);
    const first = page.getByRole("link", {
      name: /Sample Series 01, Volume 1 ·/,
    });
    await first.focus();
    await rows(page).last().scrollIntoViewIfNeeded();

    const disclosure = page.getByRole("button", {
      name: /^Sample Series 01 2 books/,
    });
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    await expect(first).toBeFocused();
    await expect(
      page.getByRole("link", { name: /Sample Series 01, Volume 51 ·/ }),
    ).toBeAttached();
  });
});

function readToday(number: number, minutesAgo: number): WireEntry {
  return entry(
    number,
    new Date(
      THURSDAY_EVENING.getTime() - minutesAgo * MINUTE * 1000,
    ).toISOString(),
    { state: "end" },
  );
}

const FIRST_SERIES = {
  series: seriesId(1),
  seriesNumber: 1,
  seriesTitle: seriesTitle(1),
};
const LATE_BOOK = { ...readToday(30, 30), ...FIRST_SERIES };
const LAST_BOOK = { ...readToday(31, 31), ...FIRST_SERIES };

test.describe("with three books in one expanded group", () => {
  const grouped = booksBackend([readToday(1, 0), LATE_BOOK, LAST_BOOK]);
  let removalReady: Promise<void> | undefined;
  test.use({
    backend: {
      ...grouped,
      removeFromHistory: async (book) => {
        await removalReady;
        return grouped.removeFromHistory(book);
      },
    },
  });
  test.afterEach(() => {
    removalReady = undefined;
  });

  test("keeps visible focus within the expanded group after removing a middle book from its actions", async ({
    page,
  }) => {
    await openHistory(page);
    const disclosure = page.getByRole("button", {
      name: /^Sample Series 01 3 books/,
    });
    await disclosure.click();
    const more = page.getByRole("button", {
      name: "More for Sample Series 01, Volume 30",
    });
    await more.click();
    const actions = isDesktop(page)
      ? page.getByRole("menu")
      : page.getByRole("dialog");

    await menuAction(actions, page, "Remove from History").click();

    await expect(more).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /^Sample Series 01 2 books/ }),
    ).toHaveAttribute("aria-expanded", "true");
    const next = page.getByRole("link", { name: /Volume 31 ·/ });
    await expect(next).toBeFocused();
    await expect(next).toBeInViewport();
  });

  test("leaves deliberate search focus in place when removal finishes", async ({
    page,
  }) => {
    test.skip(!isDesktop(page), "the search field stays visible on desktop");
    const pending = Promise.withResolvers<undefined>();
    removalReady = pending.promise;
    await openHistory(page);
    await page
      .getByRole("button", { name: /^Sample Series 01 3 books/ })
      .click();
    const newest = page.getByRole("link", {
      name: /Sample Series 01, Volume 1 ·/,
    });
    await newest.focus();
    await page.keyboard.press("Delete");
    const field = page.getByRole("searchbox", { name: "Search History" });
    await field.focus();

    pending.resolve(undefined);

    await expect(newest).toHaveCount(0);
    await expect(field).toBeFocused();
  });
});

for (const count of [2, 3]) {
  test.describe(`with ${String(count)} books spread down History`, () => {
    const interleaved = Array.from({ length: 23 }, (_, index) =>
      readToday(index + 2, index + 1),
    );
    const backend = booksBackend([
      readToday(1, 0),
      ...interleaved,
      LATE_BOOK,
      ...(count === 3 ? [LAST_BOOK] : []),
    ]);
    let hold: Promise<void> | undefined;
    test.use({
      backend: {
        ...backend,
        removeFromHistory: async (book) => {
          await hold;
          return backend.removeFromHistory(book);
        },
      },
    });
    if (count === 3) {
      test("preserves a deliberate move to another book while removal reorders History", async ({
        page,
      }) => {
        const pending = Promise.withResolvers<undefined>();
        hold = pending.promise;
        await openHistory(page);
        await page
          .getByRole("button", { name: /^Sample Series 01 3 books/ })
          .click();
        const first = page.getByRole("link", {
          name: /Sample Series 01, Volume 1 ·/,
        });
        await first.focus();
        await page.keyboard.press("Delete");
        const chosen = page.getByRole("link", { name: /Volume 31 ·/ });
        await chosen.focus();
        pending.resolve(undefined);
        await expect(first).toHaveCount(0);
        await expect(chosen).toBeFocused();
        await expect(chosen).toBeInViewport();
      });
    }

    test("keeps visible focus on the surviving book after Delete reorders the group", async ({
      page,
    }) => {
      await openHistory(page);
      await page
        .getByRole("button", {
          name: new RegExp(`^Sample Series 01 ${String(count)} books`),
        })
        .click();
      const newest = page.getByRole("link", {
        name: /Sample Series 01, Volume 1 ·/,
      });
      await newest.focus();

      await page.keyboard.press("Delete");

      await expect(newest).toHaveCount(0);
      const surviving = page.getByRole("link", {
        name: /Sample Series 01, Volume 30 ·/,
      });
      await expect(surviving).toBeFocused();
      await expect(surviving).toBeInViewport();
    });
  });
}
