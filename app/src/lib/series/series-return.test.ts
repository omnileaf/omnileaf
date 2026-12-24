import { expect, test } from "vitest";

import { SeriesReturn, type SeriesScreen } from "./series-return";

const SERIES = "0190a3e4-0000-8000-8000-0000000000a4";
const ANOTHER_SERIES = "0190a3e4-0000-8000-8000-0000000000a5";
const SCREEN: SeriesScreen = {
  shown: { kind: "missing" },
  books: undefined,
  adultTreatment: undefined,
  keepsDetailEdits: false,
  keepsLabels: true,
};

test("hands the series left for a book back when history goes back to it", () => {
  const series = new SeriesReturn();
  series.keep(SERIES, SCREEN);

  expect(series.take("popstate", SERIES)).toBe(SCREEN);
});

test("has nothing for a series opened afresh, nor for a way back after that", () => {
  const series = new SeriesReturn();
  series.keep(SERIES, SCREEN);

  const taken = [series.take("link", SERIES), series.take("popstate", SERIES)];

  expect(taken).toEqual([undefined, undefined]);
});

test("has nothing for another series than the one left", () => {
  const series = new SeriesReturn();
  series.keep(SERIES, SCREEN);

  expect(series.take("popstate", ANOTHER_SERIES)).toBeUndefined();
});
