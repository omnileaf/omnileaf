import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import { heldAnimations, holdScriptedAnimations } from "./held-animations.ts";
import {
  bookId,
  entry,
  seriesTitle,
  THURSDAY_EVENING,
  type WireEntry,
} from "./history-entries.ts";

const FAST_SPATIAL_MS = 383;
const FAST_EFFECTS_MS = 150;
const EFFECTS_MS = 233;
const FADE_REDUCED_MS = 150;
const ONLY_TODAY = 4;
const FIRST_YESTERDAY = 1;
const SECOND_YESTERDAY = 2;
const FAR_DOWN = 30;
const REMOVED_MARK = 7;
const TABLET = { width: 1280, height: 800 };

const PAGE = { state: "page", page: 3, pageCount: 24 } as const;

const BOOKS: readonly WireEntry[] = [
  entry(ONLY_TODAY, "2026-10-08T21:40:00.000Z", PAGE),
  entry(FIRST_YESTERDAY, "2026-10-07T22:05:00.000Z", PAGE),
  entry(SECOND_YESTERDAY, "2026-10-07T21:05:00.000Z", PAGE),
  ...Array.from({ length: 24 }, (_, index) =>
    entry(FAR_DOWN - 23 + index, "2026-10-05T19:30:00.000Z", PAGE),
  ),
];

let removed = new Set<string>();
let systemMotions: FakeChannel<boolean> | undefined;

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  readingHistory: () => ({
    entries: BOOKS.filter(({ book }) => !removed.has(book)),
    next: null,
  }),
  removeFromHistory: (book) => {
    removed.add(book);
    return REMOVED_MARK;
  },
  restoreToHistory: (book) => {
    removed.delete(book);
    return null;
  },
  watchSystemReducedMotion: (channel) => {
    systemMotions = channel;
    return null;
  },
};

test.use({ platform: "android", backend: BACKEND });

test.beforeEach(({ page }) => {
  removed = new Set();
  systemMotions = undefined;
  test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "a phone's History");
});

interface Moving {
  readonly id: string;
  readonly duration: number;
}

/** Every move of the app's own that is under way in History's list, held where it starts. */
function moving(page: Page): Promise<Moving[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter(
        (animation) =>
          animation.constructor === Animation &&
          animation.id.startsWith("history-row"),
      )
      .map(({ id, effect }) => ({
        id,
        duration: Number(effect?.getTiming().duration),
      })),
  );
}

async function finishMoves(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (animation.constructor === Animation) {
        animation.finish();
      }
    }
  });
}

async function openHistory(page: Page): Promise<void> {
  await page.clock.setFixedTime(THURSDAY_EVENING);
  await page.goto("/history");
  await expect(row(page, ONLY_TODAY)).toBeVisible();
}

function row(page: Page, book: number): Locator {
  return page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ has: page.getByText(seriesTitle(book), { exact: true }) });
}

function day(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 2, name, exact: true });
}

function leavingRow(page: Page): Locator {
  return page.locator("[data-leaving-row]");
}

async function remove(page: Page, book: number): Promise<void> {
  await page
    .getByRole("button", { name: `More for ${seriesTitle(book)}` })
    .click();
  await page.getByRole("menuitem", { name: "Remove from History" }).click();
  await expect(row(page, book)).toHaveCount(0);
}

function undo(page: Page): Locator {
  return page.getByRole("button", { name: "Undo" });
}

async function topOf(locator: Locator): Promise<number> {
  return (await boxOf(locator)).y;
}

test.describe(
  "removing a book from an Android phone's History",
  {
    tag: "@native",
  },
  () => {
    test("fades the row out as the rows below close up from where they stood", async ({
      page,
    }) => {
      await holdScriptedAnimations(page);
      await openHistory(page);
      const gone = await boxOf(row(page, FIRST_YESTERDAY));
      const stood = await topOf(row(page, SECOND_YESTERDAY));
      const above = await topOf(row(page, ONLY_TODAY));

      await remove(page, FIRST_YESTERDAY);

      await expect(leavingRow(page)).toHaveCount(1);
      expect(await boxOf(leavingRow(page))).toEqual(gone);
      await expect(leavingRow(page)).toHaveAttribute("aria-hidden", "true");
      await expect(leavingRow(page).locator("[id]")).toHaveCount(0);
      expect(await topOf(row(page, SECOND_YESTERDAY))).toBeCloseTo(stood, 0);
      expect(await topOf(row(page, ONLY_TODAY))).toBeCloseTo(above, 0);
      const played = await moving(page);
      expect(played).toContainEqual({
        id: "history-row-leaves",
        duration: FAST_EFFECTS_MS,
      });
      expect(played).toContainEqual({
        id: "history-row-moves",
        duration: FAST_SPATIAL_MS,
      });
      await finishMoves(page);
      await expect(leavingRow(page)).toHaveCount(0);
      expect(await topOf(row(page, SECOND_YESTERDAY))).toBeCloseTo(gone.y, 0);
    });

    test("takes a day's name along with its only book", async ({ page }) => {
      await holdScriptedAnimations(page);
      await openHistory(page);
      const today = await topOf(day(page, "Today"));
      const yesterday = await topOf(day(page, "Yesterday"));

      await remove(page, ONLY_TODAY);

      await expect(leavingRow(page)).toHaveCount(2);
      expect(await topOf(leavingRow(page).first())).toBeLessThanOrEqual(today);
      expect(await topOf(day(page, "Yesterday"))).toBeCloseTo(yesterday, 0);
      await expect(day(page, "Today")).toHaveCount(0);
    });

    test("opens the gap again and fades the row back in with Undo", async ({
      page,
    }) => {
      await holdScriptedAnimations(page);
      await openHistory(page);
      const stood = await topOf(row(page, FIRST_YESTERDAY));
      await remove(page, FIRST_YESTERDAY);
      await finishMoves(page);
      const closed = await topOf(row(page, SECOND_YESTERDAY));

      await undo(page).click();

      await expect(row(page, FIRST_YESTERDAY)).toHaveCount(1);
      expect(await topOf(row(page, FIRST_YESTERDAY))).toBeCloseTo(stood, 0);
      expect(await topOf(row(page, SECOND_YESTERDAY))).toBeCloseTo(closed, 0);
      expect(await moving(page)).toContainEqual({
        id: "history-row-arrives",
        duration: EFFECTS_MS,
      });
      await expect(leavingRow(page)).toHaveCount(0);
    });

    test("moves only the rows in view", async ({ page }) => {
      await holdScriptedAnimations(page);
      await openHistory(page);
      const inView = await page
        .getByRole("main")
        .getByRole("listitem")
        .evaluateAll(
          (rows) =>
            rows.filter(
              (each) => each.getBoundingClientRect().top < innerHeight,
            ).length,
        );

      await remove(page, FIRST_YESTERDAY);

      const moves = (await moving(page)).filter(
        ({ id }) => id === "history-row-moves",
      );
      expect(moves.length).toBeGreaterThan(0);
      expect(moves.length).toBeLessThanOrEqual(inView + 2);
      expect(moves.length).toBeLessThan(BOOKS.length);
    });

    test("takes a second removal while the first still moves", async ({
      page,
    }) => {
      await holdScriptedAnimations(page);
      await openHistory(page);
      await remove(page, FIRST_YESTERDAY);
      await expect(leavingRow(page)).toHaveCount(1);

      await remove(page, ONLY_TODAY);

      await expect(leavingRow(page)).toHaveCount(2);
      await expect(
        leavingRow(page).filter({ hasText: seriesTitle(FIRST_YESTERDAY) }),
      ).toHaveCount(0);
      expect([...removed].toSorted()).toEqual(
        [bookId(FIRST_YESTERDAY), bookId(ONLY_TODAY)].toSorted(),
      );
    });

    test("clears a leaving title at once when Screenshot mode turns on", async ({
      page,
    }) => {
      await holdScriptedAnimations(page);
      await openHistory(page);
      await remove(page, FIRST_YESTERDAY);
      await expect(leavingRow(page)).toHaveCount(1);

      await page.keyboard.press("Control+Shift+H");

      await expect(
        page.getByText("Screenshot mode", { exact: true }).first(),
      ).toBeAttached();
      await expect(leavingRow(page)).toHaveCount(0);
      expect(await moving(page)).toEqual([]);
    });

    test("only fades a row that comes back under reduced motion", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await holdScriptedAnimations(page);
      await openHistory(page);

      await remove(page, FIRST_YESTERDAY);

      expect(await moving(page)).toEqual([]);
      await expect(leavingRow(page)).toHaveCount(0);
      await undo(page).click();
      await expect(row(page, FIRST_YESTERDAY)).toHaveCount(1);
      expect(await moving(page)).toEqual([
        { id: "history-row-arrives", duration: FADE_REDUCED_MS },
      ]);
    });

    for (const still of ["Navigation off", "Remove animations"] as const) {
      test(`changes at once with ${still}`, async ({ page }) => {
        if (still === "Navigation off") {
          await page.addInitScript((key) => {
            localStorage.setItem(key, "navigation");
          }, ANIMATIONS_PREFERENCE_KEY);
        }
        await holdScriptedAnimations(page);
        await openHistory(page);
        if (still === "Remove animations") {
          await expect.poll(() => systemMotions).toBeDefined();
          await systemMotions?.send(true);
        }

        await remove(page, FIRST_YESTERDAY);
        await undo(page).click();
        await expect(row(page, FIRST_YESTERDAY)).toHaveCount(1);

        expect(await moving(page)).toEqual([]);
        await expect(leavingRow(page)).toHaveCount(0);
      });
    }

    test("changes at once on a tablet held on its side", async ({ page }) => {
      await page.setViewportSize(TABLET);
      await holdScriptedAnimations(page);
      await openHistory(page);

      await remove(page, FIRST_YESTERDAY);

      expect(
        (await heldAnimations(page)).filter(
          ({ duration }) => duration === FAST_SPATIAL_MS,
        ),
      ).toEqual([]);
      await expect(leavingRow(page)).toHaveCount(0);
    });
  },
);
