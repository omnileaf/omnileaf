import type { Locator, Page } from "@playwright/test";

import type { LibraryTag, TouchFeedback } from "../../src/lib/ipc/bindings.ts";

import { holdOnABusyPage } from "./busy-hold.ts";
import { refused } from "./failed-actions.ts";
import { commandsAsked, type FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
  NOT_STARTED,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  tapForTheControls,
  withBookmarkReceipts,
} from "./reader-book.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const TAGS: readonly LibraryTag[] = [{ name: "Seinen", seriesCount: 1 }];

const played: TouchFeedback[] = [];
let playing: Promise<void> | undefined;
let isRefusing: boolean;

function playTouchFeedback(feedback: TouchFeedback): Promise<void> {
  played.push(feedback);
  return playing ?? Promise.resolve();
}

function saves<Answer>(answer: Answer): Answer {
  return isRefusing ? refused() : answer;
}

test.beforeEach(() => {
  played.length = 0;
  playing = undefined;
  isRefusing = false;
});

async function everythingAnswered(page: Page): Promise<void> {
  await expect.poll(async () => (await commandsAsked(page)).unanswered).toBe(0);
}

function notices(page: Page): Locator {
  return page.getByRole("region", { name: /^Notifications/ });
}

const writes: number[][] = [];
const held = new Map<number, PromiseWithResolvers<null>>();

function hold(page: number): PromiseWithResolvers<null> {
  const save = Promise.withResolvers<null>();
  held.set(page, save);
  return save;
}

function bookmarking(kept: readonly number[] = []): FakeBackend {
  return withBookmarkReceipts({
    ...readerBackend(DEFAULT_BACKEND),
    openBook: () => ({
      ...readerBook(NOT_STARTED),
      bookmarkedPages: [...kept],
    }),
    bookmarkPages: async (_book, pages) => {
      writes.push(pages);
      const [first = -1] = pages;
      await held.get(first)?.promise;
      return saves(null);
    },
    playTouchFeedback,
  });
}

function bookmark(page: Page): Locator {
  return page
    .locator("main > header")
    .getByRole("button", { name: "Bookmark this page" });
}

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
}

async function turnTo(
  page: Page,
  key: "ArrowLeft" | "ArrowRight",
  number: number,
): Promise<void> {
  await page.keyboard.press(key);
  await expect(
    page.getByRole("img", { name: `Page ${String(number)}`, exact: true }),
  ).toBeVisible();
  await tapForTheControls(page);
}

test.describe("touch response to a bookmark", { tag: "@native" }, () => {
  test.use({ backend: bookmarking() });

  test.beforeEach(({ platform }) => {
    test.skip(platform === undefined, "a phone's reader");
    writes.length = 0;
    held.clear();
  });

  test("answers a save and a retry once, and a refused save not at all", async ({
    page,
  }) => {
    await openBook(page);
    isRefusing = true;
    await pressControl(bookmark(page), "tap");
    const retry = notices(page).getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    await everythingAnswered(page);
    expect(played).toEqual([]);

    isRefusing = false;
    await retry.tap();
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
    await everythingAnswered(page);

    expect(played).toEqual(["toggleOn"]);
  });

  test("answers a removal and its Undo once each", async ({ page }) => {
    await openBook(page);
    await pressControl(bookmark(page), "tap");
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");

    await pressControl(bookmark(page), "tap");
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "false");
    await notices(page).getByRole("button", { name: "Undo" }).tap();
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
    await everythingAnswered(page);

    expect(played).toEqual(["toggleOn", "toggleOff", "toggleOn"]);
  });

  test("stays quiet for a keyboard", async ({ page }) => {
    await openBook(page);
    await bookmark(page).press("Enter");

    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
    await everythingAnswered(page);
    expect(played).toEqual([]);
  });

  test("bookmarks the next page while the first save is still open, and answers each once", async ({
    page,
  }) => {
    const first = hold(0);
    await openBook(page);
    await pressControl(bookmark(page), "tap");
    await expect(bookmark(page)).toHaveAttribute("aria-disabled", "true");
    expect(played).toEqual([]);

    await turnTo(page, "ArrowRight", 2);
    await expect(bookmark(page)).not.toHaveAttribute("aria-disabled", "true");
    await pressControl(bookmark(page), "tap");
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
    expect(writes).toEqual([[0], [1]]);
    await expect.poll(() => played).toEqual(["toggleOn"]);

    first.resolve(null);
    await everythingAnswered(page);
    await expect.poll(() => played).toEqual(["toggleOn", "toggleOn"]);
    await turnTo(page, "ArrowLeft", 1);
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
  });

  test("answers only the page that saved when the first save fails later", async ({
    page,
  }) => {
    const first = hold(0);
    await openBook(page);
    await pressControl(bookmark(page), "tap");
    await turnTo(page, "ArrowRight", 2);
    await pressControl(bookmark(page), "tap");
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");

    isRefusing = true;
    first.resolve(null);
    await expect(
      notices(page).getByText("Couldn’t change the bookmark on page 1"),
    ).toBeVisible();
    await everythingAnswered(page);

    expect(played).toEqual(["toggleOn"]);
  });

  test("ignores a second tap on a page whose save is open", async ({
    page,
  }) => {
    const first = hold(0);
    await openBook(page);
    await pressControl(bookmark(page), "tap");
    await bookmark(page).dispatchEvent("click");
    first.resolve(null);
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
    await everythingAnswered(page);

    expect(writes).toEqual([[0]]);
    expect(played).toEqual(["toggleOn"]);
  });

  test("stays quiet when the save finishes after leaving the book", async ({
    page,
  }) => {
    const first = hold(0);
    await openBook(page);
    await pressControl(bookmark(page), "tap");
    await pressControl(
      page.getByRole("main").getByRole("link", {
        name: `Back to ${BOOK_SERIES_TITLE}`,
        exact: true,
      }),
      "tap",
    );
    await expect(page).toHaveURL(/\/series\//u);
    first.resolve(null);
    await everythingAnswered(page);

    expect(played).toEqual([]);
  });

  test("does not wait for the phone to finish a response", async ({ page }) => {
    playing = new Promise(() => undefined);
    await openBook(page);
    await pressControl(bookmark(page), "tap");
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
    await turnTo(page, "ArrowRight", 2);
    await pressControl(bookmark(page), "tap");

    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
    expect(played).toEqual(["toggleOn", "toggleOn"]);
  });
});

test.describe("a touch screen on a desktop system", () => {
  test.use({ backend: bookmarking() });

  test("asks for no response", async ({ page, platform, hasTouch }) => {
    test.skip(platform !== undefined || !hasTouch, "a desktop's touch screen");
    await openBook(page);
    await pressControl(bookmark(page), "tap");

    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
    await everythingAnswered(page);
    expect(played).toEqual([]);
  });
});

test.describe("touch response to selecting", { tag: "@native" }, () => {
  const series = sampleSeries(3);
  const listing = pagedSeries(() => series);
  let listed: Promise<void> | undefined;

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: async (after, chosen) => {
        await listed;
        return listing(after, chosen);
      },
      librarySeriesCount: () => series.length,
      playTouchFeedback,
    },
  });

  test.beforeEach(({ platform }) => {
    test.skip(platform === undefined, "a phone's library");
    listed = undefined;
  });

  test("answers entering selection once and picking more not at all", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "More for the library" }).tap();
    await page.getByRole("menuitem", { name: "Select series" }).tap();
    const checks = page
      .getByRole("list", { name: "Series" })
      .getByRole("checkbox");
    await checks.first().tap();
    await checks.nth(1).tap();
    await expect(checks.nth(1)).toHaveAttribute("aria-checked", "true");
    await everythingAnswered(page);

    expect(played).toEqual(["selection"]);
  });

  test("answers a hold the page was too busy to time once", async ({
    page,
  }) => {
    await page.goto("/");
    const list = page.getByRole("list", { name: "Series" });

    await holdOnABusyPage(list.getByRole("link").first(), { heldMs: 700 });
    await expect(list.getByRole("checkbox").first()).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await everythingAnswered(page);

    expect(played).toEqual(["selection"]);
  });

  test("keeps taking taps while a response is held open", async ({ page }) => {
    playing = new Promise(() => undefined);
    await page.goto("/");
    await page.getByRole("button", { name: "More for the library" }).tap();
    await page.getByRole("menuitem", { name: "Select series" }).tap();
    const first = page
      .getByRole("list", { name: "Series" })
      .getByRole("checkbox")
      .first();
    await first.tap();

    await expect(first).toHaveAttribute("aria-checked", "true");
    expect(played).toEqual(["selection"]);
  });
});

test.describe("touch response to saving an edit", { tag: "@native" }, () => {
  let tags = TAGS;

  test.use({
    backend: {
      ...new FakeShelf([{ state: "notStarted" }]).backend(),
      seriesLabels: () => ({
        keepsLabels: true,
        categories: [],
        tags: [],
        suggestedTags: [],
      }),
      labelSeries: () => saves(null),
      libraryTags: () => [...tags],
      renameLibraryTagUndoable: (_tag, to) => {
        const undo = saves(1);
        tags = [{ name: to, seriesCount: 1 }];
        return undo;
      },
      playTouchFeedback,
    },
  });

  test.beforeEach(({ platform }) => {
    test.skip(platform === undefined, "a phone's editor");
    tags = TAGS;
  });

  test("answers changed labels once they save, and an unchanged or refused save not at all", async ({
    page,
  }) => {
    await page.goto(`/series/${SERIES_ID}`);
    const edit = page
      .getByRole("region", { name: "About this series" })
      .getByRole("button", { name: /^Tags( for .+)?$/ });
    const editor = page.getByRole("dialog", { name: "Categories and tags" });
    const done = editor.getByRole("button", { name: "Done" });

    await edit.tap();
    await done.tap();
    await expect(editor).toBeHidden();
    await everythingAnswered(page);
    expect(played).toEqual([]);

    await edit.tap();
    await editor.getByRole("textbox", { name: "Add a tag" }).fill("Sample tag");
    isRefusing = true;
    await done.tap();
    await expect(
      editor.getByText("Couldn’t change the categories and tags. Try again."),
    ).toBeVisible();
    expect(played).toEqual([]);

    isRefusing = false;
    await done.tap();
    await expect(editor).toBeHidden();
    await everythingAnswered(page);
    expect(played).toEqual(["confirm"]);
  });

  test("answers a renamed tag once it saves, and a refused rename not at all", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "the row's Rename button");
    await page.goto("/settings/library/tags");
    await page.getByRole("button", { name: "Rename Seinen" }).tap();
    const dialog = page.getByRole("dialog");
    await settle(dialog);
    await dialog.getByRole("textbox").fill("Sample tag");
    isRefusing = true;
    await dialog.getByRole("button", { name: "Rename", exact: true }).tap();
    await expect(dialog.getByRole("alert")).toBeVisible();
    expect(played).toEqual([]);

    isRefusing = false;
    await dialog.getByRole("button", { name: "Rename", exact: true }).tap();
    await expect(dialog).toBeHidden();
    await everythingAnswered(page);
    expect(played).toEqual(["confirm"]);
  });
});
