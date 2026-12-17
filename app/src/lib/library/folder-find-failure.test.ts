import { expect, test } from "vitest";

import type { Notice } from "#lib/notices/notices.ts";

import {
  folderFindFailure,
  noticeFolderFindFailure,
} from "./folder-find-failure.ts";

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

function noticeShownFor(error: unknown): Notice | undefined {
  const shown: Notice[] = [];
  noticeFolderFindFailure({ show: (notice) => shown.push(notice) }, error);
  return shown[0];
}

test("lets a failure to use the chosen folder lapse, as another can be chosen", () => {
  expect([
    noticeShownFor({ code: "internal", message: "x" })?.mayLapse,
    noticeShownFor({ code: "folderUnreadable", message: "x" })?.mayLapse,
  ]).toEqual([true, true]);
});

test("keeps the warning that there is no folder chooser, as trying again can't help", () => {
  const shown = noticeShownFor({ code: "folderChooserMissing", message: "x" });

  expect([shown?.title, shown?.mayLapse]).toEqual([
    "Couldn’t open a folder chooser",
    undefined,
  ]);
});
