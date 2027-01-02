import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";

import { BackSwipes } from "./back-swipe.ts";
import { CommandFailure } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  isUncovered,
  LARGEST_TEXT_SCALE,
  screenSizeOf,
  setTextScale,
  settle,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { holdScriptedAnimations } from "./held-animations.ts";
import { followInApp } from "./follow-in-app.ts";
import {
  expectClearOfHomeBar,
  keepNotch,
  NOTCH,
  pressedUnderNotch,
} from "./iphone-sideways.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import { BOOKS_PER_PAGE, FakeShelf, SERIES_ID } from "./series-shelf.ts";
import { titleLinesBesideShow } from "./show-row-fit.ts";
import {
  devToolsFinger,
  dispatchedFinger,
  fingerOn as touchFingerOn,
  POINTER_TOUCH,
  tapWithVerticalExcursion,
  watchTrustedTouchEndings,
} from "./touch-finger.ts";

const TABLET = { width: 820, height: 1180 };
const SIDEWAYS_IPHONE_MINI = { width: 812, height: 375 };
const NARROWEST_WINDOW = { width: 200, height: 568 };
const IPHONE_SE = { width: 320, height: 568 };
const BOOK_PAGES = 192;
const LONG_PRESS_MS = 600;
const PAUSE_AHEAD_MS = 60_000;
const BEFORE_HOLD_MS = 200;
const PAST_ROW_SLOP_PX = 11;
const ROW_JITTER_PX = 10;
const HELD_DRAG_STEPS = 4;
const LATE_RELEASE_MS = 1_500;
const FULL_SWIPE = 0.75;
const SHORT_SWIPE = 0.25;
const SWIPED_PAST_HALFWAY = 0.7;
const EASED_BACK_PX = [-11, -14] as const;
const NUDGED_ON_PX = [11, 16] as const;
const DRAGGED_TOWARD_START_PX = [-30, -60] as const;
const STATUS_BAR_INSET = 48;
const PICKING_SCROLLS = [200, 500, 1200] as const;
const DOCKED_ACTION_XS = [47, 130, 212, 295] as const;
const LATER_PAGE = 11;
const BOOKMARKS_REFUSED = new CommandFailure({
  code: "bookmarksNotKept",
  message: "the bookmark could not be kept",
});

const backSwipes = new BackSwipes();

type PhonePlatform = Extract<Platform, "ios" | "android">;

let shelf = new FakeShelf([]);
let refusesBookmarks = false;

test.beforeEach(() => {
  refusesBookmarks = false;
  shelf = new FakeShelf(
    [
      { state: "read" },
      { state: "started", page: 14 },
      { state: "notStarted" },
      { state: "notStarted" },
    ],
    {},
    BOOK_PAGES,
  );
  backSwipes.forget();
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    markBooks: (books, mark) => shelf.backend().markBooks(books, mark),
    markBooksUndoable: (books, mark) =>
      shelf.backend().markBooksUndoable(books, mark),
    undoLibraryChange: (id) => shelf.backend().undoLibraryChange(id),
    bookmarkPages: (book, pages, isBookmarked) => {
      if (refusesBookmarks) {
        throw BOOKMARKS_REFUSED;
      }
      return shelf.backend().bookmarkPages(book, pages, isBookmarked);
    },
    clearBookmarksUndoable: (books) => {
      if (refusesBookmarks) {
        throw BOOKMARKS_REFUSED;
      }
      return shelf.backend().clearBookmarksUndoable(books);
    },
    watchBackSwipes: backSwipes.watch,
    allowBackSwipe: () => null,
  },
});

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await revealRows(page);
}

async function openSeriesWithClockPaused(page: Page): Promise<void> {
  await page.clock.install();
  await openSeries(page);
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + PAUSE_AHEAD_MS);
}

async function revealRows(page: Page): Promise<void> {
  await page.locator(".virtual-rows").scrollIntoViewIfNeeded();
  await expect(page.locator(".virtual-rows li").first()).toBeVisible();
}

function bookRows(page: Page): Locator {
  return page.getByRole("list", { name: "Books" }).getByRole("listitem");
}

function bookMore(page: Page, index: number): Locator {
  return page.getByRole("button", { name: `More for ${shelf.titleOf(index)}` });
}

function bookCheckbox(page: Page, index: number): Locator {
  return page.getByRole("checkbox", { name: `Select ${shelf.titleOf(index)}` });
}

function selectedBooks(page: Page): Locator {
  return page.getByRole("group", { name: "Selected books" });
}

function barBookmark(
  page: Page,
  name: "Bookmark" | "Remove bookmark",
): Locator {
  return selectedBooks(page).getByRole("button", { name, exact: true });
}

function notices(page: Page): Locator {
  return page
    .getByRole("region", { name: /^Notifications/ })
    .getByRole("listitem");
}

function navigation(page: Page): Locator {
  return page.getByRole("navigation", { name: "Main" });
}

function pickingBar(page: Page): Locator {
  return page.locator("[data-picking-bar]");
}

function showChoices(page: Page): Locator {
  return page.getByRole("radiogroup", { name: "Show" });
}

async function coverStatusBar(page: Page): Promise<void> {
  await page.evaluate((inset) => {
    document.documentElement.style.setProperty(
      "--system-inset-top",
      `${String(inset)}px`,
    );
  }, STATUS_BAR_INSET);
}

async function pageTopOf(target: Locator): Promise<number> {
  return target.evaluate((element) => {
    const main = element.closest("main");
    return element.getBoundingClientRect().top + (main?.scrollTop ?? 0);
  });
}

async function isUnderPickingBar(page: Page, y: number): Promise<boolean> {
  return page.evaluate(
    (top) =>
      document
        .elementFromPoint(innerWidth / 2, top)
        ?.closest("[data-picking-bar]") != null,
    y,
  );
}

async function startPickingFrom(page: Page, index: number): Promise<void> {
  await bookMore(page, index).click();
  await panelAtRest(page);
  await page
    .getByRole("dialog", { name: shelf.titleOf(index) })
    .getByRole("button", { name: "Select", exact: true })
    .or(page.getByRole("menuitem", { name: "Select", exact: true }))
    .click();
}

async function longPress(
  page: Page,
  index: number,
  releaseAfterMs = 0,
): Promise<void> {
  await page.clock.install();
  await openSeries(page);
  await hold(
    page,
    bookRows(page).getByText(shelf.titleOf(index)),
    releaseAfterMs,
  );
}

async function hold(
  page: Page,
  target: Locator,
  releaseAfterMs = 0,
): Promise<void> {
  await target.dispatchEvent("pointerdown", {
    pointerType: "touch",
    isPrimary: true,
  });
  await page.clock.runFor(LONG_PRESS_MS + releaseAfterMs);
  await target.dispatchEvent("pointerup", {
    pointerType: "touch",
    isPrimary: true,
  });
  await target.dispatchEvent("click", { detail: 1 });
}

interface Finger {
  readonly down: () => Promise<void>;
  readonly moveTo: (...offsets: readonly number[]) => Promise<void>;
  readonly liftAt: (offset: number) => Promise<void>;
}

async function fingerOn(target: Locator): Promise<Finger> {
  const box = await boxOf(target);
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const at = (offset: number) => ({
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    clientX: start.x + offset,
    clientY: start.y,
  });
  return {
    down: () => target.dispatchEvent("pointerdown", at(0)),
    moveTo: async (...offsets) => {
      for (const offset of offsets) {
        await target.dispatchEvent("pointermove", at(offset));
      }
    },
    liftAt: (offset) => target.dispatchEvent("pointerup", at(offset)),
  };
}

const TOUCH_ID = 5;
const HELD_PAST_LONG_PRESS_MS = 800;

async function touchAt(
  page: Page,
  at: { readonly x: number; readonly y: number },
  heldMs = 0,
): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: TOUCH_ID, ...at }],
  });
  if (heldMs > 0) {
    await page.waitForTimeout(heldMs);
  }
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await session.detach();
}

/** Playwright scrolls a control it is retrying to the window's far edge, which can leave the next row behind the docked toolbar. */
async function scrollClearOfBars(target: Locator): Promise<void> {
  await target.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  await framesPassed(target.page());
  expect(await isUncovered(target)).toBe(true);
}

async function centreOf(target: Locator): Promise<{ x: number; y: number }> {
  const box = await boxOf(target);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function swipe(page: Page, index: number, share: number): Promise<void> {
  const link = plateRows(page).nth(index).getByRole("link");
  const across = (await boxOf(link)).width * share;
  const finger = await fingerOn(link);
  await finger.down();
  await finger.moveTo(across / 4, across / 2, across);
  await finger.liftAt(across);
}

const ENDINGS = ["Mark read", "Done or close", "Escape", "Back"] as const;

async function endPicking(
  page: Page,
  ending: (typeof ENDINGS)[number],
  platform: Platform | undefined,
): Promise<void> {
  switch (ending) {
    case "Mark read":
      await selectedBooks(page)
        .getByRole("button", { name: "Mark read" })
        .click();
      return;
    case "Done or close":
      await page
        .locator("[data-picking-bar]")
        .getByRole("button", {
          name: platform === "ios" ? "Done" : "Clear the selection",
        })
        .click();
      return;
    case "Escape":
      await page.keyboard.press("Escape");
      return;
    case "Back":
      if (platform === "ios") {
        await backSwipes.send(
          { kind: "moved", progress: SWIPED_PAST_HALFWAY },
          { kind: "released", progress: SWIPED_PAST_HALFWAY, velocity: 0 },
        );
        return;
      }
      await page.goBack();
  }
}

function plateRows(page: Page): Locator {
  return page.locator("[data-book-plate] li");
}

async function startPickingAnyLanguage(page: Page, index: number) {
  await plateRows(page).nth(index).getByRole("button").click();
  await page
    .locator(
      '[role="menuitem"]:has(.lucide-list-checks, [data-icon="list-checks"]), [role="dialog"] button:has(.lucide-list-checks, [data-icon="list-checks"])',
    )
    .click();
}

async function isClipped(action: Locator): Promise<boolean> {
  return action.evaluate((button) => {
    const content = button.firstElementChild;
    if (content === null) {
      return true;
    }
    const outer = button.getBoundingClientRect();
    const inner = content.getBoundingClientRect();
    return inner.left < outer.left - 0.5 || inner.right > outer.right + 0.5;
  });
}

async function linesOf(text: Locator): Promise<number> {
  return text.evaluate((element) => {
    const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
    return Math.round(element.getBoundingClientRect().height / lineHeight);
  });
}

function isOnPhone(platform: Platform | undefined): platform is PhonePlatform {
  return platform === "ios" || platform === "android";
}

test.describe(
  "picking the series' books on a phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(!isOnPhone(platform), "the phones' own picking");
    });

    test("puts Select all, the count and Done in an iPhone's bar", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's bar");
      await openSeries(page);

      await startPickingFrom(page, 1);

      const bar = page.locator("[data-picking-bar]");
      await expect(bar.getByRole("button")).toHaveText(["Select all", "Done"]);
      await expect(
        bar.getByRole("heading", { level: 2, name: "1 selected" }),
      ).toBeVisible();
      await bar.getByRole("button", { name: "Done" }).click();
      await expect(bookCheckbox(page, 1)).toHaveCount(0);
    });

    test("keeps the picks as the window grows past a phone and back, with the bars kept on Android and handed over on an iPad", async ({
      page,
      platform,
    }) => {
      const phone = page.viewportSize() ?? { width: 390, height: 844 };
      await openSeries(page);
      await startPickingFrom(page, 1);

      await page.setViewportSize(TABLET);
      await expect(navigation(page)).toBeVisible();
      await expect(page.locator("[data-picking-bar]")).toHaveCount(
        platform === "android" ? 1 : 0,
      );
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await page.setViewportSize(phone);

      await expect(
        page.locator("[data-picking-bar]").getByRole("heading", {
          level: 2,
          name: "1 selected",
        }),
      ).toBeVisible();
    });

    test("puts close, the count and Select all in Android's contextual bar", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's contextual bar");
      await openSeries(page);

      await startPickingFrom(page, 1);

      const bar = page.locator("[data-picking-bar]");
      await expect(bar.getByRole("button")).toHaveCount(2);
      await expect(bar.getByRole("button").first()).toHaveAccessibleName(
        "Clear the selection",
      );
      await expect(bar.getByRole("button").last()).toHaveText("Select all");
      await expect(
        bar.getByRole("heading", { level: 2, name: "1 selected" }),
      ).toBeVisible();
      const clear = bar.getByRole("button", { name: "Clear the selection" });
      await clear.hover();
      await page.mouse.down();
      await expect(clear).toHaveCSS("background-image", "none");
      await page.mouse.up();
      await expect(bookCheckbox(page, 1)).toHaveCount(0);
    });

    test("draws Android's close as a 40px button with a 24px icon in a 64px bar, the count 8px after it", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's contextual bar");
      await openSeries(page);

      await startPickingFrom(page, 1);

      const close = await boxOf(
        pickingBar(page).getByRole("button", { name: "Clear the selection" }),
      );
      const icon = await boxOf(
        pickingBar(page)
          .getByRole("button", { name: "Clear the selection" })
          .locator("[data-icon], svg")
          .first(),
      );
      const count = await boxOf(
        pickingBar(page).getByRole("heading", { level: 2 }),
      );
      expect({ width: close.width, height: close.height }).toEqual({
        width: 40,
        height: 40,
      });
      expect(close.x).toBe(8);
      expect({ width: icon.width, height: icon.height }).toEqual({
        width: 24,
        height: 24,
      });
      expect(count.x - (close.x + close.width)).toBe(8);
      const bar = await boxOf(pickingBar(page));
      const selectAll = await boxOf(
        pickingBar(page).getByRole("button", { name: "Select all" }),
      );
      expect(bar.y + bar.height - (close.y + close.height / 2)).toBe(32);
      expect(bar.x + bar.width - (selectAll.x + selectAll.width)).toBe(12);
      await expect(
        pickingBar(page).getByRole("button", { name: "Clear the selection" }),
      ).toHaveCSS(
        "color",
        await tokenColour(page, "--color-native-on-top-bar"),
      );
    });

    test("gives an Android picked row the tonal fill, and its words the colour on it", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's picked rows");
      await openSeries(page);

      await startPickingFrom(page, 0);

      const picked = bookRows(page).nth(0).locator("[data-picked]");
      const onTonal = await tokenColour(page, "--color-native-on-row-current");
      await expect(picked).toHaveCSS(
        "background-color",
        await tokenColour(page, "--color-native-row-current"),
      );
      await expect(picked.getByText(shelf.titleOf(0))).toHaveCSS(
        "color",
        onTonal,
      );
      await expect(picked.getByText(/^Read ·/)).toHaveCSS("color", onTonal);
    });

    test("holds an Android row's check in a 40px target at its start, with the title at 72px", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's picked rows");
      await openSeries(page);

      await startPickingFrom(page, 1);

      const row = await boxOf(bookRows(page).nth(2));
      const check = await boxOf(bookCheckbox(page, 2));
      const holder = await boxOf(bookCheckbox(page, 2).locator("xpath=.."));
      const title = await boxOf(
        bookRows(page).nth(2).getByText(shelf.titleOf(2)),
      );
      expect({
        holder: [holder.x - row.x, holder.width, holder.height],
        checkCentre: check.x + check.width / 2 - row.x,
        title: title.x - row.x,
      }).toEqual({ holder: [16, 40, 40], checkCentre: 36, title: 72 });
    });

    test("draws Android's docked toolbar rounded on top, with its actions as 48px icons and Delete in the error colour", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's docked toolbar");
      await openSeries(page);

      await startPickingFrom(page, 1);

      const toolbar = selectedBooks(page);
      await expect(toolbar).toHaveCSS("border-top-left-radius", "28px");
      await expect(toolbar).toHaveCSS("border-top-right-radius", "28px");
      await expect(toolbar).toHaveCSS("border-bottom-left-radius", "0px");
      const actions = toolbar.getByRole("button");
      await expect(actions).toHaveText(["", "", "", ""]);
      const boxes = await Promise.all((await actions.all()).map(boxOf));
      expect(
        boxes.map((box) => [Math.round(box.x), box.width, box.height]),
      ).toEqual(DOCKED_ACTION_XS.map((x) => [x, 48, 48]));
      await expect(actions.first()).toHaveCSS(
        "color",
        await tokenColour(page, "--color-native-on-icon-button-plain"),
      );
      await expect(toolbar.getByRole("button", { name: "Delete" })).toHaveCSS(
        "color",
        await tokenColour(page, "--color-native-on-button-destructive"),
      );
    });

    test("trades Android's tab bar for the toolbar as picking starts, under a count that fades in", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's docked toolbar");
      await holdScriptedAnimations(page);
      await openSeries(page);

      await startPickingFrom(page, 1);
      await expect(selectedBooks(page)).toBeAttached();

      const moves = await page.evaluate(() =>
        document
          .getAnimations()
          .map(({ id }) => id)
          .filter((id) => /^(bar|count)-/.test(id)),
      );
      expect(moves.sort()).toEqual([
        "bar-slides-away",
        "bar-slides-in",
        "count-fades-in",
      ]);
      await expect(page.locator("[data-leaving-bar]")).toHaveCount(1);
    });

    test("picks with real touches on an Android phone: a long press starts, a tap picks another, close ends", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's picking by touch");
      await openSeries(page);
      const title = (index: number) =>
        bookRows(page).getByText(shelf.titleOf(index), { exact: true });

      await touchAt(page, await centreOf(title(1)), HELD_PAST_LONG_PRESS_MS);
      await expect(bookCheckbox(page, 1)).toBeChecked();
      await touchAt(page, await centreOf(title(2)));
      await expect(bookCheckbox(page, 2)).toBeChecked();
      await expect(
        pickingBar(page).getByRole("heading", { name: "2 selected" }),
      ).toBeVisible();
      const close = await boxOf(
        pickingBar(page).getByRole("button", { name: "Clear the selection" }),
      );
      await touchAt(page, { x: close.x - 3, y: close.y + close.height / 2 });

      await expect(bookCheckbox(page, 1)).toHaveCount(0);
    });

    test("ticks an Android row from a touch on its check's 40px target", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's picking by touch");
      await openSeries(page);
      await startPickingFrom(page, 1);
      const checkTarget = bookCheckbox(page, 2).locator("xpath=..");
      await scrollClearOfBars(checkTarget);
      const holder = await boxOf(checkTarget);

      await touchAt(page, { x: holder.x + 2, y: holder.y + 2 });

      await expect(bookCheckbox(page, 2)).toBeChecked();
    });

    test("ends picking on Android's back and stays on the series", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's back gesture");
      await openSeries(page);
      const series = page.url();
      await startPickingFrom(page, 1);
      await expect(bookCheckbox(page, 1)).toHaveCount(1);

      await page.goBack();

      await expect(bookCheckbox(page, 1)).toHaveCount(0);
      expect(page.url()).toBe(series);
    });

    test("lays Android's contextual bar over the top app bar, covering the status bar, without moving the page", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's contextual bar");
      await openSeries(page);
      await coverStatusBar(page);
      const before = await pageTopOf(showChoices(page));

      await startPickingFrom(page, 1);
      const bar = await boxOf(pickingBar(page));

      expect(await pageTopOf(showChoices(page))).toBe(before);
      expect(bar.y).toBe(0);
      expect(bar.height).toBeGreaterThan(STATUS_BAR_INSET);
      expect(await isUnderPickingBar(page, STATUS_BAR_INSET / 2)).toBe(true);
    });

    test("keeps Android's contextual bar at the top as the page scrolls", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's contextual bar");
      await openSeries(page);
      await coverStatusBar(page);
      await startPickingFrom(page, 1);

      for (const top of PICKING_SCROLLS) {
        await page.getByRole("main").evaluate((main, to) => {
          main.scrollTo({ top: to });
        }, top);
        await framesPassed(page);

        expect((await boxOf(pickingBar(page))).y).toBe(0);
        expect(await isUnderPickingBar(page, STATUS_BAR_INSET / 2)).toBe(true);
      }
    });

    test("puts the actions in the tab bar's own slot while picking", async ({
      page,
      platform,
    }) => {
      await openSeries(page);
      const tabBar = await boxOf(navigation(page));

      await startPickingFrom(page, 1);

      await expect(navigation(page)).toBeHidden();
      const actions = selectedBooks(page).getByRole("button");
      await expect(actions).toHaveCount(4);
      await expect(actions.first()).toHaveAccessibleName("Mark read");
      await expect(actions.nth(1)).toHaveAccessibleName("Mark unread");
      await expect(actions.nth(2)).toHaveAccessibleName("Bookmark");
      await expect(actions.last()).toHaveAccessibleName("Delete");
      await expect(actions.first()).toHaveText("");
      await settle(selectedBooks(page));
      const toolbar = await boxOf(selectedBooks(page));
      expect(
        Math.abs(toolbar.y + toolbar.height - (tabBar.y + tabBar.height)),
      ).toBeLessThanOrEqual(1);
      if (platform === "ios") {
        expect(
          Math.abs(
            toolbar.x + toolbar.width / 2 - (tabBar.x + tabBar.width / 2),
          ),
        ).toBeLessThanOrEqual(1);
      } else {
        expect(Math.abs(toolbar.y - tabBar.y)).toBeLessThanOrEqual(1);
        expect(toolbar.width).toBe(tabBar.width);
      }
    });

    for (const ending of ENDINGS) {
      test(`brings the tab bar back once picking ends with ${ending}`, async ({
        page,
        platform,
      }) => {
        if (ending === "Back" && platform !== "ios") {
          await page.goto("/");
        }
        await openSeries(page);
        await startPickingFrom(page, 1);
        await expect(navigation(page)).toBeHidden();

        await endPicking(page, ending, platform);

        await expect(bookCheckbox(page, 1)).toHaveCount(0);
        await expect(navigation(page)).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`, "u"));
      });
    }

    test("brings the tab bar back after leaving the page mid-pick", async ({
      page,
    }) => {
      await openSeries(page);
      await startPickingFrom(page, 1);
      await expect(navigation(page)).toBeHidden();

      await page.evaluate(() => {
        const away = document.createElement("a");
        away.href = "/";
        document.body.append(away);
        away.click();
      });

      await expect(page).toHaveURL(/\/$/u);
      await expect(navigation(page)).toBeVisible();
    });

    test("moves focus to the picked count once Select starts picking", async ({
      page,
    }) => {
      await openSeries(page);

      await startPickingFrom(page, 1);

      const count = page.getByRole("heading", { level: 2, name: "1 selected" });
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(count).toBeFocused();
      await expect(count).toHaveAttribute("aria-live", "polite");
    });

    test("keeps the last book clear of Android's docked toolbar at the largest text", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's docked toolbar");
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openSeries(page);
      await page.evaluate(() => {
        document.documentElement.style.setProperty(
          "--system-inset-bottom",
          "48px",
        );
      });
      await startPickingFrom(page, 1);

      await expect(async () => {
        await page.getByRole("main").evaluate((main) => {
          main.scrollTo({ top: main.scrollHeight });
        });
        const last = await boxOf(bookRows(page).last());
        const toolbar = await boxOf(selectedBooks(page));
        expect(last.y + last.height).toBeLessThanOrEqual(toolbar.y);
      }).toPass({ timeout: 5_000 });
    });

    test("restores each picked book's own reading state with Undo", async ({
      page,
    }) => {
      await openSeries(page);
      await startPickingFrom(page, 1);
      await bookCheckbox(page, 0).check();
      await bookCheckbox(page, 2).check();

      await selectedBooks(page)
        .getByRole("button", { name: "Mark read" })
        .click();

      await expect
        .poll(() => shelf.books.slice(0, 3).map(({ reading }) => reading))
        .toEqual([{ state: "read" }, { state: "read" }, { state: "read" }]);
      await notices(page).getByRole("button", { name: "Undo" }).click();

      await expect
        .poll(() => shelf.books.slice(0, 3).map(({ reading }) => reading))
        .toEqual([
          { state: "read" },
          { state: "started", page: 14 },
          { state: "notStarted" },
        ]);
    });

    test.describe("when marking the books picked fails", () => {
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

      test("keeps the failure clear of Android's docked toolbar", async ({
        page,
        platform,
      }) => {
        test.skip(platform !== "android", "Android's docked toolbar");
        await openSeries(page);
        await startPickingFrom(page, 1);

        await selectedBooks(page)
          .getByRole("button", { name: "Mark read" })
          .click();

        const failure = page.getByText("Couldn’t mark those books. Try again.");
        await expect(failure).toBeVisible();
        await expect(async () => {
          await page.getByRole("main").evaluate((main) => {
            main.scrollTo({ top: main.scrollHeight });
          });
          const line = await boxOf(failure);
          const toolbar = await boxOf(selectedBooks(page));
          expect(line.y + line.height).toBeLessThanOrEqual(toolbar.y);
        }).toPass({ timeout: 5_000 });
      });
    });

    test("gives a picked book's row the selected fill beside its check", async ({
      page,
    }) => {
      await openSeries(page);
      await startPickingFrom(page, 1);

      const picked = bookRows(page).nth(1).locator("[data-picked]");
      await expect(picked).toBeVisible();
      await expect(bookCheckbox(page, 1)).toBeChecked();
      const fill = await picked.evaluate(
        (row) => getComputedStyle(row).backgroundColor,
      );
      const rest = await bookRows(page)
        .nth(2)
        .locator("label")
        .evaluate((row) => getComputedStyle(row).backgroundColor);
      expect(fill).not.toBe(rest);
    });

    test("opens the book's menu with no heading on an iPhone's long press", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's context menu");

      await longPress(page, 1);

      const menu = page.getByRole("menu");
      await expect(menu).toHaveAccessibleName(
        `${shelf.titleOf(1)} · Page 14 of ${String(BOOK_PAGES)}`,
      );
      await expect(menu.locator("p")).toHaveCount(0);
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Continue reading",
        "Mark read",
        "Select",
      ]);
      await expect(bookCheckbox(page, 1)).toHaveCount(0);
    });

    test("keeps the book's menu open when an iPhone's long press lifts off its More button", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's context menu");
      await page.clock.install();
      await openSeries(page);

      await hold(page, bookMore(page, 1));

      await expect(bookMore(page, 1)).toHaveAttribute("aria-expanded", "true");
    });

    test("reveals a book action with a slow Android swipe and picks no book", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's picking by touch");
      await openSeriesWithClockPaused(page);
      const row = plateRows(page).nth(2);
      const link = row.getByRole("link");
      const across = (await boxOf(link)).width * SHORT_SWIPE;
      const drag = await devToolsFinger(page, await centreOf(link), {
        steps: HELD_DRAG_STEPS,
      });

      await page.clock.runFor(BEFORE_HOLD_MS);
      await drag.to(across / 2);
      await page.clock.runFor(LONG_PRESS_MS);

      await expect(bookCheckbox(page, 2)).toHaveCount(0);
      await drag.to(across);
      await drag.release();
      await expect(
        row.getByRole("button", { name: "Mark read" }),
      ).toBeVisible();
      expect(shelf.marked).toEqual([]);
    });

    test("keeps a vertical drag that returns to the book on the series page", async ({
      page,
      browserName,
    }) => {
      await openSeriesWithClockPaused(page);
      const series = page.url();
      const link = plateRows(page).nth(2).getByRole("link");
      const touchEndings =
        browserName === "chromium"
          ? await watchTrustedTouchEndings(page)
          : undefined;
      const drag = await touchFingerOn(
        page,
        browserName,
        await centreOf(link),
        {
          steps: 1,
        },
      );

      await drag.to(0, PAST_ROW_SLOP_PX);
      await drag.to(0, 0);
      await page.clock.runFor(LONG_PRESS_MS);
      await expect(bookCheckbox(page, 2)).toHaveCount(0);
      await expect(page.getByRole("menu")).toHaveCount(0);
      await drag.release();
      if (browserName !== "chromium") {
        await link.dispatchEvent("click", { detail: 1 });
      }
      await page.clock.resume();
      await framesPassed(page);
      if (touchEndings !== undefined) {
        expect(await touchEndings()).toEqual(["click"]);
      }

      await expect(page).toHaveURL(series);
      await link.focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/read\//);
    });

    test("keeps the series when WebKit ends a book drag with a compatibility click", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "WebKit's touch click");
      await openSeriesWithClockPaused(page);
      const series = page.url();
      const link = plateRows(page).nth(2).getByRole("link");

      await tapWithVerticalExcursion(link, PAST_ROW_SLOP_PX);
      await page.clock.resume();
      await framesPassed(page);

      await expect(link).toBeVisible();
      await expect(page).toHaveURL(series);
      await link.focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/read\//);
    });

    test("leaves a second book unchecked after a vertical drag during selection", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "trusted touch movement");
      await openSeriesWithClockPaused(page);
      await hold(page, bookRows(page).getByText(shelf.titleOf(1)));
      await expect(bookCheckbox(page, 1)).toBeChecked();
      const unchecked = bookCheckbox(page, 2);
      const touchEndings = await watchTrustedTouchEndings(page);
      const drag = await devToolsFinger(page, await centreOf(unchecked), {
        steps: 1,
      });

      await drag.to(0, PAST_ROW_SLOP_PX);
      await drag.to(0, 0);
      await drag.release();
      await page.clock.resume();
      await framesPassed(page);

      expect(await touchEndings()).toEqual(["click"]);
      await expect(unchecked).not.toBeChecked();
      await unchecked.tap();
      await expect(unchecked).toBeChecked();
      await unchecked.focus();
      await expect(unchecked).toBeFocused();
      await unchecked.press("Space");
      await expect(unchecked).not.toBeChecked();
      await unchecked.dispatchEvent("click", { detail: 0 });
      await expect(unchecked).toBeChecked();
    });

    test("opens the next book on the first mouse click after an abandoned row swipe", async ({
      page,
      platform,
      browserName,
    }) => {
      await openSeriesWithClockPaused(page);
      const first = plateRows(page).nth(2).getByRole("link");
      const next = plateRows(page).nth(3).getByRole("link");
      const drag = await touchFingerOn(
        page,
        browserName,
        await centreOf(first),
        { steps: 1 },
      );

      await drag.to(PAST_ROW_SLOP_PX);
      await drag.to(0);
      await drag.release();
      if (platform === "ios") {
        await first.dispatchEvent("click", { detail: 1 });
      }
      await page.clock.resume();
      await next.click();

      await expect(page).toHaveURL(new RegExp(`/read/${shelf.idOf(3)}$`));
    });

    test("does not apply a pending hold when a list filter removes its book row", async ({
      page,
    }) => {
      await openSeriesWithClockPaused(page);
      const link = plateRows(page).first().getByRole("link");
      const target = await link.elementHandle();
      const unread = page.getByRole("radio", { name: "Unread" });

      await dispatchedFinger(link, await centreOf(link), {
        steps: HELD_DRAG_STEPS,
      });
      await unread.focus();
      await page.keyboard.press("Space");
      await expect(unread).toBeChecked();
      await expect
        .poll(() => target.evaluate((book) => book.isConnected))
        .toBe(false);
      await page.clock.runFor(LONG_PRESS_MS);

      await expect(pickingBar(page)).toHaveCount(0);
      await expect(page.getByRole("menu")).toHaveCount(0);
    });

    test("selects a book that moves within the row's slop and keeps it picked after release", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's picking by touch");
      await openSeriesWithClockPaused(page);
      const row = bookRows(page).nth(2);
      const link = row.getByRole("link");
      const drag = await dispatchedFinger(link, await centreOf(link), {
        steps: HELD_DRAG_STEPS,
      });

      await drag.to(ROW_JITTER_PX, ROW_JITTER_PX);
      await page.clock.runFor(LONG_PRESS_MS);
      await row.dispatchEvent("pointerup", POINTER_TOUCH);
      await row.getByRole("checkbox").dispatchEvent("click", { detail: 1 });

      await expect(bookCheckbox(page, 2)).toBeChecked();
    });

    test("picks no book after a pointer is cancelled before the hold", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's picking by touch");
      await openSeriesWithClockPaused(page);
      const link = plateRows(page).nth(2).getByRole("link");

      await dispatchedFinger(link, await centreOf(link), {
        steps: HELD_DRAG_STEPS,
      });
      await link.dispatchEvent("pointercancel", POINTER_TOUCH);
      await page.clock.runFor(LONG_PRESS_MS);

      await expect(bookCheckbox(page, 2)).toHaveCount(0);
      await expect(link).toBeVisible();
    });

    test("starts picking with Android's long press", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's long press");

      await longPress(page, 1);

      await expect(bookCheckbox(page, 1)).toBeChecked();
      await expect(page.getByRole("menu")).toHaveCount(0);
    });

    test("keeps the held book picked when the finger lifts long after the long press", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's long press");

      await longPress(page, 1, LATE_RELEASE_MS);

      await expect(bookCheckbox(page, 1)).toBeChecked();
      await bookCheckbox(page, 1).click();
      await expect(bookCheckbox(page, 1)).toHaveCount(0);
    });

    test("lets an assistive click through after a long press whose release click never came", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's long press");
      await page.clock.install();
      await openSeries(page);
      const row = bookRows(page).getByText(shelf.titleOf(1));
      const touch = { pointerType: "touch", isPrimary: true };
      await row.dispatchEvent("pointerdown", touch);
      await page.clock.runFor(LONG_PRESS_MS);
      await row.dispatchEvent("pointercancel", touch);
      await expect(bookCheckbox(page, 1)).toBeChecked();

      await bookCheckbox(page, 1).dispatchEvent("click");

      await expect(bookCheckbox(page, 1)).toHaveCount(0);
    });

    test("draws the swiped action as a capsule on an iPhone", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's swipe capsules");
      await openSeries(page);

      await swipe(page, 2, SHORT_SWIPE);

      await expect(
        bookRows(page).nth(2).getByRole("button", { name: "Mark read" }),
      ).toBeVisible();
      const row = bookRows(page).nth(2).locator("[data-swiped]");
      const box = await boxOf(row);
      const radius = await row.evaluate(
        (swiped) => getComputedStyle(swiped).borderStartStartRadius,
      );
      expect(Number.parseFloat(radius)).toBeGreaterThanOrEqual(box.height / 2);
    });

    for (const look of [
      { name: "the default text", scale: undefined, language: undefined },
      {
        name: "the largest text",
        scale: LARGEST_TEXT_SCALE,
        language: undefined,
      },
      { name: "a long language", scale: undefined, language: "en-XA" },
    ]) {
      test(`fits Mark unread inside the iPhone's swiped capsule at ${look.name}`, async ({
        page,
        platform,
      }) => {
        test.skip(platform !== "ios", "the iPhone's swipe capsules");
        if (look.language !== undefined) {
          await page.addInitScript((language) => {
            window.localStorage.setItem("omnileaf.language", language);
          }, look.language);
        }
        if (look.scale !== undefined) {
          await setTextScale(page, look.scale);
        }
        await page.goto(`/series/${SERIES_ID}`);
        await revealRows(page);

        await swipe(page, 0, SHORT_SWIPE);

        const action = plateRows(page).first().locator("[data-swipe-action]");
        await expect(action).toBeVisible();
        await expect.poll(() => isClipped(action)).toBe(false);
      });
    }

    test("offers Undo after a full swipe on an iPhone", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's swipe Undo");
      await openSeries(page);

      await swipe(page, 2, FULL_SWIPE);

      await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    });

    test("marks nothing when an open capsule is eased back toward closed at the largest text", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's swipe capsules");
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openSeries(page);
      await swipe(page, 0, SHORT_SWIPE);
      await expect(
        plateRows(page).first().locator("[data-swipe-action]"),
      ).toBeVisible();
      const finger = await fingerOn(plateRows(page).first().getByRole("link"));

      await finger.down();
      await finger.moveTo(...EASED_BACK_PX);
      await finger.liftAt(EASED_BACK_PX[1]);

      expect(shelf.marked).toEqual([]);
      await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    });

    test("marks nothing when an open capsule is nudged a little further at the largest text", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's swipe capsules");
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openSeries(page);
      await swipe(page, 0, SHORT_SWIPE);
      await expect(
        plateRows(page).first().locator("[data-swipe-action]"),
      ).toBeVisible();
      const finger = await fingerOn(plateRows(page).first().getByRole("link"));

      await finger.down();
      await finger.moveTo(...NUDGED_ON_PX);
      await finger.liftAt(NUDGED_ON_PX[1]);

      expect(shelf.marked).toEqual([]);
      await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    });

    test("leaves the row still while the finger that opened an iPhone's book menu slides on", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's context menu");
      await page.clock.install();
      await openSeries(page);
      const across = (await boxOf(plateRows(page).nth(2))).width;
      const finger = await fingerOn(plateRows(page).nth(2).getByRole("link"));
      await finger.down();
      await page.clock.runFor(LONG_PRESS_MS);
      await expect(page.getByRole("menu")).toBeVisible();

      await finger.moveTo(
        across * SHORT_SWIPE,
        across / 2,
        across * FULL_SWIPE,
      );
      await finger.liftAt(across * FULL_SWIPE);

      expect(shelf.marked).toEqual([]);
      await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    });

    test("keeps an iPhone's row square while it is dragged toward a side with no action", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's swipe capsules");
      await openSeries(page);
      const finger = await fingerOn(plateRows(page).nth(2).getByRole("link"));

      await finger.down();
      await finger.moveTo(...DRAGGED_TOWARD_START_PX);

      await expect(plateRows(page).nth(2).locator("[data-swiped]")).toHaveCSS(
        "border-start-start-radius",
        "0px",
      );
    });

    test("shows the phone's own button under an empty list", async ({
      page,
      platform,
    }) => {
      shelf = new FakeShelf(
        [{ state: "read" }, { state: "read" }],
        {},
        BOOK_PAGES,
      );
      await openSeries(page);

      await page.getByRole("radio", { name: "Unread" }).click();

      const showAll = page.getByRole("button", { name: "Show all books" });
      await expect(showAll).toBeVisible();
      if (platform === "ios") {
        await expect(showAll).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      } else {
        await expect(showAll).not.toHaveCSS(
          "background-color",
          "rgba(0, 0, 0, 0)",
        );
      }
    });

    test("keeps the picking bar's words inside the narrowest window at the largest text", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        window.localStorage.setItem("omnileaf.language", "en-XA");
      });
      await page.setViewportSize(NARROWEST_WINDOW);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.goto(`/series/${SERIES_ID}`);
      await page.locator("[data-book-plate]").scrollIntoViewIfNeeded();

      await startPickingAnyLanguage(page, 1);

      const bar = page.locator("[data-picking-bar]");
      const controls = bar.getByRole("button");
      await expect(controls).toHaveCount(2);
      for (const control of [
        ...(await controls.all()),
        bar.getByRole("heading", { level: 2 }),
      ]) {
        const box = await boxOf(control);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(NARROWEST_WINDOW.width);
        expect(
          await control.evaluate(
            (element) =>
              element.textContent.trim() === "" ||
              element.scrollWidth <= element.clientWidth,
          ),
        ).toBe(true);
      }
    });

    test("bookmarks the picked books with no bookmark from the picking bar, says so and ends picking", async ({
      page,
    }) => {
      shelf.bookmark(2);
      await openSeries(page);
      await startPickingFrom(page, 2);
      await bookCheckbox(page, 3).click();

      await barBookmark(page, "Bookmark").click();

      await expect
        .poll(() => [shelf.bookmarkedPagesOf(2), shelf.bookmarkedPagesOf(3)])
        .toEqual([[0], [0]]);
      expect(shelf.bookmarked).toEqual([
        { book: shelf.idOf(3), pages: [0], isBookmarked: true },
      ]);
      await expect(
        page.getByRole("status").filter({ hasText: "Bookmarked 1 book" }),
      ).toBeAttached();
      await expect(bookCheckbox(page, 2)).toHaveCount(0);
    });

    test("names the bar's action for what it will do as books are picked", async ({
      page,
    }) => {
      shelf.bookmarkPagesOf(2, [LATER_PAGE]);
      await openSeries(page);
      await startPickingFrom(page, 2);
      await expect(barBookmark(page, "Remove bookmark")).toBeVisible();

      await bookCheckbox(page, 3).click();

      await expect(barBookmark(page, "Bookmark")).toBeVisible();
      await expect(barBookmark(page, "Remove bookmark")).toHaveCount(0);
    });

    test("removes every page's bookmark from the picked books once each has one, says so, and puts them back with Undo", async ({
      page,
    }) => {
      shelf.bookmarkPagesOf(2, [0, LATER_PAGE]);
      shelf.bookmarkPagesOf(3, [LATER_PAGE]);
      await openSeries(page);
      await startPickingFrom(page, 2);
      await bookCheckbox(page, 3).click();

      await barBookmark(page, "Remove bookmark").click();

      await expect
        .poll(() => [shelf.bookmarkedPagesOf(2), shelf.bookmarkedPagesOf(3)])
        .toEqual([[], []]);
      expect(shelf.bookmarksCleared).toEqual([[shelf.idOf(2), shelf.idOf(3)]]);
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: "Bookmarks removed from 2 books" }),
      ).toBeAttached();
      await expect(bookCheckbox(page, 2)).toHaveCount(0);

      await notices(page)
        .filter({ hasText: "Bookmarks removed from 2 books" })
        .getByRole("button", { name: "Undo" })
        .click();

      await expect
        .poll(() => [shelf.bookmarkedPagesOf(2), shelf.bookmarkedPagesOf(3)])
        .toEqual([[0, LATER_PAGE], [LATER_PAGE]]);
    });

    test("keeps every picked book bookmarked and still offers Remove bookmark when the removal is refused", async ({
      page,
    }) => {
      shelf.bookmark(2);
      shelf.bookmark(3);
      refusesBookmarks = true;
      await openSeries(page);
      await startPickingFrom(page, 2);
      await bookCheckbox(page, 3).click();

      await barBookmark(page, "Remove bookmark").click();

      await expect(
        notices(page).filter({ hasText: "Couldn’t keep the bookmark" }),
      ).toBeVisible();
      expect([shelf.bookmarkedPagesOf(2), shelf.bookmarkedPagesOf(3)]).toEqual([
        [0],
        [0],
      ]);
      await expect(bookCheckbox(page, 2)).toBeChecked();
      await expect(bookCheckbox(page, 3)).toBeChecked();
      await expect(barBookmark(page, "Remove bookmark")).toBeVisible();
    });

    test("keeps the picked books picked and still offers Bookmark when bookmarking is refused", async ({
      page,
    }) => {
      refusesBookmarks = true;
      await openSeries(page);
      await startPickingFrom(page, 2);
      await bookCheckbox(page, 3).click();

      await barBookmark(page, "Bookmark").click();

      await expect(
        notices(page).filter({ hasText: "Couldn’t keep the bookmark" }),
      ).toBeVisible();
      expect([shelf.bookmarkedPagesOf(2), shelf.bookmarkedPagesOf(3)]).toEqual([
        [],
        [],
      ]);
      await expect(bookCheckbox(page, 2)).toBeChecked();
      await expect(barBookmark(page, "Bookmark")).toBeVisible();
    });

    test("keeps an iPhone's toolbar with its actions unavailable once the last book is unticked", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's picking toolbar");
      await openSeries(page);
      await startPickingFrom(page, 1);
      const actions = selectedBooks(page).getByRole("button");
      const enabledColour = await actions
        .first()
        .evaluate((action) => getComputedStyle(action).color);

      await bookCheckbox(page, 1).click();

      await expect(
        page.getByRole("heading", { level: 2, name: "0 selected" }),
      ).toBeVisible();
      for (const action of await actions.all()) {
        await expect(action).toBeDisabled();
        await expect(action).not.toHaveCSS("color", enabledColour);
      }
    });

    test("ends Android's picking once the last book is unticked", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's contextual bar");
      await openSeries(page);
      await startPickingFrom(page, 1);

      await bookCheckbox(page, 1).click();

      await expect(bookCheckbox(page, 1)).toHaveCount(0);
      await expect(page.locator("[data-picking-bar]")).toHaveCount(0);
      await expect(selectedBooks(page)).toHaveCount(0);
      await expect(navigation(page)).toBeVisible();
    });

    for (const look of [
      {
        name: "in two lines on a phone",
        viewport: undefined,
        lines: { android: 2, ios: 2 },
      },
      {
        name: "in the phone's lines on an Android tablet, and in one on an iPad",
        viewport: TABLET,
        lines: { android: titleLinesBesideShow, ios: 1 },
      },
    ]) {
      test(`keeps every book's title ${look.name} while picking at the largest text`, async ({
        page,
        platform,
      }) => {
        if (!isOnPhone(platform)) {
          test.skip();
          return;
        }
        if (look.viewport !== undefined) {
          await page.setViewportSize(look.viewport);
        }
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openSeries(page);
        const given = look.lines[platform];

        await startPickingFrom(page, 1);

        const title = bookRows(page).nth(2).getByText(shelf.titleOf(2));
        await expect(bookCheckbox(page, 1)).toBeChecked();
        await expect(async () => {
          const lines = typeof given === "number" ? given : await given(page);
          expect(await linesOf(title)).toBe(lines);
        }).toPass({ timeout: 5000 });
      });
    }

    test("says the count once after Select all", async ({ page }) => {
      await openSeries(page);
      await startPickingFrom(page, 1);

      await page
        .locator("[data-picking-bar]")
        .getByRole("button", { name: "Select all" })
        .click();

      await expect(
        page.getByRole("heading", { level: 2, name: "4 selected" }),
      ).toBeVisible();
      await expect(
        page.getByRole("region", { name: "4 selected" }).getByRole("status"),
      ).toHaveText("");
    });

    test("leaves picking ended when it ends before Select all has every book", async ({
      page,
      platform,
    }) => {
      shelf = new FakeShelf(
        Array.from({ length: BOOKS_PER_PAGE + 5 }, () => ({
          state: "notStarted" as const,
        })),
        {},
        BOOK_PAGES,
      );
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.goto(`/series/${SERIES_ID}`);
      await bookMore(page, 1).scrollIntoViewIfNeeded();
      shelf.holdPagesAfterTheFirst(held);
      await startPickingFrom(page, 1);
      await page
        .locator("[data-picking-bar]")
        .getByRole("button", { name: "Select all" })
        .click();

      const rows = page.locator(".virtual-rows");
      const firstPageHeight = await rows.evaluate((list) => list.scrollHeight);
      await endPicking(page, "Done or close", platform);
      release();

      await expect
        .poll(() => rows.evaluate((list) => list.scrollHeight))
        .toBeGreaterThan(firstPageHeight);
      await expect(page.getByRole("main").getByRole("status")).toHaveText("");
      await expect(navigation(page)).toBeVisible();
    });

    test("turns an iPhone's Select all into Deselect all, which clears the picks", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's bar");
      await openSeries(page);
      await startPickingFrom(page, 1);
      const bar = page.locator("[data-picking-bar]");

      await bar.getByRole("button", { name: "Select all" }).click();
      await bar.getByRole("button", { name: "Deselect all" }).click();

      await expect(
        bar.getByRole("heading", { level: 2, name: "0 selected" }),
      ).toBeVisible();
      await expect(bookCheckbox(page, 1)).not.toBeChecked();
      await expect(bar.getByRole("button")).toHaveText(["Select all", "Done"]);
    });

    test("keeps focus on an iPhone's Select all as it turns into Deselect all and back", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's bar");
      await openSeries(page);
      await startPickingFrom(page, 1);
      const bar = page.locator("[data-picking-bar]");

      await bar.getByRole("button", { name: "Select all" }).focus();
      await page.keyboard.press("Enter");
      await expect(
        bar.getByRole("button", { name: "Deselect all" }),
      ).toBeFocused();

      await page.keyboard.press("Enter");
      await expect(
        bar.getByRole("button", { name: "Select all" }),
      ).toBeFocused();
    });

    test("keeps Android's Select all once every book is picked", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's contextual bar");
      await openSeries(page);
      await startPickingFrom(page, 1);
      const bar = page.locator("[data-picking-bar]");

      await bar.getByRole("button", { name: "Select all" }).click();

      await expect(
        bar.getByRole("heading", { level: 2, name: "4 selected" }),
      ).toBeVisible();
      await expect(bar.getByRole("button").last()).toHaveText("Select all");
    });

    test("closes a swiped-open row before an iPhone's long press opens a book's menu", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's context menu");
      await page.clock.install();
      await openSeries(page);
      await swipe(page, 2, SHORT_SWIPE);
      const opened = plateRows(page).nth(2).locator("[data-swipe-action]");
      await expect(opened).toBeVisible();
      const finger = await fingerOn(plateRows(page).nth(1).getByRole("link"));

      await finger.down();
      await page.clock.runFor(LONG_PRESS_MS);

      await expect(page.getByRole("menu")).toBeVisible();
      await expect(opened).toHaveCount(0);
    });

    test("marks nothing when an open capsule is nudged further on the narrowest iPhone at the largest text", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's swipe capsules");
      await page.setViewportSize(IPHONE_SE);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openSeries(page);
      await swipe(page, 0, SHORT_SWIPE);
      await expect(
        plateRows(page).first().locator("[data-swipe-action]"),
      ).toBeVisible();
      const finger = await fingerOn(plateRows(page).first().getByRole("link"));

      await finger.down();
      await finger.moveTo(...NUDGED_ON_PX);
      await finger.liftAt(NUDGED_ON_PX[1]);

      expect(shelf.marked).toEqual([]);
      await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    });

    test("measures an iPhone's swiped action only when the swipe leaves it open", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's swipe capsules");
      await page.addInitScript(() => {
        const measure = window.getComputedStyle.bind(window);
        window.getComputedStyle = (element, pseudo) => {
          if (element.hasAttribute("data-swipe-action")) {
            document.documentElement.dataset.measuredAction = "";
          }
          return measure(element, pseudo);
        };
      });
      await openSeries(page);

      await swipe(page, 2, FULL_SWIPE);

      await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
      await expect(page.locator("html")).not.toHaveAttribute(
        "data-measured-action",
      );
    });

    test("keeps a book's menu shut after an iPhone turns sideways and back", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the iPhone's book menu");
      const upright = viewportOf(page);
      await openSeries(page);
      await bookMore(page, 1).click();
      await expect(page.getByRole("menu")).toBeVisible();

      await page.setViewportSize(SIDEWAYS_IPHONE_MINI);
      await expect(page.getByRole("menu")).toHaveCount(0);
      await page.setViewportSize(upright);

      await expect(bookMore(page, 1)).toBeVisible();
      await expect(page.getByRole("menu")).toHaveCount(0);
    });

    test("keeps the picking bars clear of a turned iPhone's notch", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "an iPhone keeps its form on its side");
      await page.setViewportSize(SIDEWAYS_IPHONE_MINI);
      await keepNotch(page);
      await openSeries(page);

      await startPickingFrom(page, 0);

      await settle(selectedBooks(page));
      await expectClearOfHomeBar(selectedBooks(page));
      expect(
        await pressedUnderNotch(page, { left: NOTCH, right: NOTCH }),
      ).toEqual([]);
    });

    test("keeps today's picking on an iPad", async ({ page, platform }) => {
      test.skip(platform !== "ios", "an Android tablet picks as its phone");
      await page.setViewportSize(TABLET);
      await openSeries(page);

      await startPickingFrom(page, 1);

      await expect(page.locator("[data-picking-bar]")).toHaveCount(0);
      await expect(navigation(page)).toBeVisible();
    });
  },
);

test("opens Library from the sidebar at the first click while books are being picked", async ({
  page,
}) => {
  test.skip(screenSizeOf(page) !== "desktop", "a sidebar beside the picking");
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeVisible();
  await followInApp(page, `/series/${SERIES_ID}`);
  await bookCheckbox(page, 1).click();
  await expect(bookCheckbox(page, 1)).toBeChecked();

  await navigation(page).getByRole("link", { name: "Library" }).click();

  await expect(page).toHaveURL("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeVisible();
});
