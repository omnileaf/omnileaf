import { expect, type Locator, type Page, type Route } from "@playwright/test";

import type { PageCrop } from "../../src/lib/ipc/bindings.ts";
import { type FakeBackend, fakeProtocolRoute } from "./fake-backend.ts";
import { stopTheClock } from "./stopped-clock.ts";

export const READER_MORE = /^More for /u;

type WireBook = Awaited<ReturnType<FakeBackend["openBook"]>>;
type WireReading = WireBook["reading"];

export const BOOK_ID = "0190a3e4-0000-8000-8000-0000000000b1";
export const BOOK_SERIES_ID = "0190a3e4-0000-8000-8000-0000000000a1";
export const BOOK_TITLE = "Sample Series 01 v02";
export const BOOK_POSITION = 2;
export const PREVIOUS_BOOK = {
  id: "0190a3e4-0000-8000-8000-0000000000b0",
  title: "Sample Series 01 v01",
  ownTitle: null,
  cover: null,
  reading: { state: "read" },
  kind: null,
  numbers: null,
  pageCount: null,
} as const;
export const NEXT_BOOK = {
  id: "0190a3e4-0000-8000-8000-0000000000b2",
  title: "Sample Series 01 v03",
  ownTitle: null,
  cover: null,
  reading: { state: "notStarted" },
  kind: null,
  numbers: null,
  pageCount: null,
} as const;
export const BOOK_SERIES_TITLE = "Sample Series 01";
export const PAGE_COUNT = 30;
export const PAGE_WIDTH = 1800;
export const PAGE_HEIGHT = 2700;
export const PAGE_BORDER = 120;
export const BORDERS_CROPPED = {
  width: PAGE_WIDTH - 2 * PAGE_BORDER,
  height: PAGE_HEIGHT - 2 * PAGE_BORDER,
};
export const SIDES_CROPPED = {
  width: PAGE_WIDTH - 2 * PAGE_BORDER,
  height: PAGE_HEIGHT,
};

export const CROP_SUFFIXES = {
  whole: "",
  borders: "/cropped",
  sideBorders: "/sides-cropped",
} as const satisfies Record<PageCrop, string>;

const PAGE_THUMBNAIL_PATH = new RegExp(`/page-thumb/v1/${BOOK_ID}/1/(\\d+)$`);
const PAGE_PATH = new RegExp(
  `/page/v1/${BOOK_ID}/1/(\\d+)(${CROP_SUFFIXES.borders}|${CROP_SUFFIXES.sideBorders})?(?:\\?[^/]*)?$`,
);

export interface WireOpening {
  readonly reading: WireReading;
  readonly startPage: number;
}

export const NOT_STARTED: WireOpening = {
  reading: { state: "notStarted" },
  startPage: 0,
};

export function readerBook(
  { reading, startPage }: WireOpening,
  pageCount = PAGE_COUNT,
): WireBook {
  return {
    id: BOOK_ID,
    title: BOOK_TITLE,
    series: BOOK_SERIES_ID,
    seriesNumber: 1,
    seriesTitle: BOOK_SERIES_TITLE,
    pages: Array.from({ length: pageCount }, (_, index) => ({
      path: `page/v1/${BOOK_ID}/1/${String(index)}`,
      thumbnail: `page-thumb/v1/${BOOK_ID}/1/${String(index)}`,
      size: { width: PAGE_WIDTH, height: PAGE_HEIGHT },
    })),
    startPage,
    reading,
    kind: null,
    numbers: null,
    position: BOOK_POSITION,
    previous: PREVIOUS_BOOK,
    next: NEXT_BOOK,
    readingDirection: null,
    bookmarkedPages: null,
    damage: null,
    secondsPerPage: null,
    isInLibrary: true,
  };
}

const CROPS = {
  whole: { x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT },
  borders: { x: PAGE_BORDER, y: PAGE_BORDER, ...BORDERS_CROPPED },
  sideBorders: { x: PAGE_BORDER, y: 0, ...SIDES_CROPPED },
} as const satisfies Record<PageCrop, unknown>;

function cropOf(suffix: string | undefined): PageCrop {
  return suffix === CROP_SUFFIXES.borders
    ? "borders"
    : suffix === CROP_SUFFIXES.sideBorders
      ? "sideBorders"
      : "whole";
}

function pageImage(index: number, crop: PageCrop = "whole"): string {
  const { x, y, width, height } = CROPS[crop];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}" viewBox="${String(x)} ${String(y)} ${String(width)} ${String(height)}"><rect width="${String(PAGE_WIDTH)}" height="${String(PAGE_HEIGHT)}" fill="#f4f1ea"/><rect x="120" y="120" width="1560" height="1100" fill="#d9d4c8" stroke="#1c1b18" stroke-width="12"/><text x="900" y="2000" font-size="400" text-anchor="middle" fill="#1c1b18">${String(index + 1)}</text></svg>`;
}

export function pageIndexOf(url: string): number | undefined {
  const found = PAGE_PATH.exec(url);
  return found?.[1] === undefined ? undefined : Number(found[1]);
}

const PAUSE_AHEAD_MS = 1000;
export const LOADING_A_PAGE = /^Loading page \d+$/;

/** Holds a clock installed before the book opened, as a timer set on the real clock would run on through the pause. */
export async function pauseTheClock(page: Page): Promise<void> {
  await stopTheClock(page, PAUSE_AHEAD_MS);
}

const IMMUTABLE = { "cache-control": "public, max-age=31536000, immutable" };
export const AS_ANDROID_SERVES = { "cache-control": "no-store" };

export async function servePages(
  page: Page,
  before: (route: Route, index: number) => Promise<void> = async () => {},
  headers: Record<string, string> = IMMUTABLE,
): Promise<number[]> {
  const asked: number[] = [];
  await page.route(fakeProtocolRoute("omni"), async (route) => {
    const url = route.request().url();
    const thumbnailOf = PAGE_THUMBNAIL_PATH.exec(url)?.[1];
    if (thumbnailOf !== undefined) {
      await route.fulfill({
        contentType: "image/svg+xml",
        headers,
        body: pageImage(Number(thumbnailOf)),
      });
      return;
    }
    const index = pageIndexOf(url);
    if (index === undefined) {
      await route.fulfill({ status: 404 });
      return;
    }
    asked.push(index);
    await before(route, index);
    await route.fulfill({
      contentType: "image/svg+xml",
      headers,
      body: pageImage(index, cropOf(PAGE_PATH.exec(url)?.[2])),
    });
  });
  return asked;
}

export const readerBackend = (
  base: FakeBackend,
  opening: WireOpening = NOT_STARTED,
): FakeBackend => ({
  ...base,
  openBook: () => readerBook(opening),
});

/** Waits for the reader with the book in it, as the "Opening this book" screen already has the reader's address, and the page being left has More buttons too. */
export async function waitForTheBook(page: Page): Promise<void> {
  await expect(page.locator("[data-reader-preview]")).toBeAttached();
  await expect(page.getByRole("button", { name: READER_MORE })).toBeAttached();
}

/** Keeps the reader's controls up by focusing one of them, as they go a few seconds after they show, and only a new and visible focus holds them however slow the browser is. */
export async function holdControls(control: Locator): Promise<void> {
  await control.evaluate((element) => {
    element.blur();
    element.focus({ focusVisible: true });
  });
}

/** Focuses a control of the reader before pressing it, so the controls are still up when the press comes. */
export async function pressControl(
  control: Locator,
  press: "click" | "tap" = "click",
): Promise<void> {
  await holdControls(control);
  await control[press]();
}

/** Taps the controls up and waits for them, as a tap acts only once it can no longer become a double tap, and would hide controls that focus had brought first. */
export async function tapForTheControls(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: "Show the controls", exact: true })
    .tap();
  await expect(
    page.getByRole("button", { name: "Hide the controls", exact: true }),
  ).toBeVisible();
}

/** Waits for the page behind a phone's settings drawer, which goes on growing back for a moment once the drawer has gone. */
export async function pageGrownBack(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page
        .locator("[data-reader-preview]")
        .evaluate((preview) => preview.getAnimations().length),
    )
    .toBe(0);
}

/** Waits for the "Opening this book" screen, which stands in for a book until its opening is answered. */
export async function waitForTheOpeningScreen(page: Page): Promise<void> {
  await expect(
    page.getByRole("heading", { name: "Opening this book" }),
  ).toBeVisible();
}

const MOUSE_BACK = { button: 3, buttons: 0 };

/** Lets go of the mouse's back button, which Playwright's own mouse doesn't have. */
export async function pressMouseBack(page: Page): Promise<void> {
  await page.getByRole("main").dispatchEvent("mouseup", MOUSE_BACK);
}

/** Serves the page at `index` as a picture of `size` once `released`, since a strip's page grows to the picture it holds. */
export async function servePageSized(
  page: Page,
  index: number,
  { width, height }: { readonly width: number; readonly height: number },
  released: Promise<void> = Promise.resolve(),
): Promise<void> {
  await page.route(fakeProtocolRoute("omni"), async (route) => {
    if (pageIndexOf(route.request().url()) !== index) {
      await route.fallback();
      return;
    }
    await released;
    await route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"><rect width="100%" height="100%" fill="#d9d4c8"/></svg>`,
    });
  });
}

const TALL_PAGE = { width: 800, height: 2400 } as const;

export const tallStripBook = (
  secondsPerPage: number | null = null,
  pageCount = PAGE_COUNT,
) => {
  const book = readerBook(NOT_STARTED, pageCount);
  return {
    ...book,
    secondsPerPage,
    pages: book.pages.map((page) => ({ ...page, size: TALL_PAGE })),
  };
};

export const tallStripBackend = (
  base: FakeBackend,
  secondsPerPage: number | null = null,
): FakeBackend => ({
  ...base,
  openBook: () => tallStripBook(secondsPerPage),
});

export async function openLongStrip(
  page: Page,
  stored: Record<string, string> = {},
): Promise<void> {
  await markStripSeen(page, stored);
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.locator("[data-strip]")).toBeVisible();
}

export async function markStripSeen(
  page: Page,
  stored: Record<string, string> = {},
): Promise<void> {
  await page.addInitScript(
    ({ series, entries }) => {
      localStorage.setItem(`omnileaf.stripFound.${series}`, "seen");
      localStorage.setItem("omnileaf.readerGuide.strip", "seen");
      for (const [key, value] of Object.entries(entries)) {
        localStorage.setItem(key, value);
      }
    },
    { series: BOOK_SERIES_ID, entries: stored },
  );
}

export async function pinchTo(page: Page, scale: number): Promise<void> {
  await page.evaluate((pinched) => {
    const viewport = window.visualViewport;
    if (viewport === null) {
      throw new Error("the browser has no visual viewport");
    }
    Object.defineProperty(viewport, "scale", {
      configurable: true,
      get: () => pinched,
    });
    viewport.dispatchEvent(new Event("resize"));
  }, scale);
}

export function pageDrawnAtRest(page: Page): Promise<number> {
  return page.evaluate(() => {
    const area = document
      .querySelector("[data-shown-page]")
      ?.getBoundingClientRect();
    if (area === undefined) {
      return Number.NaN;
    }
    const centre = area.left + area.width / 2;
    const drawn = [
      ...document.querySelectorAll<HTMLImageElement>('main img[alt^="Page "]'),
    ].find((image) => {
      const box = image.getBoundingClientRect();
      return (
        image.checkVisibility({ visibilityProperty: true }) &&
        box.left <= centre &&
        centre <= box.right
      );
    });
    return Number(/Page (\d+)/.exec(drawn?.alt ?? "")?.[1]);
  });
}

export function withBookmarkReceipts(backend: FakeBackend): FakeBackend {
  let nextReceipt = 0;
  const key = (book: string, page: number): string => `${book}/${String(page)}`;
  const versions = new Map<string, number>();
  const additions = new Map<number, { book: string; pages: number[] }[]>();
  const removals = new Map<number, { book: string; pages: number[] }>();
  async function write(
    book: string,
    pages: number[],
    on: boolean,
    version = ++nextReceipt,
  ): Promise<number> {
    await backend.bookmarkPages(book, pages, on);
    for (const page of pages) {
      versions.set(key(book, page), version);
    }
    return version;
  }
  return {
    ...backend,
    bookmarkPages: async (book, pages, on) => {
      await write(book, pages, on);
      return null;
    },
    addBookmarksUndoable: async (bookmarks) => {
      const id = ++nextReceipt;
      for (const { book, pages } of bookmarks) {
        await write(book, pages, true, id);
      }
      additions.set(id, bookmarks);
      return { added: bookmarks, undo: id };
    },
    undoBookmarkAddition: async (id) => {
      const added = additions.get(id) ?? [];
      const removed = [];
      for (const { book, pages } of added) {
        const held = pages.filter(
          (page) => versions.get(key(book, page)) === id,
        );
        if (held.length > 0) {
          await write(book, held, false);
          removed.push({ book, pages: held });
        }
      }
      additions.delete(id);
      return { removed };
    },
    removeBookmarksUndoable: async (book, pages) => {
      const id = await write(book, pages, false);
      removals.set(id, { book, pages });
      return { cleared: [{ book, pages }], undo: id };
    },
    undoLibraryChange: async (id) => {
      const removal = removals.get(id);
      if (
        removal === undefined ||
        removal.pages.some(
          (page) => versions.get(key(removal.book, page)) !== id,
        )
      ) {
        return "unavailable";
      }
      await write(removal.book, removal.pages, true);
      removals.delete(id);
      return "restored";
    },
    dismissLibraryUndo: (id) => {
      additions.delete(id);
      removals.delete(id);
      return null;
    },
  };
}
