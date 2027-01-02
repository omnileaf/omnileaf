import type { Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_TITLE,
  LOADING_A_PAGE,
  NEXT_BOOK,
  NOT_STARTED,
  PAGE_COUNT,
  pauseTheClock,
  pressControl,
  readerBook,
  servePages,
} from "./reader-book.ts";

const FINISHED = `${BOOK_TITLE} finished`;
const SERIES_PAGE = new RegExp(`/series/${BOOK_SERIES_ID}$`);
const NEXT_BOOK_PAGE = new RegExp(`/read/${NEXT_BOOK.id}$`);
const BOOK_LOADING = "[data-book-loading]";
const PAGE_LOADING = "[data-page-loading]";
const ANDROID_PHONE_LOADING = '[data-slot="loading-indicator"]';
const IPHONE_LOADING = '[data-slot="activity-indicator"]';
const LOADING_SPINNER = '[data-slot="spinner"]';
const SPINNER_DELAY_MS = 100;
const NEXT_PAGE_WIDTH = 760;
const NEXT_PAGE_HEIGHT = 1130;
const NEXT_PAGE_PATH = new RegExp(`/page/v1/${NEXT_BOOK.id}/1/0(?:\\?|$)`);

interface CoreAsked {
  readied: [string, string, string][];
  generations: string[];
  dropped: string[];
}

let asked: CoreAsked = { readied: [], generations: [], dropped: [] };
let readiesTheNextBook = true;
let unreadyNextBook = Promise.withResolvers<undefined>();

test.beforeEach(() => {
  asked = { readied: [], generations: [], dropped: [] };
  readiesTheNextBook = true;
  unreadyNextBook = Promise.withResolvers<undefined>();
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    readyBook: (id, crop, cause, generation) => {
      asked.readied.push([id, crop, cause]);
      asked.generations.push(generation);
      return true;
    },
    dropReadyBook: (generation) => {
      asked.dropped.push(generation);
    },
    openBook: async (id) => {
      const isUnreadyNextBook =
        id === NEXT_BOOK.id &&
        !(readiesTheNextBook && asked.readied.some(([book]) => book === id));
      if (isUnreadyNextBook) {
        await unreadyNextBook.promise;
      }
      const original = readerBook(NOT_STARTED);
      if (id !== NEXT_BOOK.id) {
        return { ...original, id };
      }
      return {
        ...original,
        id,
        title: NEXT_BOOK.title,
        pages: [
          {
            path: `page/v1/${id}/1/0`,
            thumbnail: `page-thumb/v1/${id}/1/0`,
            size: { width: NEXT_PAGE_WIDTH, height: NEXT_PAGE_HEIGHT },
          },
        ],
        next: null,
      };
    },
  },
});

/** Notes each notice as the page changes, since frames stand still while the page's clock is held. */
async function noteLoadingNotices(page: Page): Promise<void> {
  await page.addInitScript(
    ({ pattern, placeholder }) => {
      const loading = new RegExp(pattern);
      const seen: string[] = [];
      Object.assign(window, { loadingNoticesSeen: seen });
      new MutationObserver(() => {
        for (const element of document.querySelectorAll(`${placeholder} p`)) {
          const text = element.textContent.trim();
          if (loading.test(text) && element.checkVisibility()) {
            seen.push(text);
          }
        }
      }).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["hidden"],
      });
    },
    { pattern: LOADING_A_PAGE.source, placeholder: BOOK_LOADING },
  );
}

function loadingShownOn(platform: Platform | undefined): string {
  switch (platform) {
    case "android":
      return ANDROID_PHONE_LOADING;
    case "ios":
      return IPHONE_LOADING;
    default:
      return LOADING_SPINNER;
  }
}

function loadingNoticesSeen(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      (window as unknown as { loadingNoticesSeen: string[] })
        .loadingNoticesSeen,
  );
}

function shownPage(page: Page, number: number) {
  return page.getByRole("img", { name: `Page ${String(number)}`, exact: true });
}

async function openTheBook(
  page: Page,
  beforeNextPage: () => Promise<void> = async () => {},
): Promise<void> {
  await servePages(page);
  await page.route(NEXT_PAGE_PATH, async (route) => {
    await beforeNextPage();
    await route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(NEXT_PAGE_WIDTH)}" height="${String(NEXT_PAGE_HEIGHT)}"><rect width="100%" height="100%" fill="#a70f30"/></svg>`,
    });
  });
  await page.goto(`/read/${BOOK_ID}`);
  await expect(shownPage(page, 1)).toBeVisible();
}

async function turnPagesAtNormal(page: Page): Promise<void> {
  await page.addInitScript(
    (look) => {
      localStorage.setItem("omnileaf.readerSettings.all", JSON.stringify(look));
    },
    { pageTurn: "normal" },
  );
}

async function expectNextFirstPage(page: Page): Promise<void> {
  const first = shownPage(page, 1);
  await expect(first).toHaveAttribute("data-decoded", "");
  await expect(first).toHaveAttribute("src", NEXT_PAGE_PATH);
  await expect
    .poll(() =>
      first.evaluate((element) =>
        element instanceof HTMLImageElement
          ? [element.naturalWidth, element.naturalHeight]
          : [],
      ),
    )
    .toEqual([NEXT_PAGE_WIDTH, NEXT_PAGE_HEIGHT]);
}

async function turnToUpNext(page: Page): Promise<void> {
  await page.keyboard.press("End");
  await expect(shownPage(page, PAGE_COUNT)).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("heading", { level: 2, name: FINISHED }),
  ).toBeVisible();
}

test.describe("readying the next book", { tag: "@native" }, () => {
  test("asks the core to ready the next book once, as Up next comes near", async ({
    page,
  }) => {
    await openTheBook(page);
    const readiedOnTheFirstPage = asked.readied.length;

    await turnToUpNext(page);
    await page.keyboard.press("ArrowLeft");
    await expect(shownPage(page, PAGE_COUNT)).toBeVisible();
    await page.keyboard.press("ArrowRight");

    await expect
      .poll(() => asked.readied)
      .toEqual([[NEXT_BOOK.id, "whole", "upNext"]]);
    expect(readiedOnTheFirstPage).toBe(0);
  });

  test("drops the ready next book when the reader is left", async ({
    page,
  }) => {
    await openTheBook(page);
    await turnToUpNext(page);

    await page
      .getByRole("main")
      .getByRole("link", { name: "Back to the series" })
      .first()
      .click();

    await expect(page).toHaveURL(SERIES_PAGE);
    expect(asked.generations).toHaveLength(1);
    await expect.poll(() => asked.dropped).toEqual(asked.generations);
  });

  test("requests the new crop when it changes while the next book is near", async ({
    page,
  }) => {
    await openTheBook(page);
    await page.keyboard.press("End");
    await expect(shownPage(page, PAGE_COUNT)).toBeVisible();
    await expect
      .poll(() => asked.readied)
      .toEqual([[NEXT_BOOK.id, "whole", "upNext"]]);

    await page
      .getByRole("button", { name: "Show the controls", exact: true })
      .click();
    await pressControl(
      page.getByRole("button", { name: "Reading settings", exact: true }),
    );
    await panelAtRest(page);
    await page
      .getByRole("switch", { name: "Crop white borders", exact: true })
      .click();

    await expect
      .poll(() => asked.readied)
      .toEqual([
        [NEXT_BOOK.id, "whole", "upNext"],
        [NEXT_BOOK.id, "borders", "upNext"],
      ]);
    expect(new Set(asked.generations).size).toBe(2);
    await expect
      .poll(() => asked.dropped)
      .toEqual(asked.generations.slice(0, 1));
  });

  test("opens the next book with no loading notice for it when the core had it ready", async ({
    page,
  }) => {
    await turnPagesAtNormal(page);
    await noteLoadingNotices(page);
    await page.clock.install();
    await openTheBook(page);
    await turnToUpNext(page);
    await pauseTheClock(page);

    await page.keyboard.press("ArrowRight");

    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expectNextFirstPage(page);
    expect(await loadingNoticesSeen(page)).toEqual([]);
    expect(await page.locator(PAGE_LOADING).count()).toBe(0);
  });

  test("says the next book is loading when the core could not ready it", async ({
    page,
  }) => {
    readiesTheNextBook = false;
    await openTheBook(page);
    await turnToUpNext(page);

    await page.keyboard.press("ArrowRight");

    await expect(
      page.locator(BOOK_LOADING).getByText("Loading page 1", { exact: true }),
    ).toBeVisible();
    unreadyNextBook.resolve(undefined);
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expectNextFirstPage(page);
  });

  test("shows the first page cell's loading indicator when the next book opens before its image is available", async ({
    page,
    platform,
  }) => {
    const image = Promise.withResolvers<undefined>();
    await page.clock.install();
    await openTheBook(page, () => image.promise);
    await turnToUpNext(page);
    await pauseTheClock(page);

    await page.keyboard.press("ArrowRight");

    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(
      page.getByRole("heading", { level: 1, name: NEXT_BOOK.title }),
    ).toBeAttached();
    await expect(page.locator(PAGE_LOADING)).toBeVisible();
    const loading = page
      .getByRole("status")
      .filter({ hasText: "Loading page 1" })
      .locator(loadingShownOn(platform));
    await expect(loading).toHaveCount(0);
    await page.clock.runFor(SPINNER_DELAY_MS - 1);
    await expect(loading).toHaveCount(0);
    await page.clock.runFor(1);
    await expect(loading).toBeVisible();

    image.resolve(undefined);
    await page.clock.resume();
    await expectNextFirstPage(page);
  });
});
