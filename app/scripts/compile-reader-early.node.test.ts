import { expect, test } from "vitest";

import {
  LIBRARY_PAGES,
  READER_PAGE,
  readerOnlyFiles,
} from "./compile-reader-early.ts";

function chunk(
  fileName: string,
  {
    holds = [],
    imports = [],
  }: {
    holds?: readonly string[];
    imports?: readonly string[];
  } = {},
) {
  return {
    type: "chunk",
    fileName,
    imports,
    moduleIds: holds.map((page) => `/app${page}`),
  } as const;
}

const LIBRARY = chunk("library.js", {
  holds: LIBRARY_PAGES,
  imports: ["runtime.js", "buttons.js"],
});
const READER = chunk("reader.js", {
  holds: [READER_PAGE],
  imports: ["runtime.js", "buttons.js", "pages.js"],
});
const SHARED = [
  chunk("runtime.js"),
  chunk("buttons.js"),
  chunk("pages.js", { imports: ["zoom.js"] }),
  chunk("zoom.js", { imports: ["pages.js"] }),
  chunk("settings.js"),
];

test("picks the reader and what only it loads, however far down", () => {
  const files = readerOnlyFiles([
    LIBRARY,
    READER,
    ...SHARED,
    { type: "asset", fileName: "reader.css" },
  ]);

  expect(files.toSorted()).toEqual(["pages.js", "reader.js", "zoom.js"]);
});

test("refuses a build whose reader page has moved", () => {
  expect(() => readerOnlyFiles([LIBRARY, ...SHARED])).toThrow(READER_PAGE);
});

test("refuses a build whose Library page has moved", () => {
  expect(() => readerOnlyFiles([READER, ...SHARED])).toThrow(LIBRARY_PAGES[0]);
});

test("refuses a build whose Library loads the whole reader", () => {
  const library = chunk("library.js", {
    holds: LIBRARY_PAGES,
    imports: ["reader.js"],
  });

  expect(() => readerOnlyFiles([library, READER, ...SHARED])).toThrow(
    "only the reader loads",
  );
});
