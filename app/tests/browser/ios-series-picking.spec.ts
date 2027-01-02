import type { Locator, Page } from "@playwright/test";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  selectByLongPress,
  settle,
  test,
  tokenColour,
} from "./fixtures.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const PAGE_EDGE = 16;
const SIDEWAYS_IPHONES = [
  { width: 667, height: 375 },
  { width: 852, height: 393 },
] as const;
const EVERY_ACTION = ["Mark read", "Mark unread", "Bookmark", "Delete"];
const NATIVE_TARGET_PX = 44;
const MARK_FAILED = "Couldn’t mark those books. Try again.";

let shelf = new SectionShelf([]);
let failsToMark = false;
let bookmarked: string[] = [];
let removed: Parameters<FakeBackend["removeFromLibrary"]>[0][] = [];

test.beforeEach(({ platform }) => {
  test.skip(platform !== "ios", "the iPhone's own picking");
  shelf = new SectionShelf(volumes(1, 2, 3));
  failsToMark = false;
  bookmarked = [];
  removed = [];
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    markBooksUndoable: (books, mark) => {
      if (failsToMark) {
        throw new CommandFailure({
          code: "internal",
          message: "something went wrong inside the app",
        });
      }
      return shelf.backend().markBooksUndoable(books, mark);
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

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Volumes" });
}

function pickBox(page: Page, name: string): Locator {
  return covers(page).getByRole("checkbox", { name, exact: true });
}

function bar(page: Page): Locator {
  return page.locator("[data-picking-bar]");
}

function count(page: Page): Locator {
  return bar(page).getByRole("heading", { level: 2 });
}

function actions(page: Page): Locator {
  return page.getByRole("group", { name: "Selected books" });
}

function navigation(page: Page): Locator {
  return page.getByRole("navigation", { name: "Main" });
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
  await expect(covers(page).getByRole("listitem")).toHaveCount(3);
}

async function holdFirstCover(page: Page): Promise<void> {
  await openSeries(page);
  await selectByLongPress(page, covers(page).getByRole("listitem").first());
  await settle(bar(page));
  await settle(actions(page));
}

async function expectPickingOver(page: Page): Promise<void> {
  await expect(bar(page)).toHaveCount(0);
  await expect(covers(page).getByRole("checkbox")).toHaveCount(0);
  await expect(navigation(page)).toBeVisible();
}

test.describe(
  "choosing a series' covers on an iPhone",
  { tag: "@native" },
  () => {
    test("puts Select all, the count and Done at the top, in the page's margins", async ({
      page,
    }) => {
      await holdFirstCover(page);

      const buttons = bar(page).getByRole("button");
      await expect(buttons).toHaveText(["Select all", "Done"]);
      await expect(count(page)).toHaveText("1 selected");
      await expect(page.locator("[data-back-link]")).toBeHidden();
      const screen = page.viewportSize();
      const all = await boxOf(buttons.first());
      const done = await boxOf(buttons.last());
      expect(all.x).toBe(PAGE_EDGE);
      expect(done.x + done.width).toBe((screen?.width ?? 0) - PAGE_EDGE);
      expect((await boxOf(bar(page))).y).toBe(0);
      await expect(buttons.last()).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-button-primary"),
      );
    });

    test("spreads four actions over one bar in the tab bar's place, only Delete in red", async ({
      page,
    }) => {
      await openSeries(page);
      const tabs = await boxOf(navigation(page));
      await selectByLongPress(page, covers(page).getByRole("listitem").first());

      await expect(navigation(page)).toBeHidden();
      const buttons = actions(page).getByRole("button");
      await expect(buttons).toHaveCount(EVERY_ACTION.length);
      for (const [index, name] of EVERY_ACTION.entries()) {
        await expect(buttons.nth(index)).toHaveAccessibleName(name);
      }
      const toolbar = await boxOf(actions(page));
      expect(toolbar.y).toBe(tabs.y);
      expect(toolbar.height).toBe(tabs.height);
      expect(toolbar.x).toBe(PAGE_EDGE);
      expect(toolbar.x + toolbar.width).toBe(
        (page.viewportSize()?.width ?? 0) - PAGE_EDGE,
      );
      await expect(buttons.first()).toHaveCSS(
        "color",
        await tokenColour(page, "--color-foreground"),
      );
      await expect(buttons.last()).toHaveCSS(
        "color",
        await tokenColour(page, "--color-danger"),
      );
    });

    test("moves the focus to the count once a cover is held", async ({
      page,
    }) => {
      await holdFirstCover(page);

      await expect(count(page)).toBeFocused();
      await expect(count(page)).toHaveAttribute("aria-live", "polite");
    });

    test("ticks a chosen cover with the library's green circle, without an outline round it", async ({
      page,
    }) => {
      await holdFirstCover(page);

      const mark = pickBox(page, "Volume 1").locator(
        '[data-slot="selection-mark"]',
      );
      await expect(mark).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-cover-accent"),
      );
      await expect(mark).toHaveCSS("border-top-width", "0px");
      const { width, height } = await boxOf(mark);
      expect(width).toBe(height);
      const corner = await mark.evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).borderTopLeftRadius),
      );
      expect(corner).toBeGreaterThanOrEqual(height / 2);
      await expect(mark.locator("..")).toHaveCSS("outline-width", "0px");
    });

    for (const sideways of SIDEWAYS_IPHONES) {
      test(`keeps the bars and the choice when the phone is turned to ${String(sideways.width)} px wide and back`, async ({
        page,
      }) => {
        await holdFirstCover(page);
        await pickBox(page, "Volume 3").click();
        const phone = page.viewportSize();
        if (phone === null) {
          throw new Error("the page has no window size");
        }

        await page.setViewportSize(sideways);
        await expect(count(page)).toHaveText("2 selected");
        await expect(pickBox(page, "Volume 1")).toBeChecked();
        await expect(pickBox(page, "Volume 2")).not.toBeChecked();
        await expect(pickBox(page, "Volume 3")).toBeChecked();
        await page.setViewportSize(phone);

        await expect(count(page)).toHaveText("2 selected");
      });

      test(`gives every action room for a finger on a phone turned to ${String(sideways.width)} px wide`, async ({
        page,
      }) => {
        await holdFirstCover(page);

        await page.setViewportSize(sideways);
        await settle(actions(page));
        for (const name of EVERY_ACTION) {
          await expect(
            actions(page).getByRole("button", { name, exact: true }),
          ).toBeVisible();
        }

        const sides = await actions(page)
          .getByRole("button")
          .evaluateAll((buttons) =>
            buttons.flatMap((button) => {
              const { width, height } = button.getBoundingClientRect();
              const reach = getComputedStyle(button, "::before");
              return [
                Math.max(width, Number.parseFloat(reach.width) || 0),
                Math.max(height, Number.parseFloat(reach.height) || 0),
              ];
            }),
          );
        expect(sides.length).toBeGreaterThan(0);
        expect(Math.min(...sides)).toBeGreaterThanOrEqual(NATIVE_TARGET_PX);
      });
    }

    test("picks every cover with Select all and clears them with Deselect all", async ({
      page,
    }) => {
      await holdFirstCover(page);

      await bar(page).getByRole("button", { name: "Select all" }).click();
      await expect(count(page)).toHaveText("3 selected");
      await bar(page).getByRole("button", { name: "Deselect all" }).click();

      await expect(count(page)).toHaveText("0 selected");
      await expect(bar(page).getByRole("button")).toHaveText([
        "Select all",
        "Done",
      ]);
    });

    test("stays with its actions turned off once the last cover is unticked", async ({
      page,
    }) => {
      await holdFirstCover(page);

      await pickBox(page, "Volume 1").click();

      await expect(count(page)).toHaveText("0 selected");
      for (const action of await actions(page).getByRole("button").all()) {
        await expect(action).toBeDisabled();
      }
    });

    for (const ending of ["Done", "Escape"] as const) {
      test(`ends with ${ending} and puts the focus back on the held cover`, async ({
        page,
      }) => {
        await holdFirstCover(page);

        await (ending === "Done"
          ? bar(page).getByRole("button", { name: "Done" }).click()
          : page.keyboard.press("Escape"));

        await expectPickingOver(page);
        await expect(
          covers(page)
            .getByRole("listitem")
            .first()
            .locator("[data-pickable-link]"),
        ).toBeFocused();
      });
    }

    test("marks the chosen books read and ends", async ({ page }) => {
      await holdFirstCover(page);
      await pickBox(page, "Volume 2").click();

      await actions(page).getByRole("button", { name: "Mark read" }).click();

      await expectPickingOver(page);
      expect(shelf.marked).toEqual([
        { books: [shelf.idOf(0), shelf.idOf(1)], mark: "read" },
      ]);
    });

    test("bookmarks the chosen books and ends", async ({ page }) => {
      await holdFirstCover(page);

      await actions(page).getByRole("button", { name: "Bookmark" }).click();

      await expectPickingOver(page);
      expect(bookmarked).toEqual([shelf.idOf(0)]);
    });

    test("asks before it removes the chosen books and ends", async ({
      page,
    }) => {
      await holdFirstCover(page);
      await actions(page).getByRole("button", { name: "Delete" }).click();
      const question = page.getByRole("alertdialog");
      await expect(question).toBeVisible();
      expect(removed).toEqual([]);

      await settle(question);
      await question.getByRole("button", { name: "Remove" }).click();

      await expect(bar(page)).toHaveCount(0);
      expect(removed).toEqual([[{ kind: "book", id: shelf.idOf(0) }]]);
    });

    test("says in a notice that marking failed and keeps the choice", async ({
      page,
    }) => {
      failsToMark = true;
      await holdFirstCover(page);

      await actions(page).getByRole("button", { name: "Mark read" }).click();

      await expect(
        page
          .getByRole("region", { name: /^Notifications/u })
          .getByText(MARK_FAILED),
      ).toBeVisible();
      await expect(count(page)).toHaveText("1 selected");
    });
  },
);
