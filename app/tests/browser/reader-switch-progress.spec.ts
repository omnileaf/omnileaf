import type { BrowserContext, Locator, Page } from "@playwright/test";

import { CommandFailure } from "./fake-backend.ts";
import { entry, type WireEntry } from "./history-entries.ts";
import { boxOf, expect, openFakeApp, test } from "./fixtures.ts";
import { countHistoryBacks } from "./history-backs.ts";
import {
  NEXT_BOOK,
  NOT_STARTED,
  pressMouseBack,
  readerBook,
  servePages,
  waitForTheOpeningScreen,
} from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const FIRST = 0;
const SECOND = 1;
const PAGE_COUNT = 4;
const SWIPE_PX = 100;

async function onPage(page: Page, number: number): Promise<void> {
  await expect(
    page.getByRole("img", { name: `Page ${String(number)}`, exact: true }),
  ).toBeVisible();
}

async function readingTwoBooks(
  context: BrowserContext,
  hold: "restore" | "close" | "open" = "restore",
) {
  const shelf = new FakeShelf(
    [NOT_STARTED.reading, { state: "started", page: 2 }],
    {},
    PAGE_COUNT,
  );
  const reply = Promise.withResolvers<undefined>();
  const opened = new Set<string>();
  const openedBooks: string[] = [];
  const closed: string[] = [];
  const closedGenerations: number[] = [];
  const lifecycle: string[] = [];
  const backend = shelf.backend();
  const history: WireEntry[] = [];
  const shownPages = new Map<string, number>();
  const restored: string[] = [];
  let active: { id: string; page: number } | undefined;

  function saveActive(): void {
    if (active !== undefined) {
      shelf.readTo(
        active.id === shelf.idOf(FIRST) ? FIRST : SECOND,
        active.page + 1,
      );
    }
  }

  const page = await openFakeApp(context, {
    ...backend,
    markBooks: (books, mark) => {
      lifecycle.push("mark");
      return backend.markBooks(books, mark);
    },
    openBook: async (routeId) => {
      const id = routeId.toLowerCase();
      openedBooks.push(id);
      const generation = openedBooks.length;
      lifecycle.push(`open ${id}`);
      const reading =
        shelf.books.find((book) => book.id === id)?.reading ??
        NOT_STARTED.reading;
      const startPage =
        reading.state === "started" && reading.page !== null
          ? reading.page - 1
          : 0;
      opened.add(id);
      if (hold === "open" && openedBooks.length === 2) {
        await reply.promise;
      }
      return {
        ...readerBook({ startPage, reading }, PAGE_COUNT),
        generation,
        id,
        title: shelf.titleOf(id === shelf.idOf(FIRST) ? FIRST : SECOND),
        series: SERIES_ID,
        seriesTitle: SERIES_TITLE,
        next:
          id === shelf.idOf(FIRST)
            ? {
                ...NEXT_BOOK,
                id: shelf.idOf(SECOND),
                title: shelf.titleOf(SECOND),
                reading: { state: "started", page: 2 },
                pageCount: PAGE_COUNT,
              }
            : null,
      };
    },
    readingRestored: async (id, page) => {
      if (opened.delete(id)) {
        saveActive();
        active = { id, page };
      }
      restored.push(id);
      const index = id === shelf.idOf(FIRST) ? FIRST : SECOND;
      history.unshift({
        ...entry(index, "2026-10-08T21:40:00.000Z", {
          state: "page",
          page: page + 1,
          pageCount: PAGE_COUNT,
        }),
        book: id,
        bookTitle: shelf.titleOf(index),
      });
      if (hold === "restore" && restored.length === 1) {
        await reply.promise;
      }
      return null;
    },
    pageShown: (id, page) => {
      if (active?.id === id) {
        active.page = page;
        shownPages.set(id, page + 1);
      }
      return null;
    },
    closeBook: async (id, generation) => {
      closedGenerations.push(generation);
      opened.delete(id);
      if (active?.id === id) {
        saveActive();
        active = undefined;
      }
      closed.push(id);
      lifecycle.push(`close ${id}`);
      if (hold === "close" && closed.length === 1) {
        await reply.promise;
      }
      return null;
    },
    readingHistory: () => ({ entries: [...history], next: null }),
    clearHistory: () => {
      history.length = 0;
      return null;
    },
  });

  function bookLink(index: number): Locator {
    return page.getByRole("link", {
      name: new RegExp(`^${shelf.titleOf(index)}`),
    });
  }

  await servePages(page);
  await page.goto(`/series/${SERIES_ID}`);
  await bookLink(FIRST).click();
  await onPage(page, 1);
  await expect.poll(() => restored).toEqual([shelf.idOf(FIRST)]);

  return {
    page,
    bookLink,
    reply,
    shelf,
    openedBooks,
    closed,
    closedGenerations,
    history,
    shownPages,
    lifecycle,
  };
}

async function followReaderLink(page: Page, id: string): Promise<void> {
  await page.evaluate((book) => {
    const link = document.createElement("a");
    link.href = `/read/${book}`;
    document.body.append(link);
    link.click();
    link.remove();
  }, id);
  await expect(page).toHaveURL(new RegExp(`/read/${id}$`));
}

test("saves each book's page when switching before the first book's reply arrives", async ({
  context,
}) => {
  const { page, bookLink, reply, shelf, shownPages } =
    await readingTwoBooks(context);

  try {
    await page.keyboard.press("ArrowRight");
    await onPage(page, 2);
    await page.keyboard.press("Escape");
    await bookLink(SECOND).click();
    await expect(page).toHaveURL(new RegExp(`/read/${shelf.idOf(SECOND)}$`));
    await page.keyboard.press("ArrowRight");
    expect(await page.getByRole("img", { name: /^Page \d+$/u }).count()).toBe(
      0,
    );

    reply.resolve(undefined);
    await onPage(page, 2);
    await page.keyboard.press("ArrowRight");
    await onPage(page, 3);
    await expect.poll(() => shownPages.get(shelf.idOf(SECOND))).toBe(3);
    await page.keyboard.press("Escape");
    await bookLink(FIRST).click();
    await onPage(page, 2);
    await page.keyboard.press("Escape");
    await bookLink(SECOND).click();
    await onPage(page, 3);
  } finally {
    reply.resolve(undefined);
  }
});

async function turnIntoNextBook(page: Page): Promise<void> {
  await page.keyboard.press("End");
  await onPage(page, PAGE_COUNT);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
}

test("keeps the named loading page while a page turn waits for outgoing progress", async ({
  context,
}) => {
  const { page, shelf, reply, openedBooks, closedGenerations, lifecycle } =
    await readingTwoBooks(context);
  const nextHeading = page.getByRole("heading", {
    level: 1,
    name: shelf.titleOf(SECOND),
  });

  try {
    await turnIntoNextBook(page);
    await expect(page).toHaveURL(new RegExp(`/read/${shelf.idOf(SECOND)}$`));
    await expect(nextHeading).toBeAttached();
    await expect(page.locator("[data-book-loading]")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Reading settings" }),
    ).toHaveCount(0);
    expect(openedBooks).toEqual([shelf.idOf(FIRST)]);

    reply.resolve(undefined);

    await onPage(page, 2);
    await expect(nextHeading).toBeFocused();
    expect(closedGenerations).toEqual([1]);
    expect(lifecycle).toEqual([
      `open ${shelf.idOf(FIRST)}`,
      `close ${shelf.idOf(FIRST)}`,
      `open ${shelf.idOf(SECOND)}`,
    ]);
  } finally {
    reply.resolve(undefined);
  }
});

async function swipe(page: Page, across: number): Promise<void> {
  const { x, y, width, height } = await boxOf(page.locator("[data-tap-zones]"));
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + across, y + height / 2, { steps: 5 });
  await page.mouse.up();
}

test("saves the book left once when a swipe turns on and more follow while the next book opens", async ({
  context,
}) => {
  const { page, shelf, reply, openedBooks, closedGenerations, lifecycle } =
    await readingTwoBooks(context, "open");
  const first = shelf.idOf(FIRST);
  const second = shelf.idOf(SECOND);

  try {
    await page.keyboard.press("End");
    await onPage(page, PAGE_COUNT);
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("[data-up-next]")).toBeInViewport({ ratio: 0.9 });
    await swipe(page, -SWIPE_PX);
    await expect.poll(() => openedBooks).toEqual([first, second]);
    await swipe(page, -SWIPE_PX);
    await swipe(page, SWIPE_PX);
    reply.resolve(undefined);

    await onPage(page, 2);
    expect(closedGenerations).toEqual([1]);
    expect(lifecycle).toEqual([
      `open ${first}`,
      `close ${first}`,
      `open ${second}`,
    ]);
    expect(shelf.books[FIRST]?.reading).toMatchObject({ page: PAGE_COUNT });
  } finally {
    reply.resolve(undefined);
  }
});

test("reopens a book at the saved page when its previous close is queued", async ({
  context,
}) => {
  const { page, reply, shelf, openedBooks } = await readingTwoBooks(context);

  try {
    await page.keyboard.press("ArrowRight");
    await onPage(page, 2);
    await followReaderLink(page, shelf.idOf(FIRST).toUpperCase());
    await expect(
      page.getByRole("heading", { name: "Opening this book" }),
    ).toBeVisible();
    expect(openedBooks).toEqual([shelf.idOf(FIRST)]);

    reply.resolve(undefined);

    await onPage(page, 2);
  } finally {
    reply.resolve(undefined);
  }
});

async function markFromSeries(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: `More for ${title}` }).click();
  await page
    .getByRole("menuitem", { name: "Mark read", exact: true })
    .or(
      page
        .getByRole("dialog")
        .getByRole("button", { name: "Mark read", exact: true }),
    )
    .click();
}

test("leaving the pending reader keeps its history cleared and its manual read mark", async ({
  context,
}) => {
  const { page, shelf, bookLink, reply, closed, history, openedBooks } =
    await readingTwoBooks(context, "close");

  try {
    await page.keyboard.press("ArrowRight");
    await onPage(page, 2);
    await page.keyboard.press("Escape");
    await expect.poll(() => closed).toEqual([shelf.idOf(FIRST)]);
    await bookLink(SECOND).click();
    await expect(
      page.getByRole("heading", { name: "Opening this book" }),
    ).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await markFromSeries(page, shelf.titleOf(SECOND));

    await page.getByRole("link", { name: "History", exact: true }).click();
    await page.getByRole("button", { name: "Clear History" }).click();
    await expect(
      page.getByRole("heading", { name: "History is empty" }),
    ).toBeVisible();
    reply.reject(
      new CommandFailure({
        code: "internal",
        message: "close response failed",
      }),
    );

    await followReaderLink(page, shelf.idOf(FIRST));
    await onPage(page, 2);
    expect(openedBooks).toEqual([shelf.idOf(FIRST), shelf.idOf(FIRST)]);
    await expect
      .poll(() => history.map(({ book }) => book))
      .toEqual([shelf.idOf(FIRST)]);
    expect(shelf.books[SECOND]?.reading.state).toBe("read");
  } finally {
    reply.resolve(undefined);
  }
});

test("cleans up an abandoned native opening before reopening that book", async ({
  context,
}) => {
  const {
    page,
    shelf,
    bookLink,
    reply,
    openedBooks,
    lifecycle,
    closedGenerations,
  } = await readingTwoBooks(context, "open");
  const first = shelf.idOf(FIRST);
  const second = shelf.idOf(SECOND);

  try {
    await turnIntoNextBook(page);
    await expect.poll(() => openedBooks).toEqual([first, second]);
    await expect(page.locator("[data-book-loading]")).toBeVisible();
    await page.keyboard.press("Escape");
    await bookLink(SECOND).click();
    await expect(page).toHaveURL(new RegExp(`/read/${second}$`));
    reply.resolve(undefined);

    await onPage(page, 2);
    expect(closedGenerations).toEqual([1, 2]);
    expect(lifecycle).toEqual([
      `open ${first}`,
      `close ${first}`,
      `open ${second}`,
      `close ${second}`,
      `open ${second}`,
    ]);
  } finally {
    reply.resolve(undefined);
  }
});

test("keeps a Series read mark requested while the previous page report is pending", async ({
  context,
}) => {
  const { page, shelf, reply, lifecycle } = await readingTwoBooks(context);
  const first = shelf.idOf(FIRST);

  try {
    await page.keyboard.press("ArrowRight");
    await onPage(page, 2);
    await page.keyboard.press("Escape");
    await markFromSeries(page, shelf.titleOf(FIRST));
    reply.resolve(undefined);

    await expect
      .poll(() => lifecycle)
      .toEqual([`open ${first}`, `close ${first}`, "mark"]);
    expect(shelf.books[FIRST]?.reading.state).toBe("read");
  } finally {
    reply.resolve(undefined);
  }
});

test("drops the reading keys pressed while a book opens", async ({
  context,
}) => {
  const { page, shelf, bookLink, reply, closed } = await readingTwoBooks(
    context,
    "close",
  );

  try {
    await page.keyboard.press("Escape");
    await expect.poll(() => closed).toEqual([shelf.idOf(FIRST)]);
    await bookLink(SECOND).click();
    await waitForTheOpeningScreen(page);
    for (const key of [
      "ArrowLeft",
      "ArrowRight",
      "Space",
      "PageDown",
      "PageUp",
      "Home",
      "End",
    ]) {
      await page.keyboard.press(key);
    }
    await waitForTheOpeningScreen(page);

    reply.resolve(undefined);

    await onPage(page, 2);
    await page.keyboard.press("ArrowRight");
    await onPage(page, 3);
  } finally {
    reply.resolve(undefined);
  }
});

for (const { name, goBack } of [
  {
    name: "Alt and the left arrow",
    goBack: (page: Page) => page.keyboard.press("Alt+ArrowLeft"),
  },
  { name: "the mouse's back button", goBack: pressMouseBack },
]) {
  test(`goes back once with ${name} while the next book opens over the last`, async ({
    context,
  }) => {
    const { page, shelf, reply, openedBooks } = await readingTwoBooks(
      context,
      "open",
    );

    try {
      await turnIntoNextBook(page);
      await expect
        .poll(() => openedBooks)
        .toEqual([shelf.idOf(FIRST), shelf.idOf(SECOND)]);
      await expect(page.locator("[data-book-loading]")).toBeVisible();
      const backs = await countHistoryBacks(page);

      await goBack(page);

      await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
      expect(await backs.evaluate(({ count }) => count)).toBe(1);
    } finally {
      reply.resolve(undefined);
    }
  });
}
