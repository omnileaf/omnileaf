import { expect, test } from "vitest";

import type { NumberRange, VolumesRead } from "#lib/ipc/bindings.ts";

import {
  countedByVolumes,
  howFarThrough,
  longStripWhere,
  placeInChapter,
  SERIES_CONTINUE_WORDS,
  unbrokenReadingTime,
  VOLUME_CONTINUE_WORDS,
  withSeriesTimeLeft,
} from "./continue-card.ts";

function seriesOf(
  volumesRead: VolumesRead | null,
  missingVolumes: NumberRange[] = [],
) {
  return {
    upNext: null,
    bookCount: 20,
    readCount: 10,
    secondsLeft: null,
    volumesRead,
    missingVolumes,
  };
}

test("counts a volume's read chapters", () => {
  const counted = VOLUME_CONTINUE_WORDS.readCount({ read: 2, total: 8 });

  expect(counted).toBe("2 of 8 chapters read");
});

test("counts a volume of one chapter in the singular", () => {
  const counted = VOLUME_CONTINUE_WORDS.readCount({ read: 1, total: 1 });

  expect(counted).toBe("1 of 1 chapter read");
});

test("says every chapter in a volume is read and where new ones show up", () => {
  const said = [
    VOLUME_CONTINUE_WORDS.allRead(),
    VOLUME_CONTINUE_WORDS.allReadBody(),
  ];

  expect(said).toEqual([
    "You’ve read every chapter in this volume",
    "New chapters in its folder show up here.",
  ]);
});

test("counts a series holding volumes by its volumes read", () => {
  const { progress, words } = countedByVolumes(
    seriesOf({ volumes: 12, read: 9 }),
  );

  expect([
    progress.readCount,
    progress.bookCount,
    words.readCount({ read: progress.readCount, total: progress.bookCount }),
  ]).toEqual([9, 12, "9 of 12 volumes read"]);
});

test("counts a gap's volumes in the series' volumes, as the volumes heading does", () => {
  const { progress, words } = countedByVolumes(
    seriesOf({ volumes: 10, read: 7 }, [{ first: 4, last: 5 }]),
  );

  expect(
    words.readCount({ read: progress.readCount, total: progress.bookCount }),
  ).toBe("7 of 12 volumes read");
});

test("counts every volume in the folder read against the series' volumes, gap included", () => {
  const { progress, words } = countedByVolumes(
    seriesOf({ volumes: 10, read: 10 }, [{ first: 4, last: 5 }]),
  );

  expect([
    progress.readCount,
    progress.bookCount,
    words.readCount({ read: progress.readCount, total: progress.bookCount }),
  ]).toEqual([10, 12, "10 of 12 volumes read"]);
});

test("counts one volume in the singular", () => {
  const { words } = countedByVolumes(seriesOf({ volumes: 1, read: 0 }));

  expect(words.readCount({ read: 0, total: 1 })).toBe("0 of 1 volume read");
});

test("counts a series without volumes by every book read", () => {
  const series = seriesOf(null);

  const counted = countedByVolumes(series);

  expect(counted).toEqual({ progress: series, words: SERIES_CONTINUE_WORDS });
});

test.each([
  [0, "just started"],
  [0.1199, "just started"],
  [0.12, "a quarter in"],
  [0.3699, "a quarter in"],
  [0.37, "halfway"],
  [0.6199, "halfway"],
  [0.62, "three quarters in"],
  [0.8699, "three quarters in"],
  [0.87, "nearly done"],
  [1, "nearly done"],
])("says a long strip read %f of the way through is %s", (share, words) => {
  expect(howFarThrough(share)).toBe(words);
});

test.each([
  [1, 1, "halfway"],
  [1, 2, "a quarter in"],
  [2, 2, "three quarters in"],
  [1, 3, "a quarter in"],
  [2, 3, "halfway"],
  [3, 3, "three quarters in"],
  [1, 8, "just started"],
  [4, 8, "halfway"],
  [8, 8, "nearly done"],
  [1, 64, "just started"],
  [32, 64, "halfway"],
  [64, 64, "nearly done"],
])(
  "places page %i of a %i-page long strip chapter as %s",
  (page, pages, words) => {
    expect(placeInChapter(page, pages)).toBe(words);
  },
);

test("says no place in a chapter of no pages", () => {
  expect(placeInChapter(1, 0)).toBeUndefined();
});

test("says how far into a long strip's chapter reading has got", () => {
  expect(longStripWhere("Chapter 138", 33, 64)).toBe("Chapter 138, halfway");
});

test("says the page of a long strip's chapter whose pages aren't counted", () => {
  expect([
    longStripWhere("Chapter 138", 41, null),
    longStripWhere("Chapter 138", 41, 0),
  ]).toEqual(["Chapter 138, page 41", "Chapter 138, page 41"]);
});

test("names only the chapter of a long strip when no page is known", () => {
  expect(longStripWhere("Chapter 138", null, 64)).toBe("Chapter 138");
});

test("says about how long the series has left, or less than a minute", () => {
  const words = [2 * 3600 + 40 * 60, 60, 59, 0].map((seconds) =>
    withSeriesTimeLeft("page 14 of 192", seconds),
  );

  expect(words).toEqual([
    "page 14 of 192 · about 2 h 40 min left in the series",
    "page 14 of 192 · about 1 min left in the series",
    "page 14 of 192 · less than a minute left in the series",
    "page 14 of 192 · less than a minute left in the series",
  ]);
});

test("keeps the hours and minutes left together where the line may break", () => {
  const words = withSeriesTimeLeft(
    "page 14 of 192",
    2 * 3600 + 40 * 60,
    unbrokenReadingTime,
  );

  expect(words).toBe("page 14 of 192 · about 2 h 40 min left in the series");
});
