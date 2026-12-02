import { expect, test } from "vitest";

import {
  cellsAround,
  drawnAfter,
  edgesAround,
  isKeepingAPage,
  isSameSpread,
  type PagesState,
  spreadToHold,
  type SpreadsInView,
} from "./page-cells";

const SINGLES = [[0], [1], [2], [3], [4], [5], [6]];
const PAIRS = [[0], [1, 2], [3, 4], [5, 6], [7, 8]];

const SLIDING = 1;
const CUTTING = 0;

function resting(at: number): SpreadsInView {
  return { at, low: at, high: at, reach: SLIDING };
}

test("places each kept page's spread by how many turns away it is", () => {
  const cells = cellsAround(SINGLES, resting(2), [1, 2, 3, 4]);

  expect(cells).toEqual([
    { spread: [1], offset: -1 },
    { spread: [2], offset: 0 },
    { spread: [3], offset: 1 },
    { spread: [4], offset: 2 },
  ]);
});

test("keeps the whole spread on either side, even past the kept pages", () => {
  const cells = cellsAround(PAIRS, resting(2), [2, 3, 4]);

  expect(cells).toEqual([
    { spread: [1, 2], offset: -1 },
    { spread: [3, 4], offset: 0 },
    { spread: [5, 6], offset: 1 },
  ]);
});

test("keeps every spread a run of turns passed through until it settles", () => {
  const cells = cellsAround(
    SINGLES,
    { at: 4, low: 2, high: 4, reach: SLIDING },
    [3, 4, 5],
  );

  expect(cells).toEqual([
    { spread: [1], offset: -3 },
    { spread: [2], offset: -2 },
    { spread: [3], offset: -1 },
    { spread: [4], offset: 0 },
    { spread: [5], offset: 1 },
  ]);
});

test("puts the last spread one turn back from past the end", () => {
  const cells = cellsAround(SINGLES, resting(SINGLES.length), [5, 6]);

  expect(cells).toEqual([
    { spread: [5], offset: -2 },
    { spread: [6], offset: -1 },
  ]);
});

test("has nothing before the first spread", () => {
  const cells = cellsAround(
    SINGLES,
    { at: 0, low: -1, high: 0, reach: SLIDING },
    [0, 1],
  );

  expect(cells).toEqual([
    { spread: [0], offset: 0 },
    { spread: [1], offset: 1 },
  ]);
});

test("keeps no spread beside the one a cut holds on screen", () => {
  const cells = cellsAround(
    SINGLES,
    { at: 5, low: 1, high: 1, reach: CUTTING },
    [4, 5, 6],
  );

  expect(cells).toEqual([
    { spread: [1], offset: -4 },
    { spread: [4], offset: -1 },
    { spread: [5], offset: 0 },
    { spread: [6], offset: 1 },
  ]);
});

test("keeps a page past either end only while it is on screen or a turn away", () => {
  const edges = edgesAround([-1, SINGLES.length, SINGLES.length + 1], {
    at: SINGLES.length - 1,
    low: SINGLES.length - 1,
    high: SINGLES.length - 1,
    reach: SLIDING,
  });

  expect(edges).toEqual([{ at: SINGLES.length, offset: 1 }]);
});

test("keeps the pages past the end a run of turns passed through", () => {
  const edges = edgesAround([-1, SINGLES.length, SINGLES.length + 1], {
    at: SINGLES.length + 1,
    low: SINGLES.length - 1,
    high: SINGLES.length + 1,
    reach: SLIDING,
  });

  expect(edges).toEqual([
    { at: SINGLES.length, offset: -1 },
    { at: SINGLES.length + 1, offset: 0 },
  ]);
});

test("places the page before the first spread one turn back", () => {
  const edges = edgesAround([-1, SINGLES.length], {
    at: 0,
    low: -1,
    high: 0,
    reach: SLIDING,
  });

  expect(edges).toEqual([{ at: -1, offset: -1 }]);
});

test("keeps no page past the end beside the spread a cut holds on screen", () => {
  const edges = edgesAround([SINGLES.length], {
    at: SINGLES.length - 1,
    low: SINGLES.length - 1,
    high: SINGLES.length - 1,
    reach: CUTTING,
  });

  expect(edges).toEqual([]);
});

function pagesWhere({
  ready,
  drawn,
}: {
  ready: readonly number[];
  drawn: readonly number[];
}): PagesState {
  return {
    isReady: (index) => ready.includes(index) || drawn.includes(index),
    isDrawn: (index) => drawn.includes(index),
  };
}

const TURNED_FROM_2_TO_5 = cellsAround(SINGLES, resting(5), [2, 4, 5, 6]);

test("takes two spreads of the same pages for the same spread", () => {
  expect(isSameSpread([3, 4], [3, 4])).toBe(true);
  expect(isSameSpread([3, 4], [3])).toBe(false);
  expect(isSameSpread([3], [4])).toBe(false);
});

test("holds the spread drawn last while the one turned to is on its way", () => {
  const held = spreadToHold(
    TURNED_FROM_2_TO_5,
    { drawn: [2], isAtRest: true },
    pagesWhere({ ready: [], drawn: [2] }),
  );

  expect(held).toEqual([2]);
});

test("holds the pair drawn last as the cells keep it", () => {
  const cells = cellsAround(PAIRS, resting(3), [1, 2, 5, 6]);

  const held = spreadToHold(
    cells,
    { drawn: [1, 2], isAtRest: true },
    pagesWhere({ ready: [], drawn: [1, 2] }),
  );

  expect(held).toBe(PAIRS[1]);
});

test("holds nothing once the spread turned to is ready", () => {
  const held = spreadToHold(
    TURNED_FROM_2_TO_5,
    { drawn: [2], isAtRest: true },
    pagesWhere({ ready: [5], drawn: [2] }),
  );

  expect(held).toBeUndefined();
});

test("holds nothing while the pages move", () => {
  const held = spreadToHold(
    TURNED_FROM_2_TO_5,
    { drawn: [2], isAtRest: false },
    pagesWhere({ ready: [], drawn: [2] }),
  );

  expect(held).toBeUndefined();
});

test("holds nothing when nothing is drawn", () => {
  const held = spreadToHold(
    TURNED_FROM_2_TO_5,
    { drawn: undefined, isAtRest: true },
    pagesWhere({ ready: [], drawn: [] }),
  );

  expect(held).toBeUndefined();
});

test("holds no page that is ready but not drawn, as a failed one", () => {
  const held = spreadToHold(
    TURNED_FROM_2_TO_5,
    { drawn: [2], isAtRest: true },
    pagesWhere({ ready: [2], drawn: [] }),
  );

  expect(held).toBeUndefined();
});

test("holds no spread the cells no longer keep", () => {
  const held = spreadToHold(
    TURNED_FROM_2_TO_5,
    { drawn: [1], isAtRest: true },
    pagesWhere({ ready: [], drawn: [1] }),
  );

  expect(held).toBeUndefined();
});

test("holds nothing past the pages", () => {
  const cells = cellsAround(SINGLES, resting(SINGLES.length), [5, 6]);

  const held = spreadToHold(
    cells,
    { drawn: [6], isAtRest: true },
    pagesWhere({ ready: [], drawn: [6] }),
  );

  expect(held).toBeUndefined();
});

test("takes the spread turned to as drawn once it is drawn", () => {
  const drawn = drawnAfter(
    TURNED_FROM_2_TO_5,
    [2],
    pagesWhere({ ready: [], drawn: [2, 5] }),
  );

  expect(drawn).toEqual([5]);
});

test("keeps the spread drawn last while the one turned to is on its way", () => {
  const drawn = drawnAfter(
    TURNED_FROM_2_TO_5,
    [2],
    pagesWhere({ ready: [], drawn: [2] }),
  );

  expect(drawn).toEqual([2]);
});

test("drops the spread drawn last once the one turned to fails", () => {
  const drawn = drawnAfter(
    TURNED_FROM_2_TO_5,
    [2],
    pagesWhere({ ready: [5], drawn: [2] }),
  );

  expect(drawn).toBeUndefined();
});

test("keeps the spread drawn last past the pages", () => {
  const cells = cellsAround(SINGLES, resting(SINGLES.length), [5, 6]);

  const drawn = drawnAfter(cells, [6], pagesWhere({ ready: [], drawn: [6] }));

  expect(drawn).toEqual([6]);
});

test("keeps the same held spread through further turns onto pages on their way", () => {
  const turnedOnAgain = cellsAround(SINGLES, resting(6), [2, 5, 6]);
  const kept = { drawn: [2], isAtRest: true };
  const pages = pagesWhere({ ready: [], drawn: [2] });

  const first = spreadToHold(TURNED_FROM_2_TO_5, kept, pages);
  const second = spreadToHold(turnedOnAgain, kept, pages);

  expect(second).toBe(first);
});

test("keeps the pair drawn last while one page of the pair turned to is still on its way", () => {
  const cells = cellsAround(PAIRS, resting(2), [1, 2, 3, 4]);

  const drawn = drawnAfter(cells, [1, 2], {
    isReady: (index) => index !== 3,
    isDrawn: (index) => index === 1 || index === 2,
  });

  expect(drawn).toEqual([1, 2]);
});

test("drops the pair drawn last once the pair turned to has arrived with one page failed", () => {
  const cells = cellsAround(PAIRS, resting(2), [1, 2, 3, 4]);

  const drawn = drawnAfter(cells, [1, 2], {
    isReady: () => true,
    isDrawn: (index) => index !== 4,
  });

  expect(drawn).toBeUndefined();
});

test("has nothing drawn while a book's first page is on its way", () => {
  const cells = cellsAround(SINGLES, resting(0), [0, 1]);

  const drawn = drawnAfter(
    cells,
    undefined,
    pagesWhere({ ready: [], drawn: [] }),
  );

  expect(drawn).toBeUndefined();
});

test("takes a book's first page as drawn once it is drawn", () => {
  const cells = cellsAround(SINGLES, resting(0), [0, 1]);

  const drawn = drawnAfter(
    cells,
    undefined,
    pagesWhere({ ready: [], drawn: [0] }),
  );

  expect(drawn).toBe(SINGLES[0]);
});

test("keeps a page while the one turned to is on its way", () => {
  expect(
    isKeepingAPage(
      TURNED_FROM_2_TO_5,
      [2],
      pagesWhere({ ready: [], drawn: [2] }),
    ),
  ).toBe(true);
});

test("counts a kept page that is no longer drawn, as it stays loaded", () => {
  expect(
    isKeepingAPage(
      TURNED_FROM_2_TO_5,
      [2],
      pagesWhere({ ready: [], drawn: [] }),
    ),
  ).toBe(true);
});

test("keeps no page once the one turned to is ready", () => {
  expect(
    isKeepingAPage(
      TURNED_FROM_2_TO_5,
      [2],
      pagesWhere({ ready: [5], drawn: [2] }),
    ),
  ).toBe(false);
});

test("keeps no page when nothing is drawn", () => {
  expect(
    isKeepingAPage(
      TURNED_FROM_2_TO_5,
      undefined,
      pagesWhere({ ready: [], drawn: [] }),
    ),
  ).toBe(false);
});
