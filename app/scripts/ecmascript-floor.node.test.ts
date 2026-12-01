import { expect, test } from "vitest";

import { newerThanTheFloor } from "./ecmascript-floor.ts";

test("names an API the floor's engine lacks", () => {
  expect(
    newerThanTheFloor("export const grouped = Map.groupBy([1], (n) => n);"),
  ).toEqual(["1:24 ES2024 'Map.groupBy' is forbidden."]);
});

test("names syntax the floor's engine cannot parse", () => {
  expect(newerThanTheFloor("export const letters = /[\\p{L}--a]/v;")).toEqual([
    "1:24 ES2024 RegExp 'v' flag is forbidden.",
  ]);
});

test("passes the APIs the floor's engine has", () => {
  expect(
    newerThanTheFloor(
      "export const kept = [Object.hasOwn({}, 'a'), [1].at(-1), structuredClone({}), [1].findLast(Boolean), [2, 1].toSorted()];",
    ),
  ).toEqual([]);
});

test("passes the base64 methods devalue only calls once it has found them", () => {
  expect(
    newerThanTheFloor(
      "export const encode = (buffer) => new Uint8Array(buffer).toBase64(); export const decode = (text) => Uint8Array.fromBase64(text).buffer;",
    ),
  ).toEqual([]);
});
