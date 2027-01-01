import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import {
  CommandFailure,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  selectByLongPress,
  test,
} from "./fixtures.ts";
import {
  ANDROID_FAST_SPATIAL_MS,
  easingOf,
  finishHeldMotions,
  forgetPlayedMotions,
  notePlayedMotions,
  playedMotions,
} from "./played-motion.ts";
import { untilUnhurried } from "./deep-library.ts";
import { sampleSeries, type WireSeries } from "./series-catalog.ts";

const COVER_MOVE = "library-cover-move";
const BAR_SLIDES_IN = "bar-slides-in";
const COUNT = 8;
const REMOVED = 0;
const NEXT = 1;

let library: readonly WireSeries[] = sampleSeries(COUNT);
let isRemovalRefused = false;
let filesDeleted: Promise<void> | undefined;
let scanRunning: Promise<void> | undefined;
let responses: string[] = [];

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: [...library], next: null }),
    librarySeriesCount: () => library.length,
    previewRemoval: () => ({ books: 1, files: 1, folders: 1 }),
    removeFromLibrary: async (targets) => {
      if (isRemovalRefused) {
        throw new CommandFailure({ code: "internal", message: "not removed" });
      }
      await scanRunning;
      const gone = new Set<string>(targets.map(({ id }) => id));
      library = library.filter(({ id }) => !gone.has(id));
      await filesDeleted;
      return { removedSeries: gone.size, removedBooks: gone.size, files: [] };
    },
    playTouchFeedback: (feedback) => {
      responses.push(feedback);
    },
  } satisfies FakeBackend,
});

function tile(page: Page, index: number): Locator {
  return card(page, index).locator("[data-series-id]");
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(tile(page, 0)).toBeVisible();
}

async function holdStill(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    localStorage.setItem(key, "navigation");
  }, ANIMATIONS_PREFERENCE_KEY);
}

function card(page: Page, index: number): Locator {
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem")
    .filter({ hasText: sampleSeries(COUNT)[index]?.title ?? "" });
}

async function removeFirst(page: Page): Promise<void> {
  await selectByLongPress(page, card(page, REMOVED));
  const pickingBar = page.getByRole("group", { name: "Selected series" });
  await expect(pickingBar).toBeAttached();
  await finishHeldMotions(page, BAR_SLIDES_IN);
  await pickingBar.getByRole("button", { name: "Delete" }).tap();
  await page
    .getByRole("alertdialog", { name: "Remove from your library?" })
    .getByRole("button", { name: "Remove" })
    .tap();
}

test.describe(
  "series removed from the Library on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android phones' motion");
      library = sampleSeries(COUNT);
      isRemovalRefused = false;
      filesDeleted = undefined;
      scanRunning = undefined;
      responses = [];
    });

    test("closes the gap a removed series leaves on the fast spatial spring", async ({
      page,
    }) => {
      await notePlayedMotions(page, { held: true });
      await openLibrary(page);
      const from = await boxOf(tile(page, NEXT));
      const freed = await boxOf(tile(page, REMOVED));

      await removeFirst(page);
      await expect(tile(page, REMOVED)).toHaveCount(0);
      await expect
        .poll(() => playedMotions(page, COVER_MOVE))
        .not.toHaveLength(0);

      const easing = await easingOf(page, "fast-spatial");
      for (const move of await playedMotions(page, COVER_MOVE)) {
        expect(move).toMatchObject({ ms: ANDROID_FAST_SPATIAL_MS, easing });
      }
      const started = await boxOf(tile(page, NEXT));
      expect(started.x).toBeCloseTo(from.x, 0);
      await finishHeldMotions(page, COVER_MOVE);
      expect((await boxOf(tile(page, NEXT))).x).toBeCloseTo(freed.x, 0);
      expect(responses).toEqual(["selection", "confirm"]);
    });

    for (const reducedMotion of ["reduce", "no-preference"] as const) {
      test(`closes the gap at once ${reducedMotion === "reduce" ? "under reduced motion" : "with Navigation off"}`, async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion });
        if (reducedMotion === "no-preference") {
          await holdStill(page);
        }
        await notePlayedMotions(page);
        await openLibrary(page);
        await removeFirst(page);
        await expect(tile(page, REMOVED)).toHaveCount(0);
        await framesPassed(page);
        expect(await playedMotions(page, COVER_MOVE)).toEqual([]);
      });
    }

    test("moves nothing and gives no touch response when removing fails", async ({
      page,
    }) => {
      isRemovalRefused = true;
      await notePlayedMotions(page);
      await openLibrary(page);
      await removeFirst(page);
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await framesPassed(page);
      await expect(tile(page, REMOVED)).toBeVisible();
      expect(await playedMotions(page, COVER_MOVE)).toEqual([]);
      expect(responses).not.toContain("confirm");
    });

    test("closes the gap though deleting the files takes longer than reading the list again", async ({
      page,
    }) => {
      const deleting = Promise.withResolvers<undefined>();
      filesDeleted = deleting.promise;
      await notePlayedMotions(page);
      await openLibrary(page);
      await removeFirst(page);
      await expect.poll(() => library.length).toBe(COUNT - 1);
      await emitFakeEvent(page, "library-changed");
      await expect
        .poll(() => playedMotions(page, COVER_MOVE))
        .not.toHaveLength(0);
      const moved = await playedMotions(page, COVER_MOVE);
      expect(responses).not.toContain("confirm");

      deleting.resolve(undefined);
      await expect.poll(() => responses).toContain("confirm");
      await framesPassed(page);
      expect(await playedMotions(page, COVER_MOVE)).toEqual(moved);
    });

    test("closes the gap though a scan listed the library again while the removal waited", async ({
      page,
    }) => {
      const scanning = Promise.withResolvers<undefined>();
      scanRunning = scanning.promise;
      await notePlayedMotions(page);
      await openLibrary(page);
      await removeFirst(page);
      library = [...library, ...sampleSeries(1, COUNT + 1)];
      await emitFakeEvent(page, "library-changed");
      await expect(
        page
          .getByRole("list", { name: "Series", includeHidden: true })
          .locator("[data-series-id]"),
      ).toHaveCount(COUNT + 1);
      await untilUnhurried(page);
      await forgetPlayedMotions(page);

      scanning.resolve(undefined);
      await expect(card(page, REMOVED)).toHaveCount(0);
      await expect
        .poll(() => playedMotions(page, COVER_MOVE))
        .not.toHaveLength(0);
    });

    test("moves nothing for a later change once a removal has failed", async ({
      page,
    }) => {
      isRemovalRefused = true;
      await notePlayedMotions(page);
      await openLibrary(page);
      await removeFirst(page);
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      library = library.slice(1);
      await emitFakeEvent(page, "library-changed");
      await expect(card(page, REMOVED)).toHaveCount(0);
      await framesPassed(page);
      expect(await playedMotions(page, COVER_MOVE)).toEqual([]);
    });
  },
);
