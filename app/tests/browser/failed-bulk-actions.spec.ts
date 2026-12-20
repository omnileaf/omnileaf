import type { Locator, Page } from "@playwright/test";

import type {
  LibraryCategory,
  Platform,
  SeriesLabels,
} from "../../src/lib/ipc/bindings.ts";
import {
  ErrorReports,
  expectOnlyTheFailureNotice as expectOnlyTheFailure,
  expectTheFailureSaidIn,
  expectTheNoticeToLapse,
  expectTheNoticeToStay,
  notices,
  refused,
} from "./failed-actions.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  selectByLongPress,
  test,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const HELD_MS = 800;
const LIBRARY = sampleSeries(4);
const CATEGORY = { id: "manga", name: "Manga" } as LibraryCategory;

let shelf = new SectionShelf([]);
const reports = new ErrorReports();

function markEveryBookRead(platform: Platform | undefined): string {
  return platform === "android" ? "Mark as read" : "Mark every book read";
}

function refusingWrites(): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
    seriesLabels: (): SeriesLabels => ({
      keepsLabels: true,
      categories: [{ category: CATEGORY, holding: 0 }],
      tags: [],
      suggestedTags: [],
    }),
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    markBooks: refused,
    markBooksUndoable: refused,
    markSeriesRead: refused,
    labelSeries: refused,
    offerInterfaceErrorReport: reports.offer,
  };
}

test.use({ backend: refusingWrites() });

test.beforeEach(() => {
  shelf = new SectionShelf(volumes(1, 2, 3));
  reports.clear();
});

async function expectOnlyTheFailureNotice(
  page: Page,
  failure: string,
): Promise<void> {
  await expectOnlyTheFailure(page, failure, reports);
}

async function pickFirstCover(page: Page): Promise<Locator> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
  const covers = page.getByRole("list", { name: "Volumes" });
  await expect(covers.getByRole("listitem")).toHaveCount(3);
  await selectByLongPress(page, covers.getByRole("listitem").first());
  return page.getByRole("group", { name: "Selected books" });
}

async function selectSecondSeries(page: Page): Promise<void> {
  await page.goto("/");
  const list = page.getByRole("list", { name: "Series" });
  const second = list.getByRole("listitem").nth(1);
  await expect(second).toBeVisible();
  const touch = { pointerType: "touch", pointerId: 3, isPrimary: true };
  await second.getByRole("link").first().dispatchEvent("pointerdown", touch);
  await page.waitForTimeout(HELD_MS);
  const picked = list.getByRole("checkbox", { name: LIBRARY[1]?.title ?? "" });
  await picked.dispatchEvent("pointerup", touch);
  await picked.dispatchEvent("click", { detail: 1 });
  await expect(picked).toBeChecked();
}

function selectedSeries(page: Page): Locator {
  return page.getByRole("group", { name: "Selected series" });
}

test.describe(
  "a write refused while acting on picked items on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's contextual bar");
    });

    for (const action of ["Mark read", "Mark unread"]) {
      test(`says ${action} on picked covers failed, in one notice that goes by itself and no error dialog`, async ({
        page,
      }) => {
        const actions = await pickFirstCover(page);

        await actions.getByRole("button", { name: action }).tap();

        await expectOnlyTheFailureNotice(
          page,
          "Couldn’t mark those books. Try again.",
        );
        await expectTheNoticeToLapse(
          page,
          "Couldn’t mark those books. Try again.",
        );
      });
    }

    test("says marking the selected series read failed, in one notice that goes by itself and no error dialog", async ({
      page,
    }) => {
      await selectSecondSeries(page);
      await page.clock.install();

      await selectedSeries(page)
        .getByRole("button", { name: "Mark as read" })
        .tap();

      await expectOnlyTheFailureNotice(
        page,
        "Couldn’t mark the series as read",
      );
      await expectTheNoticeToLapse(
        page,
        "Couldn’t mark the series as read. Try again.",
      );
    });

    test("says adding the selected series to a category failed inside the editor, and no error dialog", async ({
      page,
    }) => {
      await selectSecondSeries(page);
      await selectedSeries(page)
        .getByRole("button", { name: "Categories" })
        .tap();
      const sheet = page.getByRole("dialog", { name: "Categories and tags" });
      await sheet.getByRole("checkbox", { name: CATEGORY.name }).tap();

      await sheet.getByRole("button", { name: "Done" }).tap();

      await expectTheFailureSaidIn(
        page,
        sheet,
        "Couldn’t change the categories and tags. Try again.",
        reports,
      );
    });
  },
);

test.describe(
  "an Undo of Mark every book whose write is refused, on a phone",
  { tag: "@native" },
  () => {
    const unread = { state: "notStarted" } as const;
    let marksAllowed = 0;
    let everyBook = new FakeShelf([]);

    test.use({
      backend: {
        ...refusingWrites(),
        seriesOverview: (id) => everyBook.backend().seriesOverview(id),
        seriesBooks: (id, listing, after) =>
          everyBook.backend().seriesBooks(id, listing, after),
        markBooks: (books, mark) => {
          if (marksAllowed === 0) {
            refused();
          }
          marksAllowed -= 1;
          return everyBook.backend().markBooks(books, mark);
        },
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform === undefined, "the phone's series menu");
      everyBook = new FakeShelf([unread, unread, unread]);
      marksAllowed = 1;
    });

    test("says the Undo failed, in a notice that stays and with no error dialog", async ({
      page,
      platform,
    }) => {
      await page.clock.install();
      await page.goto(`/series/${SERIES_ID}`);
      await expect(
        page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
        .first()
        .click();
      await page
        .getByRole("menuitem", { name: markEveryBookRead(platform) })
        .click();
      const marked = notices(page).filter({ hasText: "Marked 3 books read" });
      await expect(marked).toBeVisible();

      await marked.getByRole("button", { name: "Undo" }).click();

      await expect(
        notices(page)
          .filter({ hasText: "Couldn’t mark those books. Try again." })
          .first(),
      ).toBeVisible();
      await framesPassed(page);
      await expect(page.getByText("Something went wrong")).toHaveCount(0);
      expect(reports.offered).toEqual([]);
      await expectTheNoticeToStay(
        page,
        "Couldn’t mark those books. Try again.",
      );
    });
  },
);

test.describe(
  "Mark every book when the series' books can't be read, on a phone",
  { tag: "@native" },
  () => {
    const unread = { state: "notStarted" } as const;
    let refusesReads = false;
    let everyBook = new FakeShelf([]);

    test.use({
      backend: {
        ...refusingWrites(),
        seriesOverview: (id) => everyBook.backend().seriesOverview(id),
        seriesBooks: (id, listing, after) => {
          if (refusesReads) {
            refused();
          }
          return everyBook.backend().seriesBooks(id, listing, after);
        },
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform === undefined, "the phone's series menu");
      everyBook = new FakeShelf([unread, unread, unread]);
      refusesReads = false;
    });

    test("says marking failed, in a notice and with no error dialog", async ({
      page,
      platform,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);
      await expect(
        page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
      ).toBeVisible();
      await expect(page.getByText(everyBook.titleOf(2))).toBeVisible();
      refusesReads = true;

      await page
        .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
        .first()
        .click();
      await page
        .getByRole("menuitem", { name: markEveryBookRead(platform) })
        .click();

      await expect(
        notices(page).filter({
          hasText: "Couldn’t mark those books. Try again.",
        }),
      ).toBeVisible();
      await framesPassed(page);
      await expect(page.getByText("Something went wrong")).toHaveCount(0);
      expect(reports.offered).toEqual([]);
    });
  },
);
