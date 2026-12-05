import { expect, test } from "vitest";

import { sourceLine } from "./detail-source.ts";

test("says a value came from the folder name with a folder icon", () => {
  expect(sourceLine("folderName")).toEqual({
    words: "From the folder name",
    icon: "folder",
  });
});

test("says a value came from the file names or the files with a file icon", () => {
  expect(sourceLine("fileName")).toEqual({
    words: "From the file names",
    icon: "file-text",
  });
  expect(sourceLine("files")).toEqual({
    words: "From the files (ComicInfo.xml)",
    icon: "file-text",
  });
});

test("says an edited value was edited by you with a pencil", () => {
  const edited = { words: "Edited by you", icon: "pencil" };

  expect(sourceLine("edited")).toEqual(edited);
});

test("says nothing for a value with no known source", () => {
  expect(sourceLine(null)).toBeUndefined();
});
