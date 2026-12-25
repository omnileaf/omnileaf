import type { Locator, Page } from "@playwright/test";

import type {
  LibraryCategory,
  LibraryListing,
  LibrarySection,
} from "../../src/lib/ipc/bindings.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import { ErrorReports, expectOnlyTheFailureNotice } from "./failed-actions.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  selectByLongPress,
  test,
} from "./fixtures.ts";
import {
  pagedSeries,
  sampleSeries,
  SERIES_PER_PAGE,
  type WireSeries,
} from "./series-catalog.ts";

const LIBRARY = sampleSeries(120);
const AWAY = LIBRARY[70]?.id;
const SHELF_NAME = "Shelf";
const CATEGORIES = [
  { id: "shelf", name: SHELF_NAME },
  { id: "borrowed", name: "Borrowed" },
] as LibraryCategory[];
const ON_SHELF = 90;
const READ_FROM = 65;
const UNREAD_ONLY: LibraryListing = {
  ...NEW_LIBRARY_LISTING,
  filter: { ...NEW_LIBRARY_LISTING.filter, unread: "only" },
};
const REACHED_WITHIN_MS = 20_000;

interface IdsAsked {
  readonly section: unknown;
  readonly filter: unknown;
}

let catalog: WireSeries[] = [];
let listing: LibraryListing = NEW_LIBRARY_LISTING;
let marked: string[] = [];
let markedBack: string[] = [];
let idsAsked: IdsAsked[] = [];
let answer: () => Promise<void> = () => Promise.resolve();
const reports = new ErrorReports();

function listedIn(
  section: { readonly kind: LibrarySection["kind"] },
  { unread }: LibraryListing["filter"],
): WireSeries[] {
  return catalog
    .slice(0, section.kind === "category" ? ON_SHELF : catalog.length)
    .filter(({ unreadCount }) => unread !== "only" || unreadCount > 0);
}

function pageOf(
  section: { readonly kind: LibrarySection["kind"] },
  after: string | null,
  asked: LibraryListing,
) {
  return pagedSeries(() => listedIn(section, asked.filter))(after, asked);
}

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  libraryListing: () => listing,
  libraryCategories: () => CATEGORIES,
  librarySeries: (after, asked) => pageOf({ kind: "all" }, after, asked),
  librarySeriesCount: (filter) => listedIn({ kind: "all" }, filter).length,
  categorySeries: (_, after, asked) =>
    pageOf({ kind: "category" }, after, asked),
  categorySeriesCount: (_, filter) =>
    listedIn({ kind: "category" }, filter).length,
  librarySeriesIds: async (section, filter) => {
    idsAsked.push({ section, filter });
    await answer();
    return listedIn(section, filter)
      .filter(({ isConnected }) => isConnected)
      .map(({ id }) => id);
  },
  markSeriesRead: (series) => {
    marked = [...series];
    return [...series];
  },
  markBooks: (books) => {
    markedBack = [...books];
    return null;
  },
  seriesLabels: () => ({
    keepsLabels: true,
    categories: [],
    tags: [],
    suggestedTags: [],
  }),
  previewRemoval: (targets) => ({
    books: targets.length,
    files: targets.length,
    folders: 1,
  }),
  offerInterfaceErrorReport: reports.offer,
};

test.use({ backend: BACKEND });

test.beforeEach(() => {
  catalog = [...LIBRARY];
  listing = NEW_LIBRARY_LISTING;
  marked = [];
  markedBack = [];
  idsAsked = [];
  answer = () => Promise.resolve();
  reports.clear();
});

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

function choice(page: Page, index: number): Locator {
  return seriesList(page).getByRole("checkbox", {
    name: LIBRARY[index]?.title ?? "",
  });
}

function selectedCount(page: Page, count: number): Locator {
  return page.getByText(`${String(count)} selected`, { exact: true }).first();
}

function selectAll(page: Page): Locator {
  return page.getByRole("button", { name: /^Select all/ });
}

function invert(page: Page): Locator {
  return page.getByRole("button", { name: "Invert the selection" });
}

function idsOf(series: readonly WireSeries[]): string[] {
  return series.map(({ id }) => id);
}

async function startSelecting(page: Page): Promise<void> {
  const first = seriesList(page).getByRole("listitem").first();
  if (test.info().project.use.hasTouch === true) {
    await selectByLongPress(page, first);
  } else {
    await first
      .getByRole("link")
      .first()
      .click({ modifiers: ["ControlOrMeta"] });
  }
  await expect(selectedCount(page, 1)).toBeVisible();
}

async function openSelecting(page: Page): Promise<void> {
  await page.goto("/");
  await startSelecting(page);
}

async function scrollToTheEnd(page: Page, last: Locator): Promise<void> {
  await expect
    .poll(
      async () => {
        await page.getByRole("main").evaluate((main) => {
          main.scrollTo(0, main.scrollHeight);
        });
        return last.count();
      },
      { timeout: REACHED_WITHIN_MS },
    )
    .toBe(1);
}

/** Holds each answer back until it is let go. */
function holdAnswers(): () => void {
  const held = Promise.withResolvers<undefined>();
  answer = () => held.promise;
  return () => {
    held.resolve(undefined);
  };
}

test.describe("selecting a whole tab", { tag: "@native" }, () => {
  test("picks every series with Select all before the rest has loaded, and shows the last row picked", async ({
    page,
  }) => {
    await openSelecting(page);
    expect(idsAsked).toEqual([]);

    await selectAll(page).click();

    await expect(selectedCount(page, LIBRARY.length)).toBeVisible();
    await expect(choice(page, LIBRARY.length - 1)).toHaveCount(0);
    await scrollToTheEnd(page, choice(page, LIBRARY.length - 1));
    await expect(choice(page, LIBRARY.length - 1)).toBeChecked();
    expect(idsAsked).toEqual([
      { section: { kind: "all" }, filter: NEW_LIBRARY_LISTING.filter },
    ]);
  });

  test("marks every series read, loaded or not, and undoes all of it", async ({
    page,
  }) => {
    await openSelecting(page);
    await selectAll(page).click();
    await expect(selectedCount(page, LIBRARY.length)).toBeVisible();

    await page.getByRole("button", { name: "Mark as read" }).click();
    await expect(page.getByText("120 series marked as read")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();

    expect(marked.toSorted()).toEqual(idsOf(LIBRARY));
    await expect.poll(() => markedBack.toSorted()).toEqual(idsOf(LIBRARY));
  });

  test("turns the whole tab around after two are picked", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "only Android's bar offers Invert");
    await openSelecting(page);
    await choice(page, 1).click();
    await expect(selectedCount(page, 2)).toBeVisible();

    await invert(page).click();

    await expect(selectedCount(page, LIBRARY.length - 2)).toBeVisible();
    await expect(choice(page, 0)).not.toBeChecked();
    await expect(choice(page, 1)).not.toBeChecked();
    await expect(choice(page, 2)).toBeChecked();
    await scrollToTheEnd(page, choice(page, LIBRARY.length - 1));
    await expect(choice(page, LIBRARY.length - 1)).toBeChecked();
  });

  test("picks only what the open tab lists through its filter", async ({
    page,
  }) => {
    listing = UNREAD_ONLY;
    catalog = LIBRARY.map((series, index) => ({
      ...series,
      unreadCount: index < READ_FROM ? 1 : 0,
    }));
    await page.goto("/");
    await page.getByRole("tab", { name: SHELF_NAME }).click();
    await expect(
      page.getByRole("tab", { name: SHELF_NAME, selected: true }),
    ).toBeVisible();
    await startSelecting(page);

    await selectAll(page).click();

    await expect(selectedCount(page, READ_FROM)).toBeVisible();
    expect(READ_FROM).toBeGreaterThan(SERIES_PER_PAGE);
    expect(idsAsked).toEqual([
      {
        section: { kind: "category", id: "shelf" },
        filter: UNREAD_ONLY.filter,
      },
    ]);
  });

  test("never picks a series that is not connected", async ({ page }) => {
    catalog = LIBRARY.map((series) => ({
      ...series,
      isConnected: series.id !== AWAY,
    }));
    await openSelecting(page);

    await selectAll(page).click();
    await expect(selectedCount(page, LIBRARY.length - 1)).toBeVisible();
    await page.getByRole("button", { name: "Mark as read" }).click();

    await expect.poll(() => marked.length).toBe(LIBRARY.length - 1);
    expect(marked).not.toContain(AWAY);
  });

  test("drops an answer that arrives after selecting has ended", async ({
    page,
  }) => {
    const letGo = holdAnswers();
    await openSelecting(page);
    await selectAll(page).click();
    await expect.poll(() => idsAsked.length).toBe(1);

    await page
      .getByRole("button", { name: /^(Cancel selecting|Done)$/ })
      .first()
      .click();
    await expect(seriesList(page).getByRole("checkbox")).toHaveCount(0);
    letGo();
    await framesPassed(page);
    await startSelecting(page);

    await expect(choice(page, 1)).not.toBeChecked();
    await expect(selectedCount(page, 1)).toBeVisible();
  });

  test("keeps the picks and says so when the list cannot be read", async ({
    page,
  }) => {
    answer = () => {
      throw new CommandFailure({
        code: "internal",
        message: "the catalog couldn't be read",
      });
    };
    await openSelecting(page);

    await selectAll(page).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t load your library. Try again later.",
      reports,
    );
    await expect(selectedCount(page, 1)).toBeVisible();
    await expect(choice(page, 0)).toBeChecked();
    await expect(choice(page, 1)).not.toBeChecked();
  });
});

test("picks every series of the tab with Ctrl A", async ({ page }) => {
  test.skip(
    test.info().project.use.hasTouch === true,
    "a keyboard and pointer",
  );
  await openSelecting(page);

  await page.keyboard.press("ControlOrMeta+A");

  await expect(selectedCount(page, LIBRARY.length)).toBeVisible();
  await scrollToTheEnd(page, choice(page, LIBRARY.length - 1));
  await expect(choice(page, LIBRARY.length - 1)).toBeChecked();
});

test.describe("with a dialog open over the picked series", () => {
  test.skip(({ hasTouch }) => hasTouch, "a keyboard and pointer");

  test("selects the text of the tag field with Ctrl A, not the tab", async ({
    page,
  }) => {
    await openSelecting(page);
    await page.getByRole("button", { name: "Tags", exact: true }).click();
    const field = page.getByRole("textbox", { name: "Add a tag" });
    await field.fill("harbour");

    await field.press("ControlOrMeta+A");
    await framesPassed(page);

    expect(
      await field.evaluate((input: HTMLInputElement) => [
        input.selectionStart,
        input.selectionEnd,
      ]),
    ).toEqual([0, "harbour".length]);
    expect(idsAsked).toEqual([]);
    await expect(selectedCount(page, 1)).toBeVisible();
  });

  test("keeps the picks when Ctrl A is pressed over Remove", async ({
    page,
  }) => {
    await openSelecting(page);
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Remove from your library?",
    });
    await expect(dialog).toBeVisible();

    await page.keyboard.press("ControlOrMeta+A");
    await framesPassed(page);

    expect(idsAsked).toEqual([]);
    await expect(dialog).toBeVisible();
    await expect(selectedCount(page, 1)).toBeVisible();
  });
});
