import { expect, test } from "vitest";

import { booksByKind } from "./books-by-kind.ts";

test("counts a series of volumes, chapters and specials kind by kind", () => {
  const counted = booksByKind({
    bookCount: 20,
    sections: [
      { section: "volumes", bookCount: 12, readCount: 9 },
      { section: "chapters", bookCount: 6, readCount: 0 },
      { section: "specials", bookCount: 2, readCount: 0 },
    ],
  });

  expect(counted).toBe("12 volumes · 6 chapters · 2 specials");
});

test("counts a series of one kind by that kind", () => {
  const counted = booksByKind({
    bookCount: 142,
    sections: [{ section: "chapters", bookCount: 142, readCount: 137 }],
  });

  expect(counted).toBe("142 chapters");
});

test("counts books when no book is placed by number", () => {
  const counted = booksByKind({ bookCount: 3, sections: [] });

  expect(counted).toBe("3 books");
});

test("counts books when some books are placed by no number", () => {
  const counted = booksByKind({
    bookCount: 5,
    sections: [{ section: "volumes", bookCount: 3, readCount: 0 }],
  });

  expect(counted).toBe("5 books");
});
