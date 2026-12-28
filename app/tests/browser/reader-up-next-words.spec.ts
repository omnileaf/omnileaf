import type { Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  BOOK_ID,
  NEXT_BOOK,
  NOT_STARTED,
  PAGE_COUNT,
  readerBook,
  servePages,
} from "./reader-book.ts";

type WireBook = Awaited<ReturnType<FakeBackend["openBook"]>>;
type Numbered = Pick<WireBook, "kind" | "numbers">;
type NextBook = NonNullable<WireBook["next"]>;

const NEXT_FILE = "Sample Series 04 v04";
const NEXT_OWN_TITLE = "The Lighthouse Keeper and the Long Winter";
const LONG_NEXT_TITLE = `Volume 4 · ${NEXT_OWN_TITLE}`;
const CHAPTER_FILE = "Sample Series 04 c149";
const CHAPTER_OWN_TITLE = "Low Tide";
const CHAPTER_TITLE = `Chapter 149 · ${CHAPTER_OWN_TITLE}`;

function backendOf(
  book: Numbered,
  next: Numbered & Pick<NextBook, "title" | "ownTitle">,
): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    openBook: (id) => ({
      ...readerBook(NOT_STARTED),
      ...book,
      id,
      next: { ...NEXT_BOOK, ...next },
    }),
  };
}

test.beforeEach(async ({ page }) => {
  await servePages(page);
});

async function turnPastTheEnd(page: Page, book: string): Promise<void> {
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: book }),
  ).toBeAttached();
  await page.keyboard.press("End");
  await expect(
    page.getByRole("img", { name: `Page ${String(PAGE_COUNT)}`, exact: true }),
  ).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("heading", { level: 2, name: `${book} finished` }),
  ).toBeVisible();
}

function againLine(page: Page, words: string) {
  return page
    .getByText(
      new RegExp(
        `^(Turn the page again to start ${words}|Press .* again to start ${words}, Esc .*)$`,
      ),
    )
    .filter({ visible: true });
}

test.describe("at the end of a volume", { tag: "@native" }, () => {
  test.use({
    backend: backendOf(
      { kind: "volume", numbers: { first: 3, last: 3 } },
      {
        title: NEXT_FILE,
        ownTitle: NEXT_OWN_TITLE,
        kind: "volume",
        numbers: { first: 4, last: 4 },
      },
    ),
  });

  test("offers to read the next volume by its number, with its title in the card", async ({
    page,
  }) => {
    await turnPastTheEnd(page, "Volume 3");

    const read = page.getByRole("link", { name: "Read Volume 4", exact: true });
    await expect(read).toBeVisible();
    await expect(read).toHaveAccessibleDescription(LONG_NEXT_TITLE);
    await expect(againLine(page, "Volume 4")).toBeVisible();
    await expect(
      page.getByText(LONG_NEXT_TITLE, { exact: true }),
    ).toBeVisible();
  });
});

test.describe("at the end of a chapter", { tag: "@native" }, () => {
  test.use({
    backend: backendOf(
      { kind: "chapter", numbers: { first: 148, last: 148 } },
      {
        title: CHAPTER_FILE,
        ownTitle: CHAPTER_OWN_TITLE,
        kind: "chapter",
        numbers: { first: 149, last: 149 },
      },
    ),
  });

  test("offers to read the next chapter by its number", async ({ page }) => {
    await turnPastTheEnd(page, "Chapter 148");

    await expect(
      page.getByRole("link", { name: "Read Chapter 149", exact: true }),
    ).toBeVisible();
    await expect(againLine(page, "Chapter 149")).toBeVisible();
    await expect(page.getByText(CHAPTER_TITLE, { exact: true })).toBeVisible();
  });
});

test.describe("when the next book has no number", { tag: "@native" }, () => {
  test.use({
    backend: backendOf(
      { kind: "volume", numbers: { first: 3, last: 3 } },
      { title: "Summer Short", ownTitle: null, kind: "special", numbers: null },
    ),
  });

  test("keeps its title in the button and the line under it", async ({
    page,
  }) => {
    await turnPastTheEnd(page, "Volume 3");

    const read = page.getByRole("link", {
      name: "Read Summer Short",
      exact: true,
    });
    await expect(read).toBeVisible();
    await expect(read).not.toHaveAccessibleDescription(/\S/);
    await expect(againLine(page, "Summer Short")).toBeVisible();
  });
});
