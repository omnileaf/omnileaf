import type { Locator, Page } from "@playwright/test";

import { emitFakeEvent } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  settle,
  skipUnlessPhone,
  test,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";
import { handOn } from "./touch-finger.ts";

const FINGER = 1;
const SWIPE_STEPS = [0.1, 0.3, 0.55, 0.75] as const;
const TO_THE_RIGHT = { towards: "right", from: 0.1, sign: 1 } as const;
const TO_THE_LEFT = { towards: "left", from: 0.9, sign: -1 } as const;
const LOOKS = [
  { look: "android", swipes: [TO_THE_RIGHT, TO_THE_LEFT] },
  { look: "ios", swipes: [TO_THE_RIGHT] },
] as const;
const NOT_STARTED = { state: "notStarted" } as const;
const BOOKS_ON_A_LONG_PAGE = 20;

let shelf = new FakeShelf([]);
let gone: string | undefined;

test.beforeEach(({ page, hasTouch }) => {
  skipUnlessPhone(page, hasTouch);
  shelf = new FakeShelf(
    Array.from({ length: BOOKS_ON_A_LONG_PAGE }, () => NOT_STARTED),
  );
  gone = undefined;
});

const SHELF_BACKEND = {
  ...DEFAULT_BACKEND,
  seriesOverview: (id: string) => shelf.backend().seriesOverview(id),
  seriesBooks: async (
    ...asked: Parameters<typeof DEFAULT_BACKEND.seriesBooks>
  ) => {
    const listed = await shelf.backend().seriesBooks(...asked);
    return { ...listed, books: listed.books.filter(({ id }) => id !== gone) };
  },
  markBooksUndoable: (
    ...asked: Parameters<typeof DEFAULT_BACKEND.markBooksUndoable>
  ) => shelf.backend().markBooksUndoable(...asked),
  addBookmarksUndoable: (
    ...asked: Parameters<typeof DEFAULT_BACKEND.addBookmarksUndoable>
  ) => shelf.backend().addBookmarksUndoable(...asked),
};

function rowOf(page: Page, index: number): Locator {
  return page
    .getByRole("list", { name: "Books" })
    .getByRole("listitem")
    .filter({ hasText: shelf.titleOf(index) });
}

for (const { look, swipes } of LOOKS) {
  test.describe(`with the ${look} look`, () => {
    test.use({
      backend: { ...SHELF_BACKEND, appInfo: () => fakeAppInfo(look) },
    });

    for (const { towards, from, sign } of swipes) {
      test(`leaves the next book alone when the one swiped ${towards} goes away under the finger`, async ({
        page,
        browserName,
      }) => {
        await page.goto(`/series/${SERIES_ID}`);
        const swiped = rowOf(page, 0);
        await swiped.evaluate((row) => {
          row.scrollIntoView({ block: "center" });
        });
        await settle(swiped);
        const { x, y, width, height } = await boxOf(swiped);
        const start = { x: x + width * from, y: y + height / 2 };
        const hand = await handOn(page, browserName);
        await hand.down(FINGER, start);
        for (const along of SWIPE_STEPS) {
          await hand.move(FINGER, {
            x: start.x + sign * width * along,
            y: start.y,
          });
        }
        await expect
          .poll(async () => (await boxOf(swiped.locator("[data-swiped]"))).x)
          .not.toBe(x);

        gone = shelf.idOf(0);
        await emitFakeEvent(page, "library-changed");
        await expect(swiped).toHaveCount(0);
        const next = rowOf(page, 1);
        await expect.poll(async () => (await boxOf(next)).y).toBeCloseTo(y, 0);
        await hand.up(FINGER);

        await settle(next);
        expect(shelf.marked).toEqual([]);
        expect(shelf.bookmarked).toEqual([]);
      });
    }
  });
}
