import type { Locator, Page } from "@playwright/test";

import type {
  LibraryCategory,
  MissingFolder,
  SeriesDetails,
  SeriesLabels,
} from "../../src/lib/ipc/bindings.ts";
import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  expectTheFailureSaidIn,
  expectTheNoticeToLapse,
  notices,
  refused,
} from "./failed-actions.ts";
import {
  CommandFailure,
  commandsAsked,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  test,
  viewportOf,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const CATEGORY = { id: "manga", name: "Manga" } as LibraryCategory;
const UNREAD = { state: "notStarted" } as const;
const DETAILS = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: { fromFile: [], edited: null },
  tags: { fromFile: [], edited: null },
  summary: { fromFile: null, edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} satisfies SeriesDetails;
const AWAY: MissingFolder = {
  folder: {
    id: "0190a3e4-0000-7000-8000-0000000000f1" as MissingFolder["folder"]["id"],
    kind: "linked",
    name: "Comics",
    location: "/storage/1A2B-3C4D/Comics",
    isAvailable: false,
  },
  problem: { kind: "driveDisconnected" },
  hiddenSeries: 0,
  isShownAnyway: true,
};

const reports = new ErrorReports();
let shelf = new FakeShelf([]);
let isBooksReadable = true;

function seriesBackend(overrides: Partial<FakeBackend>): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) => {
      if (!isBooksReadable) {
        throw new CommandFailure({
          code: "internal",
          message: "the books couldn't be read",
        });
      }
      return shelf.backend().seriesBooks(id, listing, after);
    },
    keepsDetailEdits: () => true,
    seriesDetails: () => DETAILS,
    seriesLabels: (): SeriesLabels => ({
      keepsLabels: true,
      categories: [{ category: CATEGORY, holding: 0 }],
      tags: [],
      suggestedTags: [],
    }),
    offerInterfaceErrorReport: reports.offer,
    ...overrides,
  };
}

test.beforeEach(() => {
  reports.clear();
  isBooksReadable = true;
  shelf = new FakeShelf([UNREAD, UNREAD, UNREAD]);
});

function isWide(page: Page): boolean {
  return viewportOf(page).width >= EXPANDED_MIN_WIDTH;
}

function seriesMenuButton(page: Page): Locator {
  return page.getByRole("button", {
    name: `More for ${SERIES_TITLE}`,
    exact: true,
  });
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
}

async function askForEditor(page: Page): Promise<void> {
  await openSeries(page);
  if (isWide(page)) {
    await page
      .getByRole("region", { name: "Details" })
      .getByRole("button", { name: "Edit details" })
      .click();
  } else {
    await seriesMenuButton(page).click();
    await page.getByRole("menuitem", { name: "Edit details…" }).click();
  }
}

function editor(page: Page): Locator {
  return isWide(page)
    ? page.getByRole("dialog", { name: "Edit details" })
    : page.getByRole("main");
}

test.describe("saving details that the core refuses", () => {
  test.use({ backend: seriesBackend({ editSeriesDetailsUndoable: refused }) });

  test("says the details weren't saved, keeps the editor open and offers no error dialog", async ({
    page,
  }) => {
    await askForEditor(page);
    const shown = editor(page);
    const title = shown.getByRole("textbox", { name: "Title" });
    await title.fill("The Harbour Gate");

    await shown.getByRole("button", { name: "Save" }).click();

    if (isWide(page)) {
      await expectTheFailureSaidIn(
        page,
        shown,
        "Couldn’t save the details. Try again.",
        reports,
      );
    } else {
      await expectOnlyTheFailureNotice(
        page,
        "Couldn’t save the details. Try again.",
        reports,
      );
    }
    await expect(title).toHaveValue("The Harbour Gate");
    await expect(shown.getByRole("button", { name: "Save" })).toBeEnabled();
  });
});

test.describe(
  "saving details that the core refuses, on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: seriesBackend({ editSeriesDetailsUndoable: refused }),
    });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android shows one notice at a time");
      await page.clock.install();
    });

    test("lets the warning that the details weren't saved go by itself", async ({
      page,
    }) => {
      await askForEditor(page);
      const shown = editor(page);
      await shown.getByRole("textbox", { name: "Title" }).fill("The Gate");

      await shown.getByRole("button", { name: "Save" }).click();

      await expectTheNoticeToLapse(
        page,
        "Couldn’t save the details. Try again.",
      );
    });
  },
);

test.describe("opening details the core can't read", () => {
  test.use({ backend: seriesBackend({ seriesDetails: refused }) });

  test("says the details couldn't be opened, in one notice and no error dialog", async ({
    page,
  }) => {
    await askForEditor(page);

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t open the details. Try again.",
      reports,
    );
  });
});

test.describe("changing labels that the core refuses", () => {
  test.use({ backend: seriesBackend({ labelSeries: refused }) });

  test("says the categories and tags weren't changed inside the editor, and no error dialog", async ({
    page,
  }) => {
    test.skip(isWide(page), "a wide desktop page has no series bar");
    await openSeries(page);
    await seriesMenuButton(page).click();
    await page.getByRole("menuitem", { name: "Categories and tags…" }).click();
    const sheet = page.getByRole("dialog", { name: "Categories and tags" });
    await sheet.getByRole("checkbox", { name: CATEGORY.name }).click();

    await sheet.getByRole("button", { name: "Done" }).click();

    await expectTheFailureSaidIn(
      page,
      sheet,
      "Couldn’t change the categories and tags. Try again.",
      reports,
    );
  });
});

test.describe("labels the core can't read", () => {
  test.use({
    backend: seriesBackend({
      seriesLabels: (ids) => {
        if (ids.length === 0) {
          return {
            keepsLabels: true,
            categories: [],
            tags: [],
            suggestedTags: [],
          };
        }
        return refused();
      },
    }),
  });

  test("says the categories and tags couldn't be changed and closes the sheet", async ({
    page,
  }) => {
    test.skip(isWide(page), "a wide desktop page has no series bar");
    await openSeries(page);
    await seriesMenuButton(page).click();

    await page.getByRole("menuitem", { name: "Categories and tags…" }).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t change the categories and tags",
      reports,
    );
    await expect(
      page.getByRole("dialog", { name: "Categories and tags" }),
    ).toHaveCount(0);
  });
});

test.describe("marking every book when the books can't be read", () => {
  test.use({ backend: seriesBackend({}) });

  test("says the books couldn't be marked, in one notice and no error dialog", async ({
    page,
  }) => {
    test.skip(isWide(page), "a wide desktop page has no series bar");
    await openSeries(page);
    await expect(page.getByRole("list", { name: "Books" })).toBeVisible();
    isBooksReadable = false;
    await seriesMenuButton(page).click();

    await page.getByRole("menuitem", { name: "Mark every book read" }).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t mark those books. Try again.",
      reports,
    );
  });
});

test.describe(
  "a series whose folder can't be checked again on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: seriesBackend({
        seriesOverview: async (id) => ({
          ...(await shelf.backend().seriesOverview(id)),
          connection: { kind: "notConnected" },
        }),
        seriesMissingFolder: () => AWAY,
        rescanLibraryFolder: refused,
      }),
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Not connected card");
    });

    test("says the folder couldn't be checked, in one notice that goes by itself and no error dialog", async ({
      page,
    }) => {
      await page.clock.install();
      await openSeries(page);

      await page.getByRole("button", { name: "Check again" }).click();

      await expectOnlyTheFailureNotice(
        page,
        "Couldn’t check the folder. Try again.",
        reports,
      );
      await expectTheNoticeToLapse(
        page,
        "Couldn’t check the folder. Try again.",
      );
    });
  },
);

test.describe("saved details whose Undo the core refuses", () => {
  const undoIds: number[] = [];

  test.beforeEach(() => {
    undoIds.length = 0;
  });

  test.use({
    backend: seriesBackend({
      editSeriesDetailsUndoable: () => 1,
      undoLibraryChange: (id) => {
        undoIds.push(id);
        return undoIds.length === 1 ? refused() : "restored";
      },
    }),
  });

  test("offers to retry the same Undo when the core refuses it", async ({
    page,
  }) => {
    await askForEditor(page);
    const shown = editor(page);
    await shown
      .getByRole("textbox", { name: "Title" })
      .fill("The Harbour Gate");
    await shown.getByRole("button", { name: "Save" }).click();

    await page
      .getByRole("region", { name: /^Notifications/u })
      .getByRole("button", { name: "Undo" })
      .click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t undo. Try again.",
      reports,
    );
    await notices(page).getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => undoIds).toEqual([1, 1]);
  });
});

test.describe("a series with no books, when the core can't rescan", () => {
  test.use({
    backend: {
      ...new FakeShelf([]).backend(),
      rescanLibraryFolders: refused,
      offerInterfaceErrorReport: reports.offer,
    },
  });

  test("says the library couldn't be rescanned, in one notice and no error dialog", async ({
    page,
  }) => {
    await openSeries(page);

    await page.getByRole("button", { name: "Rescan the folder" }).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t rescan your library. Try again.",
      reports,
    );
  });
});

test.describe("a series with no books, when the scan reports folder outcomes", () => {
  const unreachable = {
    id: AWAY.folder.id,
    name: "Comics",
    outcome: { kind: "unreachable" },
  } as const;
  const read = {
    id: "0190a3e4-0000-7000-8000-0000000000f2",
    name: "Volumes",
    outcome: { kind: "foundEmpty" },
  } as const;

  for (const { name, outcomes, fails } of [
    {
      name: "every folder is unreachable",
      outcomes: [unreachable, { ...unreachable, id: read.id }],
      fails: true,
    },
    {
      name: "one folder is reached",
      outcomes: [unreachable, read],
      fails: false,
    },
    { name: "all folders are reached", outcomes: [read], fails: false },
  ]) {
    test.describe(name, () => {
      let called: boolean;
      test.use({
        backend: {
          ...new FakeShelf([]).backend(),
          rescanLibraryFolders: () => {
            called = true;
            return outcomes;
          },
          offerInterfaceErrorReport: reports.offer,
        },
      });

      test("checks the rescan result from the empty series", async ({
        page,
      }) => {
        called = false;
        await openSeries(page);

        await page.getByRole("button", { name: "Rescan the folder" }).click();

        await expect.poll(() => called).toBe(true);
        const failure = "Couldn’t rescan your library. Try again.";
        if (fails) {
          await expectOnlyTheFailureNotice(page, failure, reports);
        } else {
          await expect
            .poll(async () => (await commandsAsked(page)).unanswered)
            .toBe(0);
          await expect(notices(page).filter({ hasText: failure })).toHaveCount(
            0,
          );
          expect(reports.offered).toEqual([]);
        }
      });
    });
  }
});

test.describe(
  "a partly connected series on an Android phone, when finding its folder fails",
  { tag: "@native" },
  () => {
    test.use({
      backend: seriesBackend({
        seriesOverview: async (id) => ({
          ...(await shelf.backend().seriesOverview(id)),
          connection: { kind: "partlyConnected", booksNotConnected: 2 },
        }),
        seriesMissingFolder: () => AWAY,
        relocateLibraryFolder: refused,
      }),
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Not connected card");
    });

    test("says the folder couldn't be used, in one notice that goes by itself and no error dialog", async ({
      page,
    }) => {
      await page.clock.install();
      await openSeries(page);

      await page.getByRole("button", { name: "Find the folder" }).click();

      await expectOnlyTheFailureNotice(
        page,
        "Couldn’t use that folder. Try again.",
        reports,
      );
      await expectTheNoticeToLapse(
        page,
        "Couldn’t use that folder. Try again.",
      );
    });
  },
);

test.describe("removing books that the core refuses to remove", () => {
  test.use({
    backend: seriesBackend({
      previewRemoval: (targets) => ({
        books: targets.length,
        files: targets.length,
        folders: 1,
      }),
      removeFromLibrary: refused,
    }),
  });

  test("says the books couldn't be removed, in one notice and no error dialog", async ({
    page,
  }) => {
    await openSeries(page);
    const first = page.getByRole("checkbox", {
      name: `Select ${shelf.titleOf(0)}`,
    });
    const more = page.getByRole("button", {
      name: `More for ${shelf.titleOf(0)}`,
    });
    await expect(first.or(more).first()).toBeVisible();
    if (await first.isVisible()) {
      await first.click();
    } else {
      await more.click();
      await panelAtRest(page);
      await page
        .getByRole("dialog", { name: shelf.titleOf(0) })
        .getByRole("button", { name: "Select", exact: true })
        .or(page.getByRole("menuitem", { name: "Select", exact: true }))
        .click();
    }
    await page
      .getByRole("group", { name: "Selected books" })
      .getByRole("button", { name: "Delete" })
      .click();
    const dialog = page.getByRole("alertdialog", {
      name: "Remove from your library?",
    });

    await dialog.getByRole("button", { name: "Remove" }).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t remove it. Try again.",
      reports,
    );
  });
});
