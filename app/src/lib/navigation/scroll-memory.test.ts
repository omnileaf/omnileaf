import { expect, test } from "vitest";

import { REMEMBERED_PLACES_LIMIT, ScrollMemory } from "./scroll-memory";

const LIBRARY = new URL("https://omnileaf.test/");
const SERIES = new URL("https://omnileaf.test/series/a");
const OLDEST = new URL("https://omnileaf.test/series/oldest");
const FIRST_ENTRY = 1;
const SECOND_ENTRY = 2;
const LEFT_AT = {
  top: 1200,
  anchor: { href: "/series/a", offset: 300 },
} as const;
const LEFT_LATER_AT = { top: 40, anchor: undefined } as const;

test("brings a screen back where it was left when history goes back to it", () => {
  const memory = new ScrollMemory();

  memory.leave(FIRST_ENTRY, LIBRARY, LEFT_AT);

  expect(memory.placeToRestore("popstate", FIRST_ENTRY, LIBRARY)).toBe(LEFT_AT);
});

test("opens a screen reached by a link at its top, whatever it was left at", () => {
  const memory = new ScrollMemory();

  memory.leave(FIRST_ENTRY, LIBRARY, LEFT_AT);

  expect(memory.placeToRestore("link", FIRST_ENTRY, LIBRARY)).toBeUndefined();
});

test("has nothing to restore on an entry it never left, though the same page was left on another", () => {
  const memory = new ScrollMemory();

  memory.leave(FIRST_ENTRY, LIBRARY, LEFT_AT);

  expect(
    memory.placeToRestore("popstate", SECOND_ENTRY, LIBRARY),
  ).toBeUndefined();
});

test("hands a place back once, so a later visit to the same page keeps its own", () => {
  const memory = new ScrollMemory();
  memory.leave(FIRST_ENTRY, LIBRARY, LEFT_AT);

  memory.placeToRestore("popstate", FIRST_ENTRY, LIBRARY);

  expect(
    memory.placeToRestore("popstate", FIRST_ENTRY, LIBRARY),
  ).toBeUndefined();
});

function pageUrl(number: number): URL {
  return new URL(`https://omnileaf.test/page/${String(number)}`);
}

function entryOf(number: number): number {
  return FIRST_ENTRY + 1 + number;
}

function leavePages(memory: ScrollMemory, count: number): void {
  for (let number = 0; number < count; number += 1) {
    memory.leave(entryOf(number), pageUrl(number), LEFT_AT);
  }
}

test("forgets the place left longest ago once it holds more than its limit", () => {
  const memory = new ScrollMemory();
  memory.leave(FIRST_ENTRY, OLDEST, LEFT_AT);
  leavePages(memory, REMEMBERED_PLACES_LIMIT);

  expect(
    memory.placeToRestore("popstate", FIRST_ENTRY, OLDEST),
  ).toBeUndefined();
  expect(memory.placeToRestore("popstate", entryOf(0), pageUrl(0))).toBe(
    LEFT_AT,
  );
});

test("keeps a page left again over pages left before it", () => {
  const memory = new ScrollMemory();
  memory.leave(FIRST_ENTRY, OLDEST, LEFT_AT);
  leavePages(memory, REMEMBERED_PLACES_LIMIT - 1);
  memory.leave(FIRST_ENTRY, OLDEST, LEFT_AT);

  memory.leave(
    entryOf(REMEMBERED_PLACES_LIMIT),
    pageUrl(REMEMBERED_PLACES_LIMIT),
    LEFT_AT,
  );

  expect(memory.placeToRestore("popstate", FIRST_ENTRY, OLDEST)).toBe(LEFT_AT);
  expect(
    memory.placeToRestore("popstate", entryOf(0), pageUrl(0)),
  ).toBeUndefined();
});

test("keeps apart two visits to the same page, each with its own entry in history", () => {
  const memory = new ScrollMemory();
  memory.leave(FIRST_ENTRY, SERIES, LEFT_AT);
  memory.leave(SECOND_ENTRY, SERIES, LEFT_LATER_AT);

  const restored = [
    memory.placeToRestore("popstate", SECOND_ENTRY, SERIES),
    memory.placeToRestore("popstate", FIRST_ENTRY, SERIES),
  ];

  expect(restored).toEqual([LEFT_LATER_AT, LEFT_AT]);
});

test("restores nothing on an entry that now shows another page", () => {
  const memory = new ScrollMemory();
  memory.leave(FIRST_ENTRY, LIBRARY, LEFT_AT);

  expect(
    memory.placeToRestore("popstate", FIRST_ENTRY, SERIES),
  ).toBeUndefined();
});

test("takes the place a page was left at last, whichever entry it was on", () => {
  const memory = new ScrollMemory();
  memory.leave(SECOND_ENTRY, LIBRARY, LEFT_AT);
  memory.leave(FIRST_ENTRY, LIBRARY, LEFT_LATER_AT);

  expect(memory.take(LIBRARY)).toBe(LEFT_LATER_AT);
});
