import type { BrowserContext, Locator, Page } from "@playwright/test";

import { expect, framesPassed, openFakeApp, test } from "./fixtures.ts";
import { NOT_STARTED, readerBook, servePages } from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const FIRST = 0;
const SECOND = 1;
const PAGE_COUNT = 4;

async function onPage(page: Page, number: number): Promise<void> {
  await expect(
    page.getByRole("img", { name: `Page ${String(number)}`, exact: true }),
  ).toBeVisible();
  await framesPassed(page);
}

async function readingTwoBooks(context: BrowserContext) {
  const shelf = new FakeShelf(
    [NOT_STARTED.reading, { state: "started", page: 2 }],
    {},
    PAGE_COUNT,
  );
  const reply = Promise.withResolvers<undefined>();
  const opened = new Set<string>();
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
    ...shelf.backend(),
    openBook: (id) => {
      const reading =
        shelf.books.find((book) => book.id === id)?.reading ??
        NOT_STARTED.reading;
      const startPage =
        reading.state === "started" && reading.page !== null
          ? reading.page - 1
          : 0;
      opened.add(id);
      return {
        ...readerBook({ startPage, reading }, PAGE_COUNT),
        id,
        title: shelf.titleOf(id === shelf.idOf(FIRST) ? FIRST : SECOND),
        series: SERIES_ID,
        seriesTitle: SERIES_TITLE,
      };
    },
    readingRestored: async (id, page) => {
      if (opened.delete(id)) {
        saveActive();
        active = { id, page };
      }
      restored.push(id);
      if (restored.length === 1) {
        await reply.promise;
      }
      return null;
    },
    pageShown: (id, page) => {
      if (active?.id === id) {
        active.page = page;
      }
      return null;
    },
    closeBook: (id) => {
      opened.delete(id);
      if (active?.id === id) {
        saveActive();
        active = undefined;
      }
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

  return { page, bookLink, reply };
}

test("saves each book's page when switching before the first book's reply arrives", async ({
  context,
}) => {
  const { page, bookLink, reply } = await readingTwoBooks(context);

  try {
    await page.keyboard.press("ArrowRight");
    await onPage(page, 2);
    await page.keyboard.press("Escape");
    await bookLink(SECOND).click();
    await onPage(page, 2);
    await page.keyboard.press("ArrowRight");
    await onPage(page, 3);

    reply.resolve(undefined);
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

test("reopens a book at the saved page when its previous close is queued", async ({
  context,
}) => {
  const { page, bookLink, reply } = await readingTwoBooks(context);

  try {
    await page.keyboard.press("ArrowRight");
    await onPage(page, 2);
    await page.keyboard.press("Escape");
    await bookLink(FIRST).click();
    await framesPassed(page);

    reply.resolve(undefined);

    await onPage(page, 2);
  } finally {
    reply.resolve(undefined);
  }
});
