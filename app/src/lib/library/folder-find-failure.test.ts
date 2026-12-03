import { expect, test } from "vitest";

import { folderFindFailure } from "./folder-find-failure.ts";

test("says a folder that can't be read can't be read", () => {
  expect(folderFindFailure({ code: "folderUnreadable", message: "x" })).toBe(
    "Couldn’t read that folder",
  );
});

test("says there is no folder chooser when the system has none", () => {
  expect(
    folderFindFailure({ code: "folderChooserMissing", message: "x" }),
  ).toBe("Couldn’t open a folder chooser");
});

test("keeps the general words for any other failure", () => {
  expect(folderFindFailure({ code: "internal", message: "x" })).toBe(
    "Couldn’t use that folder. Try again.",
  );
  expect(folderFindFailure(new Error("x"))).toBe(
    "Couldn’t use that folder. Try again.",
  );
});
