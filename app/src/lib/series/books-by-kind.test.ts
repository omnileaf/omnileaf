import { expect, test } from "vitest";

import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";

import { booksByKind, countsByKind } from "./books-by-kind.ts";

test("counts a series of volumes, chapters and specials kind by kind", () => {
  const counted = booksByKind({
    bookCount: 20,
    sections: [
      { section: "volumes", bookCount: 12, readCount: 0 },
      { section: "chapters", bookCount: 6, readCount: 0 },
      { section: "specials", bookCount: 2, readCount: 0 },
    ],
    volumesRead: { volumes: 12, read: 9 },
    missingVolumes: [],
  });

  expect(counted).toBe("12 volumes · 6 chapters · 2 specials");
});

test("counts a gap's volumes with the volumes, as the volumes heading does", () => {
  const counted = booksByKind({
    bookCount: 10,
    sections: [{ section: "volumes", bookCount: 10, readCount: 7 }],
    volumesRead: { volumes: 10, read: 7 },
    missingVolumes: [{ first: 4, last: 5 }],
  });

  expect(counted).toBe("12 volumes");
});

test("counts the volumes a series' chapters are filed in, not the chapters", () => {
  const counted = booksByKind({
    bookCount: 24,
    sections: [{ section: "volumes", bookCount: 24, readCount: 0 }],
    volumesRead: { volumes: 3, read: 1 },
    missingVolumes: [],
  });

  expect(counted).toBe("3 volumes");
});

test("counts a series of one kind by that kind", () => {
  const counted = booksByKind({
    bookCount: 142,
    sections: [{ section: "chapters", bookCount: 142, readCount: 0 }],
    volumesRead: null,
    missingVolumes: [],
  });

  expect(counted).toBe("142 chapters");
});

test("counts books when no book is placed by number", () => {
  const counted = booksByKind({
    bookCount: 3,
    sections: [],
    volumesRead: null,
    missingVolumes: [],
  });

  expect(counted).toBe("3 books");
});

test("counts books when some books are placed by no number", () => {
  const counted = booksByKind({
    bookCount: 5,
    sections: [{ section: "volumes", bookCount: 3, readCount: 0 }],
    volumesRead: { volumes: 3, read: 0 },
    missingVolumes: [],
  });

  expect(counted).toBe("5 books");
});

test.each<[Platform, WidthClass, boolean]>([
  ["android", "compact", true],
  ["android", "expanded", true],
  ["linux", "expanded", true],
  ["linux", "medium", false],
  ["windows", "expanded", false],
  ["macos", "expanded", false],
  ["ios", "compact", false],
])(
  "says whether %s counts by kind in a %s window",
  (platform, width, counts) => {
    expect(countsByKind(platform, width)).toBe(counts);
  },
);
