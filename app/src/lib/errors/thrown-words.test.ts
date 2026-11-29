import { expect, test } from "vitest";

import { thrownWords } from "./thrown-words.ts";

test("names an error by its kind and message", () => {
  expect(thrownWords(new TypeError("page is undefined"))).toBe(
    "TypeError: page is undefined",
  );
});

test("gives a string as it is", () => {
  expect(thrownWords("the folder went away")).toBe("the folder went away");
});

test("gives a core failure its code and message", () => {
  const failure = { code: "labelsNotKept", message: "the disk is full" };

  expect(thrownWords(failure)).toBe("labelsNotKept: the disk is full");
});

test("gives a failure with only a message its message", () => {
  expect(thrownWords({ message: "the write was refused" })).toBe(
    "the write was refused",
  );
});

test("gives a failure with only a code its code", () => {
  expect(thrownWords({ code: "internal" })).toBe("internal");
});

test("says nothing was given for undefined and null", () => {
  expect([thrownWords(undefined), thrownWords(null)]).toEqual([
    "Nothing was thrown (undefined)",
    "Nothing was thrown (null)",
  ]);
});

test("spells out a plain object rather than calling it an object", () => {
  expect(thrownWords({ page: 3, isRead: false })).toBe(
    '{"page":3,"isRead":false}',
  );
});

test("says an object that writes out as nothing can't be written out", () => {
  expect(thrownWords({ toJSON: () => undefined })).toBe(
    "An object that can't be written out",
  );
});

test("names an object that can't be spelled out by its kind", () => {
  const looped: Record<string, unknown> = {};
  looped["self"] = looped;

  expect(thrownWords(looped)).toBe("An object that can't be written out");
});

test("gives a number, a boolean or a symbol as text", () => {
  expect([
    thrownWords(42),
    thrownWords(false),
    thrownWords(Symbol("lost")),
  ]).toEqual(["42", "false", "Symbol(lost)"]);
});

test("names a function by its name", () => {
  function refusedWrite(): void {}

  expect(thrownWords(refusedWrite)).toBe("A function named refusedWrite");
});

test("never answers with [object Object]", () => {
  const values: unknown[] = [
    {},
    Object.create(null),
    { toString: undefined },
    [],
    new Map(),
  ];

  expect(values.map(thrownWords)).not.toContain("[object Object]");
});
