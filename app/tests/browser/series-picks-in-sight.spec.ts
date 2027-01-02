import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  EXPANDED_MIN_WIDTH,
  selectByLongPress,
  test,
  viewportOf,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  chapters,
  SectionShelf,
  type ShelvedBook,
} from "./series-sections-shelf.ts";
import { BOOKS_PER_PAGE, FakeShelf, SERIES_ID } from "./series-shelf.ts";
import { showChoices } from "./show-row-fit.ts";

const HIDINGS = ["a search", "the Show filter"] as const;
const LONG_SERIES = BOOKS_PER_PAGE + 20;
const FIRST_COVERS: readonly ShelvedBook[] = [
  {
    kind: "volume",
    numbers: { first: 1, last: 1 },
    reading: { state: "read" },
  },
  { kind: "volume", numbers: { first: 2, last: 2 } },
  { kind: "volume", numbers: { first: 3, last: 3 } },
];

type Hiding = (typeof HIDINGS)[number];
type RemovalTargets = Parameters<FakeBackend["removeFromLibrary"]>[0];

let rows = new FakeShelf([]);
let tiles = new SectionShelf([]);
let holdsCovers = false;
let marked: { readonly books: string[]; readonly mark: string }[] = [];
let bookmarked: string[] = [];
let removed: RemovalTargets[] = [];

function backend(): FakeBackend {
  return holdsCovers ? tiles.backend() : rows.backend();
}

test.beforeEach(() => {
  rows = new FakeShelf([
    { state: "read" },
    { state: "notStarted" },
    { state: "notStarted" },
  ]);
  tiles = new SectionShelf([...FIRST_COVERS, ...chapters(99)]);
  marked = [];
  bookmarked = [];
  removed = [];
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      backend().seriesBooks(id, listing, after),
    markBooksUndoable: (books, mark) => {
      marked = [...marked, { books: [...books], mark }];
      return backend().markBooksUndoable(books, mark);
    },
    bookmarkPages: (book) => {
      bookmarked = [...bookmarked, book];
      return null;
    },
    previewRemoval: (targets) => ({
      books: targets.length,
      files: targets.length,
      folders: 1,
    }),
    removeFromLibrary: (targets) => {
      removed = [...removed, [...targets]];
      return { removedSeries: 0, removedBooks: targets.length, files: [] };
    },
  },
});

function selectedBooks(page: Page): Locator {
  return page.getByRole("group", { name: "Selected books" });
}

function action(page: Page, name: string): Locator {
  return selectedBooks(page).getByRole("button", { name, exact: true });
}

function pickedCount(page: Page, count: number): Locator {
  const books = `${String(count)} ${count === 1 ? "book" : "books"}`;
  return selectedBooks(page)
    .getByText(books, { exact: true })
    .or(
      page.getByRole("heading", {
        level: 2,
        name: `${String(count)} selected`,
        exact: true,
      }),
    )
    .filter({ visible: true });
}

function shown(page: Page, name: "All" | "Unread" | "Bookmarked"): Locator {
  return showChoices(page).getByRole("radio", { name, exact: true });
}

function searchField(page: Page): Locator {
  return page.getByRole("searchbox", { name: "Find a book" });
}

async function lookFor(page: Page, words: string): Promise<void> {
  const reveal = page.getByRole("button", { name: "Find a book" });
  await expect(reveal.or(searchField(page)).first()).toBeVisible();
  if (!(await searchField(page).isVisible())) {
    await reveal.click();
  }
  await searchField(page).fill(words);
}

async function removePicked(page: Page): Promise<void> {
  await action(page, "Delete").click();
  const question = page.getByRole("alertdialog", {
    name: "Remove from your library?",
  });
  await expect(question).toContainText("1 book leaves your library.");
  await question.getByRole("button", { name: "Remove" }).click();
  await expect(question).toBeHidden();
}

test.describe("picked book rows", { tag: "@native" }, () => {
  test.beforeEach(() => {
    holdsCovers = false;
  });

  function rowBox(page: Page, index: number): Locator {
    return page.getByRole("checkbox", {
      name: `Select ${rows.titleOf(index)}`,
    });
  }

  async function pickRows(page: Page, ...indexes: number[]): Promise<void> {
    await page.goto(`/series/${SERIES_ID}`);
    const [first, ...others] = indexes;
    if (first === undefined) {
      return;
    }
    if (viewportOf(page).width >= EXPANDED_MIN_WIDTH) {
      await rowBox(page, first).check();
    } else {
      await page
        .getByRole("button", { name: `More for ${rows.titleOf(first)}` })
        .click();
      await panelAtRest(page);
      await page
        .getByRole("dialog", { name: rows.titleOf(first) })
        .getByRole("button", { name: "Select", exact: true })
        .or(page.getByRole("menuitem", { name: "Select", exact: true }))
        .click();
    }
    for (const index of others) {
      await rowBox(page, index).check();
    }
    await expect(pickedCount(page, indexes.length)).toBeVisible();
  }

  async function hideFirst(page: Page, by: Hiding): Promise<void> {
    await (by === "a search"
      ? lookFor(page, "v02")
      : shown(page, "Unread").click());
    await expect(rowBox(page, 0)).toHaveCount(0);
    await expect(rowBox(page, 1)).toBeVisible();
  }

  async function showEvery(page: Page, hiddenBy: Hiding): Promise<void> {
    await (hiddenBy === "a search"
      ? searchField(page).fill("")
      : shown(page, "All").click());
    await expect(rowBox(page, 0)).toBeVisible();
  }

  for (const hiding of HIDINGS) {
    test(`leave the count while ${hiding} hides them and come back with it`, async ({
      page,
    }) => {
      await pickRows(page, 0, 1);

      await hideFirst(page, hiding);
      await expect(pickedCount(page, 1)).toBeVisible();

      await showEvery(page, hiding);
      await expect(pickedCount(page, 2)).toBeVisible();
      await expect(rowBox(page, 0)).toBeChecked();
      await expect(rowBox(page, 1)).toBeChecked();
    });

    test(`cannot be acted on while ${hiding} hides every one, and picking goes on`, async ({
      page,
    }) => {
      await pickRows(page, 0);

      await hideFirst(page, hiding);

      await expect(pickedCount(page, 0)).toBeVisible();
      for (const name of ["Mark read", "Mark unread", "Bookmark", "Delete"]) {
        await expect(action(page, name)).toBeDisabled();
      }

      await showEvery(page, hiding);
      await expect(rowBox(page, 0)).toBeChecked();
      await expect(action(page, "Mark read")).toBeEnabled();
    });

    test(`are left out of Mark read while ${hiding} hides them`, async ({
      page,
    }) => {
      await pickRows(page, 0, 1);
      await hideFirst(page, hiding);

      await action(page, "Mark read").click();

      await expect(selectedBooks(page)).toHaveCount(0);
      expect(marked).toEqual([{ books: [rows.idOf(1)], mark: "read" }]);
    });

    test(`are left out of Bookmark while ${hiding} hides them`, async ({
      page,
    }) => {
      await pickRows(page, 0, 1);
      await hideFirst(page, hiding);

      await action(page, "Bookmark").click();

      await expect(selectedBooks(page)).toHaveCount(0);
      expect(bookmarked).toEqual([rows.idOf(1)]);
    });

    test(`are left out of Delete while ${hiding} hides them`, async ({
      page,
    }) => {
      await pickRows(page, 0, 1);
      await hideFirst(page, hiding);

      await removePicked(page);

      expect(removed).toEqual([[{ kind: "book", id: rows.idOf(1) }]]);
    });
  }

  test("take part one search after another, and all together once it is cleared", async ({
    page,
  }) => {
    await pickRows(page, 0, 2);

    await lookFor(page, "v02");
    await expect(rowBox(page, 1)).toBeVisible();
    await expect(rowBox(page, 0)).toHaveCount(0);
    await expect(pickedCount(page, 0)).toBeVisible();
    await expect(action(page, "Delete")).toBeDisabled();

    await lookFor(page, "v03");
    await expect(rowBox(page, 2)).toBeChecked();
    await expect(pickedCount(page, 1)).toBeVisible();

    await lookFor(page, "");
    await expect(pickedCount(page, 2)).toBeVisible();
    await lookFor(page, "v03");
    await expect(rowBox(page, 0)).toHaveCount(0);
    await removePicked(page);
    expect(removed).toEqual([[{ kind: "book", id: rows.idOf(2) }]]);
  });

  test("stay picked while Deselect all clears those a search lists on an iPhone", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "an iPhone has Deselect all");
    await pickRows(page, 0, 2);
    await lookFor(page, "v03");
    await expect(pickedCount(page, 1)).toBeVisible();

    await page.getByRole("button", { name: "Deselect all" }).click();
    await expect(pickedCount(page, 0)).toBeVisible();
    await lookFor(page, "");

    await expect(pickedCount(page, 1)).toBeVisible();
    await expect(rowBox(page, 0)).toBeChecked();
    await expect(rowBox(page, 2)).not.toBeChecked();
  });

  test("untick the box over the table while none is listed", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width < EXPANDED_MIN_WIDTH,
      "only the table has a box for every book",
    );
    await pickRows(page, 0);
    const everyBook = page.getByRole("checkbox", { name: "Select all" });
    await expect(everyBook).toHaveAttribute("aria-checked", "mixed");

    await hideFirst(page, "the Show filter");

    await expect(everyBook).toHaveAttribute("aria-checked", "false");
  });

  test("are all counted once another order puts one far down the list", async ({
    page,
  }) => {
    rows = new FakeShelf(
      Array.from({ length: LONG_SERIES }, () => ({ state: "notStarted" })),
    );
    await pickRows(page, 0, 1);

    await page.getByRole("button", { name: /^Sort: / }).click();
    await page.getByRole("menuitemradio", { name: "Newest first" }).click();
    await expect(rowBox(page, 0)).toHaveCount(0);

    await expect(pickedCount(page, 2)).toBeVisible();
  });
});

test.describe("picked covers", { tag: "@native" }, () => {
  test.beforeEach(({ page, platform }) => {
    test.skip(
      platform === undefined && viewportOf(page).width < EXPANDED_MIN_WIDTH,
      "narrower windows list books in rows",
    );
    holdsCovers = true;
  });

  function covers(page: Page): Locator {
    return page.getByRole("list", { name: "Volumes" });
  }

  function coverBox(page: Page, volume: number): Locator {
    return covers(page).getByRole("checkbox", {
      name: `Volume ${String(volume)}`,
      exact: true,
    });
  }

  async function pickCovers(page: Page, ...picked: number[]): Promise<void> {
    await page.goto(`/series/${SERIES_ID}`);
    await covers(page).scrollIntoViewIfNeeded();
    await expect(covers(page).getByRole("listitem")).toHaveCount(3);
    const [first, ...others] = picked;
    if (first === undefined) {
      return;
    }
    await selectByLongPress(
      page,
      covers(page)
        .getByRole("listitem")
        .nth(first - 1),
    );
    for (const volume of others) {
      await coverBox(page, volume).click();
    }
    await expect(pickedCount(page, picked.length)).toBeVisible();
  }

  async function showOnly(page: Page, name: "All" | "Unread"): Promise<void> {
    await page.getByRole("button", { name: "Sort and filter" }).click();
    const sheet = page.getByRole("dialog", { name: "Sort and filter" });
    const choice = sheet.getByRole("radio", { name, exact: true });
    await panelAtRest(page);
    await choice.click();
    await expect(choice).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  }

  async function hideFirst(page: Page, by: Hiding): Promise<void> {
    await (by === "a search" ? lookFor(page, "2") : showOnly(page, "Unread"));
    await expect(coverBox(page, 1)).toHaveCount(0);
    await expect(coverBox(page, 2)).toHaveCount(1);
  }

  async function showEvery(page: Page, hiddenBy: Hiding): Promise<void> {
    await (hiddenBy === "a search"
      ? searchField(page).fill("")
      : showOnly(page, "All"));
    await expect(coverBox(page, 1)).toHaveCount(1);
  }

  function skipUnlessOffered(hiding: Hiding, platform: string | undefined) {
    test.skip(
      hiding === "the Show filter" && platform !== "android",
      "only an Android phone filters covers",
    );
  }

  test("take part one search after another, and all together once it is cleared", async ({
    page,
  }) => {
    await pickCovers(page, 1, 3);

    await lookFor(page, "2");
    await expect(coverBox(page, 2)).toHaveCount(1);
    await expect(coverBox(page, 1)).toHaveCount(0);
    await expect(pickedCount(page, 0)).toBeVisible();
    await expect(action(page, "Mark read")).toBeDisabled();

    await lookFor(page, "3");
    await expect(coverBox(page, 3)).toBeChecked();
    await expect(pickedCount(page, 1)).toBeVisible();

    await lookFor(page, "");
    await expect(pickedCount(page, 2)).toBeVisible();
    await lookFor(page, "3");
    await expect(coverBox(page, 1)).toHaveCount(0);
    await removePicked(page);
    expect(removed).toEqual([[{ kind: "book", id: tiles.idOf(2) }]]);
  });

  test("stay picked while Deselect all clears those a search lists on an iPhone", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "an iPhone has Deselect all");
    await pickCovers(page, 1, 3);
    await lookFor(page, "3");
    await expect(pickedCount(page, 1)).toBeVisible();

    await page.getByRole("button", { name: "Deselect all" }).click();
    await expect(pickedCount(page, 0)).toBeVisible();
    await lookFor(page, "");

    await expect(pickedCount(page, 1)).toBeVisible();
    await expect(coverBox(page, 1)).toBeChecked();
    await expect(coverBox(page, 3)).not.toBeChecked();
  });

  for (const hiding of HIDINGS) {
    test(`leave the count while ${hiding} hides them and come back with it`, async ({
      page,
      platform,
    }) => {
      skipUnlessOffered(hiding, platform);
      await pickCovers(page, 1, 2);

      await hideFirst(page, hiding);
      await expect(pickedCount(page, 1)).toBeVisible();

      await showEvery(page, hiding);
      await expect(pickedCount(page, 2)).toBeVisible();
      await expect(coverBox(page, 1)).toBeChecked();
      await expect(coverBox(page, 2)).toBeChecked();
    });

    test(`cannot be acted on while ${hiding} hides every one, and picking goes on`, async ({
      page,
      platform,
    }) => {
      skipUnlessOffered(hiding, platform);
      await pickCovers(page, 1);

      await hideFirst(page, hiding);

      await expect(pickedCount(page, 0)).toBeVisible();
      for (const name of ["Mark read", "Mark unread", "Bookmark", "Delete"]) {
        await expect(action(page, name)).toBeDisabled();
      }

      await showEvery(page, hiding);
      await expect(coverBox(page, 1)).toBeChecked();
      await expect(action(page, "Mark read")).toBeEnabled();
    });

    test(`are left out of Mark read while ${hiding} hides them`, async ({
      page,
      platform,
    }) => {
      skipUnlessOffered(hiding, platform);
      await pickCovers(page, 1, 2);
      await hideFirst(page, hiding);

      await action(page, "Mark read").click();

      await expect(selectedBooks(page)).toHaveCount(0);
      expect(marked).toEqual([{ books: [tiles.idOf(1)], mark: "read" }]);
    });

    test(`are left out of Bookmark while ${hiding} hides them`, async ({
      page,
      platform,
    }) => {
      skipUnlessOffered(hiding, platform);
      await pickCovers(page, 1, 2);
      await hideFirst(page, hiding);

      await action(page, "Bookmark").click();

      await expect(selectedBooks(page)).toHaveCount(0);
      expect(bookmarked).toEqual([tiles.idOf(1)]);
    });

    test(`are left out of Delete while ${hiding} hides them`, async ({
      page,
      platform,
    }) => {
      skipUnlessOffered(hiding, platform);
      await pickCovers(page, 1, 2);
      await hideFirst(page, hiding);

      await removePicked(page);

      expect(removed).toEqual([[{ kind: "book", id: tiles.idOf(1) }]]);
    });
  }
});
