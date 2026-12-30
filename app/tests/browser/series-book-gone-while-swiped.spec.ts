import type { Locator, Page } from "@playwright/test";

import { emitFakeEvent } from "./fake-backend.ts";
import {
  type Box,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  settle,
  skipUnlessPhone,
  test,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";
import { type Hand, handOn } from "./touch-finger.ts";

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
const TRADING_PLACES = [1, 2] as const;

let shelf = new FakeShelf([]);
let gone: string | undefined;
let haveTradedPlaces = false;
let reads = 0;

test.beforeEach(({ page, hasTouch }) => {
  skipUnlessPhone(page, hasTouch);
  shelf = new FakeShelf(
    Array.from({ length: BOOKS_ON_A_LONG_PAGE }, () => NOT_STARTED),
  );
  gone = undefined;
  haveTradedPlaces = false;
  reads = 0;
});

function withTwoTraded<Book>(books: readonly Book[]): Book[] {
  const [first, second] = TRADING_PLACES;
  return books.map((book, index) =>
    index === first
      ? (books[second] ?? book)
      : index === second
        ? (books[first] ?? book)
        : book,
  );
}

const SHELF_BACKEND = {
  ...DEFAULT_BACKEND,
  seriesOverview: (id: string) => shelf.backend().seriesOverview(id),
  seriesBooks: async (
    ...asked: Parameters<typeof DEFAULT_BACKEND.seriesBooks>
  ) => {
    reads += 1;
    const listed = await shelf.backend().seriesBooks(...asked);
    const books = listed.books.filter(({ id }) => id !== gone);
    return {
      ...listed,
      books: haveTradedPlaces ? withTwoTraded(books) : books,
    };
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

interface Swipe {
  readonly from: number;
  readonly sign: number;
}

/** Swipes a book's row all the way across, leaves the finger down and returns where the row was. */
async function swipeAndHold(
  page: Page,
  hand: Hand,
  index: number,
  { from, sign }: Swipe,
): Promise<Box> {
  await page.goto(`/series/${SERIES_ID}`);
  const row = rowOf(page, index);
  await row.evaluate((one) => {
    one.scrollIntoView({ block: "center" });
  });
  await settle(row);
  const box = await boxOf(row);
  const start = { x: box.x + box.width * from, y: box.y + box.height / 2 };
  await hand.down(FINGER, start);
  for (const along of SWIPE_STEPS) {
    await hand.move(FINGER, {
      x: start.x + sign * box.width * along,
      y: start.y,
    });
  }
  await expect
    .poll(async () => (await boxOf(row.locator("[data-swiped]"))).x)
    .not.toBe(box.x);
  return box;
}

async function readAgain(page: Page): Promise<void> {
  const before = reads;
  await emitFakeEvent(page, "library-changed");
  await expect.poll(() => reads).toBeGreaterThan(before);
  await framesPassed(page);
}

function changedBooks(): string[] {
  return [
    ...shelf.marked.flatMap(({ books }) => books),
    ...shelf.bookmarked.map(({ book }) => book),
  ];
}

for (const { look, swipes } of LOOKS) {
  test.describe(`with the ${look} look`, () => {
    test.use({
      backend: { ...SHELF_BACKEND, appInfo: () => fakeAppInfo(look) },
    });

    for (const { towards, ...across } of swipes) {
      test(`leaves the next book alone when the one swiped ${towards} goes away under the finger`, async ({
        page,
        browserName,
      }) => {
        const hand = await handOn(page, browserName);
        const { y } = await swipeAndHold(page, hand, 0, across);

        gone = shelf.idOf(0);
        await readAgain(page);
        await expect(rowOf(page, 0)).toHaveCount(0);
        const next = rowOf(page, 1);
        await expect.poll(async () => (await boxOf(next)).y).toBeCloseTo(y, 0);
        await hand.up(FINGER);

        await settle(next);
        expect(changedBooks()).toEqual([]);
      });

      test(`changes the book swiped ${towards} while the list is read again`, async ({
        page,
        browserName,
      }) => {
        const hand = await handOn(page, browserName);
        await swipeAndHold(page, hand, 0, across);

        await readAgain(page);
        await hand.up(FINGER);

        await expect.poll(changedBooks).toEqual([shelf.idOf(0)]);
      });

      for (const index of TRADING_PLACES) {
        test(`changes no other book when book ${String(index + 1)}, swiped ${towards}, trades places under the finger`, async ({
          page,
          browserName,
        }) => {
          const hand = await handOn(page, browserName);
          const { y } = await swipeAndHold(page, hand, index, across);

          haveTradedPlaces = true;
          await readAgain(page);
          const other = TRADING_PLACES.find((place) => place !== index) ?? 0;
          await expect
            .poll(async () => (await boxOf(rowOf(page, other))).y)
            .toBeCloseTo(y, 0);
          await hand.up(FINGER);

          await settle(page.getByRole("list", { name: "Books" }));
          await framesPassed(page);
          expect(
            changedBooks().filter((book) => book !== shelf.idOf(index)),
          ).toEqual([]);
        });
      }
    }
  });
}
