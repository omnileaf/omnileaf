import { expect, test } from "vitest";

import { shownFolderName } from "./shown-folder-name.ts";

test("names a folder as it is", () => {
  expect(shownFolderName({ kind: "linked", name: "Comics" }, false)).toBe(
    "Comics",
  );
});

test("names the home folder by the app", () => {
  expect(shownFolderName({ kind: "home", name: "omnileaf" }, false)).toBe(
    "Omnileaf",
  );
});

test("names a folder by its stand-in in Screenshot mode, never by its own name", () => {
  const shown = shownFolderName({ kind: "linked", name: "Private" }, true);

  expect(shown).toMatch(/^Folder \d+$/u);
  expect(shown).not.toContain("Private");
});
