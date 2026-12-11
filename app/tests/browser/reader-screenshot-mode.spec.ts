import type { Page, Request } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  CommandFailure,
  type FakeBackend,
  fakeProtocolRoute,
} from "./fake-backend.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
  NEXT_BOOK,
  NOT_STARTED,
  PAGE_COUNT,
  PREVIOUS_BOOK,
  readerBook,
  servePages,
} from "./reader-book.ts";
import type { WireBook } from "./series-shelf.ts";

const NEXT_COVER = `thumb/v1/${NEXT_BOOK.id}/1/1`;
const FILE_NAME = `${BOOK_TITLE}.cbr`;
const REAL_NAMES = [
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
  PREVIOUS_BOOK.title,
  NEXT_BOOK.title,
  FILE_NAME,
];
const PLACE = {
  id: BOOK_ID,
  title: BOOK_TITLE,
  series: BOOK_SERIES_ID,
  seriesTitle: BOOK_SERIES_TITLE,
  isInLibrary: true,
};
const SCREENSHOT_MODE_KEY = "omnileaf.screenshotMode";
const ON_WITH_PAGES_SHOWN = {
  activity: { kind: "on" },
  options: {
    blankReaderPages: false,
    showLabel: true,
    turnOffAfterAnHour: false,
  },
};

function shelfBook(index: number, title: string, id: string): WireBook {
  return {
    id,
    position: index + 1,
    title,
    addedAtMs: 0,
    reading: { state: "notStarted" },
    pageCount: PAGE_COUNT,
    isBookmarked: false,
    isFirstPageBookmarked: false,
    isNew: false,
    file: { kind: "present" },
    kind: null,
    numbers: null,
    volume: null,
    section: null,
    cover: null,
  };
}

function failingWith(
  code: "bookNotFound" | "bookUnreadable" | "bookTypeUnsupported",
  place: typeof PLACE | null,
): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    openBook: () => {
      throw new CommandFailure({ code, message: "the book didn't open" });
    },
    bookPlace: () => place,
    bookFile: () => ({ name: FILE_NAME, fileType: "cbr" }),
  };
}

async function turnOn(page: Page, mode: object): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => {
      localStorage.setItem(key, value);
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
    },
    { key: SCREENSHOT_MODE_KEY, value: JSON.stringify(mode) },
  );
}

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  openBook: () => {
    const book = readerBook(NOT_STARTED);
    return { ...book, next: { ...NEXT_BOOK, cover: NEXT_COVER } };
  },
  seriesBooks: () => ({
    books: [
      shelfBook(0, PREVIOUS_BOOK.title, PREVIOUS_BOOK.id),
      shelfBook(1, BOOK_TITLE, BOOK_ID),
      shelfBook(2, NEXT_BOOK.title, NEXT_BOOK.id),
    ],
    next: null,
  }),
};

test.use({ backend: BACKEND });

async function wordsOnScreen(page: Page): Promise<string> {
  const named = await page.evaluate(() =>
    [...document.querySelectorAll("*")]
      .flatMap((element) =>
        ["aria-label", "aria-valuetext", "title", "alt"].map(
          (attribute) => element.getAttribute(attribute) ?? "",
        ),
      )
      .join("\n"),
  );
  const tree = await page.locator("body").ariaSnapshot();
  const text = await page.locator("body").innerText();
  return [named, tree, text].join("\n");
}

async function expectNoRealName(page: Page): Promise<void> {
  const words = await wordsOnScreen(page);
  for (const name of REAL_NAMES) {
    expect(words).not.toContain(name);
  }
}

function isCover(request: Request): boolean {
  return request.url().includes(NEXT_COVER);
}

test.describe("the reader in Screenshot mode", { tag: "@native" }, () => {
  let coversAsked: string[] = [];

  test.beforeEach(async ({ page }) => {
    coversAsked = [];
    page.on("request", (request) => {
      if (isCover(request)) {
        coversAsked = [...coversAsked, request.url()];
      }
    });
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.screenshotMode",
        JSON.stringify({ activity: { kind: "on" } }),
      );
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
    });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
  });

  test("names no real series or book in its bars", async ({ page }) => {
    await expect(page.getByRole("slider", { name: "Page" })).toBeVisible();

    await expectNoRealName(page);
  });

  test("names no real series or book in the More sheet", async ({ page }) => {
    await page.getByRole("button", { name: "More", exact: true }).click();

    await expect(
      page.getByRole("dialog").or(page.getByRole("menu")).first(),
    ).toBeVisible();
    await expectNoRealName(page);
  });

  test("names no real book in Jump to a book", async ({ page }) => {
    await page
      .getByRole("button", { name: /Jump to a book/ })
      .first()
      .click();

    await expect(page.getByText(/ · 3 books$/).first()).toBeVisible();
    await expectNoRealName(page);
  });

  test("names no real book and shows no cover on Up next", async ({ page }) => {
    await page.keyboard.press("End");
    await expect(
      page.getByRole("img", {
        name: `Page ${String(PAGE_COUNT)}`,
        exact: true,
      }),
    ).toBeVisible();

    await page.keyboard.press("ArrowRight");

    await expect(
      page.getByRole("heading", { level: 2, name: /finished$/ }),
    ).toBeVisible();
    await expectNoRealName(page);
    expect(coversAsked).toEqual([]);
  });

  test("names no real series or book with the bars hidden", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Hide the controls" }).click();

    await expect(
      page.getByRole("button", { name: "Show the controls" }),
    ).toBeAttached();
    await expectNoRealName(page);
  });
});

const REAL_NEXT_TITLE = "Volume 4 · The Real Next Volume";

test.describe("Up next in Screenshot mode", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...BACKEND,
      openBook: () => ({
        ...readerBook(NOT_STARTED),
        kind: "volume",
        numbers: { first: 3, last: 3 },
        next: {
          ...NEXT_BOOK,
          title: REAL_NEXT_TITLE,
          kind: "volume",
          numbers: { first: 4, last: 4 },
        },
      }),
    },
  });

  test("names the next book the same way everywhere and shows no real volume number", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.screenshotMode",
        JSON.stringify({ activity: { kind: "on" } }),
      );
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
    });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("End");
    await expect(
      page.getByRole("img", {
        name: `Page ${String(PAGE_COUNT)}`,
        exact: true,
      }),
    ).toBeVisible();

    await page.keyboard.press("ArrowRight");

    await expect(
      page.getByRole("heading", { level: 2, name: /finished$/ }),
    ).toBeVisible();
    const card = page.locator("[id$='-next-title']");
    const standIn = (await card.innerText()).trim();
    await expect(
      page.getByRole("link", { name: `Read ${standIn}`, exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByText(new RegExp(`again to start ${standIn}(, Esc .*)?$`))
        .filter({ visible: true }),
    ).toBeVisible();
    const words = await wordsOnScreen(page);
    expect(words).not.toMatch(/Volume|Chapter/);
    expect(words).not.toContain(REAL_NEXT_TITLE);
  });
});

test.describe(
  "the reader's problem screens in Screenshot mode",
  { tag: "@native" },
  () => {
    test.describe("a damaged book", () => {
      test.use({
        backend: {
          ...BACKEND,
          openBook: () => ({
            ...readerBook(NOT_STARTED),
            damage: {
              promisedPages: PAGE_COUNT + 6,
              cause: "archiveEndsEarly",
            },
          }),
        },
      });

      test("names no real series or book", async ({ page }) => {
        await turnOn(page, { activity: { kind: "on" } });
        await page.goto(`/read/${BOOK_ID}`);

        await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
        await expectNoRealName(page);
      });
    });

    test.describe("a file Omnileaf can't open", () => {
      test.use({ backend: failingWith("bookTypeUnsupported", PLACE) });

      test("names no real series, book or file", async ({ page }) => {
        await turnOn(page, { activity: { kind: "on" } });
        await page.goto(`/read/${BOOK_ID}`);

        await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
        await expect(page.getByText(/\.cbr is a CBR file/)).toBeVisible();
        await expectNoRealName(page);
      });
    });

    test.describe("a book that couldn't be opened", () => {
      test.use({ backend: failingWith("bookUnreadable", PLACE) });

      test("names no real series or book", async ({ page }) => {
        await turnOn(page, { activity: { kind: "on" } });
        await page.goto(`/read/${BOOK_ID}`);

        await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
        await expectNoRealName(page);
      });
    });

    test.describe("a book the library doesn't hold", () => {
      test.use({ backend: failingWith("bookNotFound", null) });

      test("names no real series or book", async ({ page }) => {
        await turnOn(page, { activity: { kind: "on" } });
        await page.goto(`/read/${BOOK_ID}`);

        await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
        await expectNoRealName(page);
      });
    });

    test.describe("a page that won't show", () => {
      test("names no real series or book", async ({ page }) => {
        await turnOn(page, ON_WITH_PAGES_SHOWN);
        await page.route(fakeProtocolRoute("omni"), (route) => route.abort());
        await page.goto(`/read/${BOOK_ID}`);

        await expect(
          page.getByText("This page couldn’t be shown."),
        ).toBeVisible();
        await expectNoRealName(page);
      });
    });
  },
);
