import { expect, onTestFinished, test, vi } from "vitest";

import {
  forgetStandIns,
  keepStandIns,
} from "../../../tests/components/kept-stand-ins";
import {
  commands,
  type LibraryFolder,
  type MissingFolder,
} from "#lib/ipc/bindings.ts";
import type { Notice } from "#lib/notices/notices.ts";

import { fixProblem, notFixedWords } from "./fix-problem.ts";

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

test("lets the warning that Fix failed lapse, as the problem's row stays to try again", async () => {
  const signIn = vi
    .spyOn(commands, "signInToLibraryFolder")
    .mockResolvedValue({ status: "ok", data: "failed" });
  onTestFinished(() => {
    signIn.mockRestore();
  });
  const shown: Notice[] = [];

  await fixProblem(
    {
      kind: "missingFolder",
      missing: missing({ kind: "needsSignIn", share: SHARE }),
    },
    { find: () => undefined },
    { show: (notice) => shown.push(notice) },
    { isOn: false },
  );

  expect(shown).toEqual([
    expect.objectContaining({
      title: "Couldn’t sign in to Private Comics",
      mayLapse: true,
    }),
  ]);
});

test("asks for the folder again when backups stopped because theirs went", async () => {
  const choose = vi
    .spyOn(commands, "chooseBackupsFolder")
    .mockResolvedValue({ status: "ok", data: "cancelled" });
  onTestFinished(() => {
    choose.mockRestore();
  });

  await fixProblem(
    {
      kind: "backupsStopped",
      stopped: {
        attention: { kind: "folder", problem: "unreachable" },
        place: "Home › Backups",
      },
    },
    { find: () => undefined },
    { show: () => undefined },
    { isOn: false },
  );

  expect(choose).toHaveBeenCalledOnce();
});
