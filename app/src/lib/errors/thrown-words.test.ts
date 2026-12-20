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

test("says nothing was given for undefined and null", () => {
  expect([thrownWords(undefined), thrownWords(null)]).toEqual([
    "Nothing was thrown (undefined)",
    "Nothing was thrown (null)",
  ]);
});

test("names only the kind of an object that isn't a core failure, never its fields", () => {
  const holdingAPath = {
    title: "Sample Series 03",
    path: "/home/someone/comics/Sample Series 03/v01.cbz",
    message: "couldn't open /home/someone/comics",
  };

  expect(thrownWords(holdingAPath)).toBe("Thrown: an object");
});

test("names only the kind of anything else thrown", () => {
  function refusedWrite(): void {}

  expect([
    thrownWords(42),
    thrownWords(false),
    thrownWords(Symbol("lost")),
    thrownWords(refusedWrite),
    thrownWords(["a", "b"]),
  ]).toEqual([
    "Thrown: a number",
    "Thrown: a boolean",
    "Thrown: a symbol",
    "Thrown: a function",
    "Thrown: an array",
  ]);
});

test("names a circular object by its kind without writing it out", () => {
  const looped: Record<string, unknown> = {};
  looped["self"] = looped;

  expect(thrownWords(looped)).toBe("Thrown: an object");
});

test("never throws, even for an error whose message can't be read", () => {
  const unreadable = new Error("hidden");
  Object.defineProperty(unreadable, "message", {
    get: () => {
      throw new Error("no reading this");
    },
  });

  expect(thrownWords(unreadable)).toBe(
    "A thrown value that can't be described",
  );
});

test("never throws for an object whose fields can't be read", () => {
  const unreadable = new Proxy(
    {},
    {
      ownKeys: () => {
        throw new Error("no listing these");
      },
    },
  );

  expect(thrownWords(unreadable)).toBe(
    "A thrown value that can't be described",
  );
});

test("never answers with [object Object]", () => {
  const values: unknown[] = [{}, Object.create(null), { toString: undefined }];

  expect(values.map(thrownWords)).not.toContain("[object Object]");
});
