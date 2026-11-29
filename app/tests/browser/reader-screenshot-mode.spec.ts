import type { Page, Request } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  BOOK_ID,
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
const REAL_NAMES = [
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
  PREVIOUS_BOOK.title,
  NEXT_BOOK.title,
];

function shelfBook(index: number, title: string, id: string): WireBook {
  return {
    id: id as WireBook["id"],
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

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  openBook: () => {
    const book = readerBook(NOT_STARTED);
    return {
      ...book,
      next: { ...NEXT_BOOK, cover: NEXT_COVER },
    } as ReturnType<typeof readerBook>;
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

    await expect(page.getByRole("dialog")).toBeVisible();
    await expectNoRealName(page);
  });

  test("names no real book in Jump to a book", async ({ page }) => {
    await page
      .getByRole("button", { name: /Jump to a book/ })
      .first()
      .click();

    await expect(
      page.getByRole("dialog").getByRole("listitem").first(),
    ).toBeVisible();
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
