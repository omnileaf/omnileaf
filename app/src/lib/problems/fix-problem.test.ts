import { expect, onTestFinished, test } from "vitest";

import {
  forgetStandIns,
  keepStandIns,
} from "../../../tests/components/kept-stand-ins";
import type { LibraryFolder, MissingFolder } from "#lib/ipc/bindings.ts";

import { notFixedWords } from "./fix-problem.ts";

const FOLDER = {
  id: "folder-1",
  kind: "linked",
  name: "Private Comics",
  location: "/home/someone/Private Comics",
  isAvailable: false,
} as unknown as LibraryFolder;

function missing(problem: MissingFolder["problem"]): MissingFolder {
  return { folder: FOLDER, problem, hiddenSeries: 0, isShownAnyway: false };
}

const SHARE = { name: "nas", host: "nas.local", path: "comics" } as never;

test("says the sign-in failed when the share needed one", () => {
  expect(
    notFixedWords(missing({ kind: "needsSignIn", share: SHARE }), false),
  ).toBe("Couldn’t sign in to Private Comics");
});

test("says the rescan failed when the share needed mounting", () => {
  expect(
    notFixedWords(missing({ kind: "needsMounting", share: SHARE }), false),
  ).toBe("Couldn’t rescan Private Comics. Try again.");
});

test("names the folder by its stand-in in Screenshot mode, never by its own name", () => {
  keepStandIns({ folders: [{ name: "Private Comics", number: 2 }] });
  onTestFinished(forgetStandIns);
  const words = [
    notFixedWords(missing({ kind: "needsSignIn", share: SHARE }), true),
    notFixedWords(missing({ kind: "needsMounting", share: SHARE }), true),
  ];

  for (const sentence of words) {
    expect(sentence).toContain("Folder 02");
    expect(sentence).not.toContain("Private");
  }
});

test("says a folder that looks empty could not be opened, not that a rescan failed", () => {
  expect(notFixedWords(missing({ kind: "looksEmpty" }), false)).toBe(
    "Couldn’t open Private Comics. It may have moved, or its drive isn’t connected.",
  );
});
