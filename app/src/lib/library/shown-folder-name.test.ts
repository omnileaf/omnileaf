import { expect, onTestFinished, test } from "vitest";

import {
  forgetStandIns,
  keepStandIns,
} from "../../../tests/components/kept-stand-ins";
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
  keepStandIns({ folders: [{ name: "Private", number: 3 }] });
  onTestFinished(forgetStandIns);

  const shown = shownFolderName({ kind: "linked", name: "Private" }, true);

  expect(shown).toBe("Folder 03");
  expect(shown).not.toContain("Private");
});
