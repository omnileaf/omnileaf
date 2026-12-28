import { expect, test } from "vitest";

import { readOn } from "./history-fixture.ts";
import { historySeries } from "./history-series.ts";

test("collects the day's books by series identity in newest-first history", () => {
  const latest = readOn(1, 1, 20);
  const other = readOn(2, 2, 20);
  const older = readOn(3, 1, 20);
  const yesterday = readOn(4, 1, 19);

  const rows = historySeries([latest, other, older, yesterday]);

  expect(rows.map(({ latest, entries }) => [latest, entries])).toEqual([
    [latest, [latest, older]],
    [other, [other]],
    [yesterday, [yesterday]],
  ]);
  expect(new Set(rows.map(({ key }) => key)).size).toBe(3);
  expect(historySeries([latest]).map(({ key }) => key)).toEqual([rows[0]?.key]);
});

test("names the book read last, wherever the series lists it", () => {
  const held = readOn(1, 1, 20, 100);
  const readLast = readOn(2, 1, 20, 200);

  const [row] = historySeries([held, readLast]);

  expect(row?.latest).toEqual(readLast);
  expect(row?.entries).toEqual([held, readLast]);
});
