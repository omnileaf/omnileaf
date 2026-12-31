import type { CDPSession, Locator, Page } from "@playwright/test";

import {
  CommandFailure,
  type FakeBackend,
  fakeProtocolRoute,
} from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  selectByLongPress,
  test,
  literalColour,
  tokenColour,
} from "./fixtures.ts";
import { holdScriptedAnimations } from "./held-animations.ts";
import { touch } from "./library-frames.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import { wordsInsetOf } from "./words-inset.ts";

const PICKED_COVER_GROUND =
  "color-mix(in oklab, var(--color-chip) 76%, transparent)";
const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const FINGER_ID = 1;
const WORDS_IN_FRAME = 8;
const LONGEST_PRESS_MS = 800;
const LATE_RELEASE_MS = 1_500;
const CLEARED_BOOKMARKS_RECEIPT = 210;
const MARK_FAILED = "Couldn’t mark those books. Try again.";

let shelf = new SectionShelf([]);
let bookmarked: { readonly books: string[]; readonly isBookmarked: boolean }[] =
  [];
let cleared: string[][] = [];
let restoredClears: number[] = [];
let removed: {
  readonly targets: Parameters<FakeBackend["removeFromLibrary"]>[0];
  readonly deleteFiles: boolean;
}[] = [];
let isFirstBookmarked = false;

test.beforeEach(() => {
  shelf = new SectionShelf(volumes(1, 2, 3));
  bookmarked = [];
  cleared = [];
  restoredClears = [];
  removed = [];
  isFirstBookmarked = false;
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: async (id, listing, after) => {
      const listed = await shelf.backend().seriesBooks(id, listing, after);
      return {
        ...listed,
        books: listed.books.map((book, index) =>
          index === 0 && isFirstBookmarked
            ? { ...book, isBookmarked: true }
            : book,
        ),
      };
    },
    markBooksUndoable: (books, mark) =>
      shelf.backend().markBooksUndoable(books, mark),
    bookmarkPages: (book, _pages, isBookmarked) => {
      bookmarked = [...bookmarked, { books: [book], isBookmarked }];
      return null;
    },
    clearBookmarksUndoable: (books) => {
      cleared = [...cleared, [...books]];
      return {
        cleared: books.map((book) => ({ book, pages: [0] })),
        undo: CLEARED_BOOKMARKS_RECEIPT,
      };
    },
    undoLibraryChange: (receipt) => {
      if (receipt !== CLEARED_BOOKMARKS_RECEIPT) {
        return shelf.backend().undoLibraryChange(receipt);
      }
      restoredClears.push(receipt);
      return "restored";
    },
    previewRemoval: (targets) => ({
      books: targets.length,
      files: targets.length,
      folders: 1,
    }),
    removeFromLibrary: (targets, deleteFiles) => {
      removed = [...removed, { targets: [...targets], deleteFiles }];
      return { removedSeries: 0, removedBooks: targets.length, files: [] };
    },
  },
});

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
  await expect(covers(page).getByRole("listitem")).toHaveCount(3);
}

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Volumes" });
}

function cover(page: Page, index: number): Locator {
  return covers(page).getByRole("listitem").nth(index);
}

function pickBox(page: Page, name: string): Locator {
  return covers(page).getByRole("checkbox", { name, exact: true });
}

function contextualBar(page: Page): Locator {
  return page.locator("[data-picking-bar]");
}

function pickedActions(page: Page): Locator {
  return page.getByRole("group", { name: "Selected books" });
}

function navigation(page: Page): Locator {
  return page.getByRole("navigation", { name: "Main" });
}

function coverLink(page: Page, index: number): Locator {
  return cover(page, index).getByRole("link").first();
}

function pickedCount(page: Page): Locator {
  return contextualBar(page).getByRole("heading", { level: 2 });
}

async function holdFirstCover(page: Page): Promise<void> {
  await openSeries(page);
  await selectByLongPress(page, cover(page, 0));
}

async function holdByFinger(page: Page, target: Locator): Promise<CDPSession> {
  const session = await page.context().newCDPSession(page);
  await target.evaluate((shown) => {
    shown.scrollIntoView({ block: "center" });
  });
  const box = await boxOf(target);
  const finger = {
    id: FINGER_ID,
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
  };
  await page.clock.install();
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [finger],
  });
  await page.clock.runFor(LONGEST_PRESS_MS);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  return session;
}

test.describe(
  "picking a series' covers on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's contextual bar");
    });

    test("shrinks a picked cover into its panel from its own size", async ({
      page,
    }) => {
      await holdScriptedAnimations(page);
      await openSeries(page);
      const art = cover(page, 0).locator(".aspect-cover");
      const { width: whole } = await boxOf(art);

      await selectByLongPress(page, cover(page, 0));
      await expect(
        cover(page, 0).getByRole("checkbox", { checked: true }),
      ).toBeAttached();

      expect((await boxOf(art)).width).toBeCloseTo(whole, 0);
      expect(
        await covers(page).evaluate((list) =>
          list
            .getAnimations({ subtree: true })
            .map(({ id }) => id)
            .filter((id) => id !== ""),
        ),
      ).toEqual(["cover-settles", "panel-fades-in"]);
    });

    test("puts close, the count and Select all in the contextual bar once a cover is held", async ({
      page,
    }) => {
      await holdFirstCover(page);

      const bar = contextualBar(page);
      await expect(bar.getByRole("button")).toHaveCount(2);
      await expect(bar.getByRole("button").first()).toHaveAccessibleName(
        "Clear the selection",
      );
      await expect(bar.getByRole("button").last()).toHaveText("Select all");
      await expect(
        bar.getByRole("heading", { level: 2, name: "1 selected" }),
      ).toBeVisible();
    });

    test("swaps the navigation bar for the docked Mark read, Mark unread, Bookmark and Delete", async ({
      page,
    }) => {
      await holdFirstCover(page);

      await expect(navigation(page)).toBeHidden();
      const actions = pickedActions(page).getByRole("button");
      const names = ["Mark read", "Mark unread", "Bookmark", "Delete"];
      await expect(actions).toHaveCount(names.length);
      for (const [index, name] of names.entries()) {
        await expect(actions.nth(index)).toHaveAccessibleName(name);
      }
      await expect(page.locator("kbd")).toHaveCount(0);
    });

    test("asks before removing the picked covers' books, leaving their files by default, and ends picking", async ({
      page,
    }) => {
      await holdFirstCover(page);
      await pickBox(page, "Volume 2").click();

      await pickedActions(page).getByRole("button", { name: "Delete" }).click();

      const dialog = page.getByRole("alertdialog", {
        name: "Remove from your library?",
      });
      await expect(dialog).toContainText("2 books leave your library.");
      await dialog.getByRole("button", { name: "Remove" }).click();
      await expect(dialog).toBeHidden();
      expect(removed).toEqual([
        {
          targets: [
            { kind: "book", id: shelf.idOf(0) },
            { kind: "book", id: shelf.idOf(1) },
          ],
          deleteFiles: false,
        },
      ]);
      await expect(
        page.getByText("2 books removed from your library"),
      ).toBeVisible();
      await expect(contextualBar(page)).toHaveCount(0);
    });

    test("bookmarks the picked books from the docked toolbar and ends picking", async ({
      page,
    }) => {
      await holdFirstCover(page);
      await pickBox(page, "Volume 2").click();

      await pickedActions(page)
        .getByRole("button", { name: "Bookmark" })
        .click();

      await expect(contextualBar(page)).toHaveCount(0);
      expect(bookmarked).toEqual([
        { books: [shelf.idOf(0)], isBookmarked: true },
        { books: [shelf.idOf(1)], isBookmarked: true },
      ]);
    });

    test("takes the picked books' bookmarks off with Undo once every one is bookmarked", async ({
      page,
    }) => {
      isFirstBookmarked = true;
      await holdFirstCover(page);

      await pickedActions(page)
        .getByRole("button", { name: "Remove bookmark" })
        .click();

      await expect(contextualBar(page)).toHaveCount(0);
      await expect.poll(() => cleared).toEqual([[shelf.idOf(0)]]);
      await page.getByRole("button", { name: "Undo" }).click();
      await expect
        .poll(() => restoredClears)
        .toEqual([CLEARED_BOOKMARKS_RECEIPT]);
      expect(bookmarked).toEqual([]);
    });

    test("frames the held cover in the accent, dimmed, with no check box on any cover", async ({
      page,
    }) => {
      await holdFirstCover(page);

      await expect(pickBox(page, "Volume 1")).toBeChecked();
      const accent = await tokenColour(page, "--native-color-cover-accent");
      const frameOf = (index: number) =>
        cover(page, index)
          .getByRole("checkbox")
          .evaluate(
            (tile) => getComputedStyle(tile, "::before").backgroundColor,
          );
      expect(await frameOf(0)).toBe(accent);
      expect(await frameOf(1)).not.toBe(accent);
      await expect(
        cover(page, 0).locator("[data-pickable-link] > span").first(),
      ).toHaveCSS(
        "background-color",
        await literalColour(page, PICKED_COVER_GROUND),
      );
      await expect(
        covers(page).locator('[data-slot="selection-mark"]'),
      ).toHaveCount(0);
    });

    test("starts the held cover's words 8px in from its frame", async ({
      page,
    }) => {
      await holdFirstCover(page);
      await expect(pickBox(page, "Volume 1")).toBeChecked();

      const held = await wordsInsetOf(
        cover(page, 0).getByText("Volume 1", { exact: true }),
      );
      const beside = await wordsInsetOf(
        cover(page, 1).getByText("Volume 2", { exact: true }),
      );

      expect(held.start).toBeCloseTo(WORDS_IN_FRAME, 0);
      expect(beside.start).toBeCloseTo(0, 0);
    });

    test("adds a second cover tapped while picking", async ({ page }) => {
      await holdFirstCover(page);

      await pickBox(page, "Volume 3").click();

      await expect(pickBox(page, "Volume 3")).toBeChecked();
      await expect(pickBox(page, "Volume 2")).not.toBeChecked();
      await expect(
        contextualBar(page).getByRole("heading", { name: "2 selected" }),
      ).toBeVisible();
    });

    test("keeps the held cover picked when the finger lifts long after the long press", async ({
      page,
    }) => {
      await openSeries(page);

      await selectByLongPress(page, cover(page, 0), LATE_RELEASE_MS);

      await expect(pickBox(page, "Volume 1")).toBeChecked();
      await pickBox(page, "Volume 1").click();
      await expect(pickBox(page, "Volume 1")).toHaveCount(0);
    });

    test("lets a keyboard toggle through after a long press whose release click never came", async ({
      page,
    }) => {
      await openSeries(page);
      await page.clock.install();
      const touch = { pointerType: "touch", pointerId: 3, isPrimary: true };
      await coverLink(page, 0).dispatchEvent("pointerdown", touch);
      await page.clock.runFor(LONGEST_PRESS_MS);
      await pickBox(page, "Volume 1").dispatchEvent("pointercancel", touch);
      await expect(pickBox(page, "Volume 1")).toBeChecked();

      await pickBox(page, "Volume 1").focus();
      await page.keyboard.press("Space");

      await expect(pickBox(page, "Volume 1")).toHaveCount(0);
    });

    test("ends picking from the contextual bar's close", async ({ page }) => {
      await holdFirstCover(page);

      await contextualBar(page)
        .getByRole("button", { name: "Clear the selection" })
        .click();

      await expect(pickBox(page, "Volume 1")).toHaveCount(0);
      await expect(contextualBar(page)).toHaveCount(0);
      await expect(navigation(page)).toBeVisible();
    });

    test("ends picking on Android's back and stays on the series", async ({
      page,
    }) => {
      await page.goto("/");
      await holdFirstCover(page);
      const series = page.url();

      await page.goBack();

      await expect(pickBox(page, "Volume 1")).toHaveCount(0);
      await expect(contextualBar(page)).toHaveCount(0);
      expect(page.url()).toBe(series);
    });

    test("ends picking once the last cover is unticked", async ({ page }) => {
      await holdFirstCover(page);

      await pickBox(page, "Volume 1").click();

      await expect(pickBox(page, "Volume 1")).toHaveCount(0);
      await expect(contextualBar(page)).toHaveCount(0);
      await expect(navigation(page)).toBeVisible();
    });

    test("picks every cover from Select all", async ({ page }) => {
      await holdFirstCover(page);

      await contextualBar(page)
        .getByRole("button", { name: "Select all" })
        .click();

      await expect(
        contextualBar(page).getByRole("heading", { name: "3 selected" }),
      ).toBeVisible();
      await expect(covers(page).getByRole("checkbox")).toHaveCount(3);
      for (const box of await covers(page).getByRole("checkbox").all()) {
        await expect(box).toBeChecked();
      }
    });

    test("moves focus to the count, which says it, once a cover is held", async ({
      page,
    }) => {
      await holdFirstCover(page);

      await expect(pickedCount(page)).toBeFocused();
      await expect(pickedCount(page)).toHaveText("1 selected");
      await expect(pickedCount(page)).toHaveAttribute("aria-live", "polite");
    });

    test("says the count once after Select all", async ({ page }) => {
      await holdFirstCover(page);

      await contextualBar(page)
        .getByRole("button", { name: "Select all" })
        .click();

      await expect(pickedCount(page)).toHaveText("3 selected");
      await expect(pickedCount(page)).toHaveAttribute("aria-live", "polite");
      await expect(page.getByRole("main").getByRole("status")).toHaveText("");
    });

    test("starts picking from a cover held by a finger", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "touch through DevTools");
      await openSeries(page);

      await holdByFinger(page, coverLink(page, 0));

      await expect(pickBox(page, "Volume 1")).toBeChecked();
      await expect(pickBox(page, "Volume 2")).not.toBeChecked();
      await expect(pickedCount(page)).toHaveText("1 selected");
    });

    test("adds a second cover tapped by a finger", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "touch through DevTools");
      await openSeries(page);
      const session = await holdByFinger(page, coverLink(page, 0));

      await touch(session, pickBox(page, "Volume 3"));

      await expect(pickBox(page, "Volume 1")).toBeChecked();
      await expect(pickBox(page, "Volume 3")).toBeChecked();
      await expect(pickedCount(page)).toHaveText("2 selected");
    });

    test("ends picking on Escape from a keyboard", async ({ page }) => {
      await holdFirstCover(page);

      await page.keyboard.press("Escape");

      await expect(pickBox(page, "Volume 1")).toHaveCount(0);
      await expect(contextualBar(page)).toHaveCount(0);
      await expect(navigation(page)).toBeVisible();
    });

    test("puts focus back on the held cover once picking is closed", async ({
      page,
    }) => {
      await holdFirstCover(page);

      await contextualBar(page)
        .getByRole("button", { name: "Clear the selection" })
        .click();

      await expect(coverLink(page, 0)).toBeFocused();
    });

    test("puts focus on the cover last unticked once none is left", async ({
      page,
    }) => {
      await holdFirstCover(page);
      await pickBox(page, "Volume 3").click();
      await pickBox(page, "Volume 1").click();

      await pickBox(page, "Volume 3").click();

      await expect(contextualBar(page)).toHaveCount(0);
      await expect(coverLink(page, 2)).toBeFocused();
    });

    test("puts focus on the cover last picked once marking ends picking", async ({
      page,
    }) => {
      await holdFirstCover(page);
      await pickBox(page, "Volume 2").click();

      await pickedActions(page)
        .getByRole("button", { name: "Mark read" })
        .click();

      await expect(contextualBar(page)).toHaveCount(0);
      await expect(coverLink(page, 1)).toBeFocused();
    });

    test("ends picking once the last cover is unticked at a wider width and the phone is narrow again", async ({
      page,
    }) => {
      shelf = new SectionShelf([...volumes(1, 2, 3), ...chapters(1, 2)]);
      await holdFirstCover(page);
      await page.setViewportSize(TABLET);
      await pickBox(page, "Volume 1").click();

      await page.setViewportSize(PHONE);

      await expect(contextualBar(page)).toHaveCount(0);
      await expect(pickBox(page, "Volume 1")).toHaveCount(0);
      await expect(navigation(page)).toBeVisible();
    });

    test.describe("when marking the picked books fails", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          seriesOverview: (id) => shelf.backend().seriesOverview(id),
          seriesBooks: (id, listing, after) =>
            shelf.backend().seriesBooks(id, listing, after),
          markBooksUndoable: () => {
            throw new CommandFailure({
              code: "internal",
              message: "something went wrong inside the app",
            });
          },
        },
      });

      test("says so in a notice clear of the docked toolbar and keeps the covers picked", async ({
        page,
      }) => {
        await holdFirstCover(page);

        await pickedActions(page)
          .getByRole("button", { name: "Mark read" })
          .click();

        const failure = page
          .getByRole("region", { name: /^Notifications/u })
          .getByText(MARK_FAILED);
        await expect(failure).toBeVisible();
        await expect(async () => {
          const line = await boxOf(failure);
          const toolbar = await boxOf(pickedActions(page));
          expect(line.y + line.height).toBeLessThanOrEqual(toolbar.y);
        }).toPass({ timeout: 5_000 });
        await expect(pickBox(page, "Volume 1")).toBeChecked();
        await expect(pickedCount(page)).toHaveText("1 selected");
      });
    });

    test("marks the picked books read from the docked toolbar and ends picking", async ({
      page,
    }) => {
      await holdFirstCover(page);
      await pickBox(page, "Volume 2").click();

      await pickedActions(page)
        .getByRole("button", { name: "Mark read" })
        .click();

      await expect(contextualBar(page)).toHaveCount(0);
      await expect(navigation(page)).toBeVisible();
      expect(shelf.marked).toHaveLength(1);
      expect(shelf.marked[0]?.mark).toBe("read");
      expect(shelf.marked[0]?.books).toHaveLength(2);
      await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    });
  },
);

const PICTURED_COVER = "thumb/v1/0190a3e4-0000-8000-8000-000000000001/1/1";
const PICTURED_ART = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="#1f6f8b"/></svg>`;
const PICKED_PICTURE_OPACITY = "0.76";

test.describe(
  "picking a series' cover with a picture on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        seriesOverview: (id) => shelf.backend().seriesOverview(id),
        seriesBooks: async (id, listing, after) => {
          const listed = await shelf.backend().seriesBooks(id, listing, after);
          return {
            ...listed,
            books: listed.books.map((book, index) =>
              index === 0 ? { ...book, cover: PICTURED_COVER } : book,
            ),
          };
        },
      },
    });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's chosen cover");
      await page.route(fakeProtocolRoute("omni"), (route) =>
        route.fulfill({ contentType: "image/svg+xml", body: PICTURED_ART }),
      );
    });

    test("dims the held cover's picture over the accent, with no ground of its own", async ({
      page,
    }) => {
      await holdFirstCover(page);
      await expect(pickBox(page, "Volume 1")).toBeChecked();
      const coverBox = cover(page, 0)
        .locator("[data-pickable-link] > span")
        .first();
      const picture = coverBox.locator("img");

      await expect
        .poll(() =>
          picture.evaluate((image) => (image as HTMLImageElement).naturalWidth),
        )
        .toBeGreaterThan(0);
      await expect(picture).toHaveCSS("opacity", PICKED_PICTURE_OPACITY);
      await expect(coverBox).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    });
  },
);
