import { expect, test } from "vitest";

import { ON_THE_CLIENT_BUILD } from "./client-build.ts";
import {
  ecmascriptFloor,
  floorReport,
  newerThanTheFloor,
} from "./ecmascript-floor.ts";

test("names an API the floor's engine lacks", () => {
  expect(
    newerThanTheFloor("export const grouped = Map.groupBy([1], (n) => n);"),
  ).toEqual(["1:24 ES2024 'Map.groupBy' is forbidden. (es-x/no-map-groupby)"]);
});

test("names syntax the floor's engine cannot parse", () => {
  expect(newerThanTheFloor("export const letters = /[\\p{L}--a]/v;")).toEqual([
    "1:24 ES2024 RegExp 'v' flag is forbidden. (es-x/no-regexp-v-flag)",
  ]);
});

test("names a set operation on a value whose type it cannot see", () => {
  expect(
    newerThanTheFloor("export const join = (a, b) => a.union(b);"),
  ).toEqual([
    "1:31 ES2025 'Set.prototype.union' method is forbidden. (es-x/no-set-prototype-union)",
  ]);
});

test("names a string method on a value whose type it cannot see", () => {
  expect(
    newerThanTheFloor("export const isWhole = (s) => s.isWellFormed();"),
  ).toEqual([
    "1:31 ES2024 'String.prototype.isWellFormed' method is forbidden. (es-x/no-string-prototype-iswellformed)",
  ]);
});

test("passes a set operation the code checks for before calling", () => {
  expect(
    newerThanTheFloor(
      'export const joined = (s) => { if (typeof s.union === "function") return s.union(s); return s; };',
    ),
  ).toEqual([]);
});

test("passes an iterator-helper name on a value whose type it cannot see", () => {
  expect(
    newerThanTheFloor("export const same = (xs) => xs.map((x) => x);"),
  ).toEqual([]);
});

test("passes a resize call on a value whose type it cannot see", () => {
  expect(
    newerThanTheFloor("export const fit = (chart) => chart.resize();"),
  ).toEqual([]);
});

test("names a resizable buffer at its constructor", () => {
  expect(
    newerThanTheFloor(
      "export const buffer = new ArrayBuffer(8, { maxByteLength: 16 });",
    ),
  ).toEqual([
    "1:42 ES2024 Resizable ArrayBuffer is forbidden. (es-x/no-resizable-and-growable-arraybuffers)",
  ]);
});

test("names a buffer transfer on a value whose type it cannot see", () => {
  expect(
    newerThanTheFloor("export const moved = (buf) => buf.transfer();"),
  ).toEqual([
    "1:31 ES2024 'ArrayBuffer.prototype.transfer' method is forbidden. (es-x/no-arraybuffer-prototype-transfer)",
  ]);
});

test("passes the APIs the floor's engine has", () => {
  expect(
    newerThanTheFloor(
      "export const kept = [Object.hasOwn({}, 'a'), [1].at(-1), structuredClone({}), [1].findLast(Boolean), [2, 1].toSorted()];",
    ),
  ).toEqual([]);
});

test("allows the base64 methods devalue checks for before calling", () => {
  expect(
    newerThanTheFloor(
      "export const encode = (buffer) => new Uint8Array(buffer).toBase64(); export const decode = (text) => Uint8Array.fromBase64(text).buffer;",
    ),
  ).toEqual([]);
});

test("runs on the client build only", () => {
  const { apply, applyToEnvironment } = ON_THE_CLIENT_BUILD;

  expect([
    ecmascriptFloor(),
    apply,
    applyToEnvironment({ name: "client" }),
    applyToEnvironment({ name: "ssr" }),
  ]).toEqual([
    expect.objectContaining(ON_THE_CLIENT_BUILD),
    "build",
    true,
    false,
  ]);
});

test("reports only the chunk that uses what the floor lacks, and how to allow a misread name", () => {
  expect(
    floorReport([
      {
        type: "chunk",
        fileName: "grouped.js",
        code: "export const grouped = Map.groupBy([1], (n) => n);",
      },
      {
        type: "chunk",
        fileName: "kept.js",
        code: "export const kept = [1].at(-1);",
      },
      { type: "asset", fileName: "app.css" },
    ]),
  ).toBe(
    "the bundle uses what its oldest web view lacks:\ngrouped.js:1:24 ES2024 'Map.groupBy' is forbidden. (es-x/no-map-groupby)\nA rule that misreads a name: turn it off beside FEATURE_DETECTED_BY_DEVALUE in app/scripts/ecmascript-floor.ts.",
  );
});

test("reports nothing when every chunk is within the floor", () => {
  expect(
    floorReport([
      {
        type: "chunk",
        fileName: "kept.js",
        code: "export const kept = [1].at(-1);",
      },
    ]),
  ).toBeUndefined();
});
