import type { Locator, Page, Request } from "@playwright/test";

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
  pressControl,
  PREVIOUS_BOOK,
  openLongStrip,
  readerBook,
  servePages,
  tallStripBackend,
  READER_MORE,
} from "./reader-book.ts";
import { contrastUnder } from "./reader-paint.ts";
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
  kind: null,
  numbers: null,
  series: BOOK_SERIES_ID,
  seriesNumber: 1,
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
    ownTitle: null,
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

  test("names the open book by its place alone on the book line, as Jump to a book names it", async ({
    page,
  }) => {
    await expect(
      page.getByText("Book 2", { exact: true }).first(),
    ).toBeVisible();
    expect(await wordsOnScreen(page)).not.toMatch(/Series \d+ · Book/);

    await pressControl(
      page.getByRole("button", { name: /Jump to a book/ }).first(),
    );
    const current = page.locator("[aria-current='true']");

    await expect(current).toContainText(/^Book 2\b/);
  });

  test("names the next book on Up next by its place alone", async ({
    page,
  }) => {
    await page.keyboard.press("End");
    await expect(
      page.getByRole("img", {
        name: `Page ${String(PAGE_COUNT)}`,
        exact: true,
      }),
    ).toBeVisible();

    await page.keyboard.press("ArrowRight");

    await expect(
      page.getByRole("link", { name: "Read Book 3", exact: true }),
    ).toBeVisible();
  });

  test("keeps every real name out of the document's title", async ({
    page,
  }) => {
    await expect(page.getByRole("slider", { name: "Page" })).toBeVisible();

    const title = await page.title();

    for (const name of REAL_NAMES) {
      expect(title).not.toContain(name);
    }
  });

  test("names no real series or book in the More sheet", async ({ page }) => {
    const more = page.getByRole("button", { name: READER_MORE });
    const moreName = (await more.getAttribute("aria-label")) ?? "";
    for (const name of REAL_NAMES) {
      expect(moreName).not.toContain(name);
    }
    await pressControl(more);

    await expect(
      page.getByRole("dialog").or(page.getByRole("menu")).first(),
    ).toBeVisible();
    await expectNoRealName(page);
  });

  test("names no real book in Jump to a book", async ({ page }) => {
    await pressControl(
      page.getByRole("button", { name: /Jump to a book/ }).first(),
    );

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

        await expect(
          page.getByRole("heading", {
            level: 1,
            name: /^Part of .* is damaged$/u,
          }),
        ).toBeFocused();
        await expectNoRealName(page);
      });
    });

    test.describe("a file Omnileaf can't open", () => {
      test.use({ backend: failingWith("bookTypeUnsupported", PLACE) });

      test("names no real series, book or file", async ({ page }) => {
        await turnOn(page, { activity: { kind: "on" } });
        await page.goto(`/read/${BOOK_ID}`);

        await expect(
          page.getByRole("heading", {
            level: 1,
            name: "Omnileaf can’t open this file",
          }),
        ).toBeFocused();
        await expect(page.getByText(/^File 01 is a CBR file/u)).toBeVisible();
        await expectNoRealName(page);
      });
    });

    test.describe("a book that couldn't be opened", () => {
      test.use({ backend: failingWith("bookUnreadable", PLACE) });

      test("names no real series or book", async ({ page }) => {
        await turnOn(page, { activity: { kind: "on" } });
        await page.goto(`/read/${BOOK_ID}`);

        await expect(
          page.getByRole("heading", {
            level: 1,
            name: "This book couldn’t be opened",
          }),
        ).toBeFocused();
        await expectNoRealName(page);
      });
    });

    test.describe("a book the library doesn't hold", () => {
      test.use({ backend: failingWith("bookNotFound", null) });

      test("names no real series or book", async ({ page }) => {
        await turnOn(page, { activity: { kind: "on" } });
        await page.goto(`/read/${BOOK_ID}`);

        await expect(
          page.getByRole("heading", {
            level: 1,
            name: "This book isn’t in your library",
          }),
        ).toBeFocused();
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

const READER_BACKGROUNDS = ["black", "grey", "white"] as const;
const READABLE = 4.5;
const BLANK_PAGE_ONE = `Page 1 of ${String(PAGE_COUNT)}`;

async function withBackground(
  page: Page,
  background: (typeof READER_BACKGROUNDS)[number],
): Promise<void> {
  await page.addInitScript((value) => {
    localStorage.setItem("omnileaf.readerSettings.all", value);
  }, JSON.stringify({ background }));
}

async function readerGrey(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement("div");
    probe.className = "bg-reader-grey";
    document.body.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  });
}

async function fontWeightOf(words: Locator): Promise<string> {
  return words.evaluate((element) => getComputedStyle(element).fontWeight);
}

const BOARD_WEIGHT = { android: "500", other: "600" } as const;

function weightOn(platform: string | undefined): string {
  return platform === "android" ? BOARD_WEIGHT.android : BOARD_WEIGHT.other;
}

test.describe("a long strip in Screenshot mode", { tag: "@native" }, () => {
  test.use({ backend: tallStripBackend(BACKEND) });

  for (const background of READER_BACKGROUNDS) {
    test(`writes each page's number on its grey panel, readable on a ${background} reader`, async ({
      page,
    }) => {
      await turnOn(page, { activity: { kind: "on" } });
      await withBackground(page, background);
      await openLongStrip(page);

      const panel = page
        .locator("[data-strip]")
        .getByRole("img", { name: BLANK_PAGE_ONE, exact: true });
      const words = panel.getByText(BLANK_PAGE_ONE, { exact: true });
      await expect(words).toBeVisible();
      await expect(panel).toHaveCSS("background-color", await readerGrey(page));
      await words.scrollIntoViewIfNeeded();
      expect(await contrastUnder(words)).toBeGreaterThanOrEqual(READABLE);
    });
  }

  test("writes a page's number in a paged page's type", async ({
    page,
    platform,
  }) => {
    await turnOn(page, { activity: { kind: "on" } });
    await openLongStrip(page);

    const words = page
      .locator("[data-strip]")
      .getByText(BLANK_PAGE_ONE, { exact: true });

    expect(await fontWeightOf(words)).toBe(weightOn(platform));
  });
});

test.describe("a paged page in Screenshot mode", { tag: "@native" }, () => {
  test("writes its number at the board's weight on Android and as before elsewhere", async ({
    page,
    platform,
  }) => {
    await turnOn(page, { activity: { kind: "on" } });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);

    const words = page
      .getByRole("img", { name: "Page 1", exact: true })
      .getByText(BLANK_PAGE_ONE, { exact: true });
    await expect(words).toBeVisible();

    expect(await fontWeightOf(words)).toBe(weightOn(platform));
  });
});
