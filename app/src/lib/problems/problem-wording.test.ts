import { expect, test } from "vitest";

import type { FolderProblem, MissingFolder } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { folderStandIn } from "#lib/screenshot-mode/stand-ins.ts";
import type { DeviceWord } from "#lib/page/this-device.svelte.ts";

import type { Problem } from "./needs-attention.svelte";
import { problemWording } from "./problem-wording";

const NAS = { server: "nas", name: "comics" };

function problemOf(kind: FolderProblem["kind"]): FolderProblem {
  return kind === "needsSignIn" ||
    kind === "needsMounting" ||
    kind === "shareUnreachable"
    ? { kind, share: NAS }
    : { kind };
}

function missingFolder(
  kind: FolderProblem["kind"],
  isShownAnyway = false,
  hiddenSeries: number | null = 41,
): Problem {
  return {
    kind: "missingFolder",
    missing: {
      folder: {
        id: "5a4d1e00-0000-4000-8002-000000000002",
        kind: "linked",
        name: "Comics",
        location: "nas/comics",
        isAvailable: false,
      },
      problem: problemOf(kind),
      hiddenSeries,
      isShownAnyway,
    } as MissingFolder,
  };
}

function wordsOf(
  problem: Problem,
  usesStandIns = false,
  device: DeviceWord = "phone",
) {
  const { title, detail, fix } = problemWording(problem, {
    usesStandIns,
    device,
  });
  return { title, detail, fix };
}

test("says a missing folder isn't there and hides its series until it's back", () => {
  expect(wordsOf(missingFolder("missing"))).toEqual({
    title: "Comics isn’t there",
    detail: "41 series hidden until it’s back",
    fix: "Find it",
  });
});

test("says a folder on a disconnected drive isn't connected", () => {
  expect(wordsOf(missingFolder("driveDisconnected"))).toEqual({
    title: "Comics isn’t connected",
    detail: "41 series hidden until it’s back",
    fix: "Find it",
  });
});

test.each([
  [null, false, "Hidden until it’s back"],
  [null, true, "Can’t be opened until it’s back"],
  [0, false, "Not connected"],
  [0, true, "Not connected"],
])(
  "gives no count for a missing folder counted as %s, shown anyway %s",
  (hiddenSeries, isShownAnyway, detail) => {
    expect(
      wordsOf(missingFolder("missing", isShownAnyway, hiddenSeries)),
    ).toEqual({
      title: "Comics isn’t there",
      detail,
      fix: "Find it",
    });
  },
);

test("offers to choose a folder again once access to it is lost", () => {
  expect(wordsOf(missingFolder("lostAccess"))).toMatchObject({
    title: "Omnileaf can’t open Comics",
    fix: "Choose it again",
  });
});

test("offers to sign in to a network share that asks for it", () => {
  expect(wordsOf(missingFolder("needsSignIn"))).toMatchObject({
    title: "Sign in to see Comics",
    fix: "Sign in",
  });
});

test("offers to try again once a share mounted outside Omnileaf is back", () => {
  expect(wordsOf(missingFolder("needsMounting"))).toMatchObject({
    title: "Mount Comics’s share again",
    fix: "Try again",
  });
});

test("offers to choose a folder on a share that can't be reached again", () => {
  expect(wordsOf(missingFolder("shareUnreachable"))).toMatchObject({
    title: "Omnileaf can’t open Comics",
    fix: "Choose it again",
  });
});

test("says series shown anyway can't be opened until their folder is back", () => {
  expect(wordsOf(missingFolder("missing", true)).detail).toBe(
    "41 series can’t be opened until it’s back",
  );
});

test("names the folder by its stand-in in Screenshot mode", () => {
  expect(wordsOf(missingFolder("missing"), true).title).toBe(
    `${folderStandIn("Comics")} isn’t there`,
  );
});

const LOW_SPACE: Problem = { kind: "lowSpace", freeBytes: 1_100_000_000 };

test("says a phone is almost out of space, how much is left and offers to free some up", () => {
  expect(wordsOf(LOW_SPACE)).toEqual({
    title: "Almost out of space",
    detail: "1.1 GB left on this phone",
    fix: "Free up space",
  });
});

test("says how much is left on a tablet", () => {
  expect(wordsOf(LOW_SPACE, false, "tablet").detail).toBe(
    "1.1 GB left on this tablet",
  );
});

test("says only how much is left on a computer", () => {
  expect(wordsOf(LOW_SPACE, false, "computer").detail).toBe("1.1 GB left");
});

test.each([
  ["android", "Show the folder"],
  ["linux", "Show the folder"],
  ["ios", "Find it"],
] as const)(
  "says a folder that looks empty looks empty on %s, and offers %s",
  (platform, fix) => {
    followCorePlatform(platform);

    const words = wordsOf(missingFolder("looksEmpty"));

    delete document.documentElement.dataset.platform;
    expect(words).toMatchObject({ title: "Comics looks empty", fix });
  },
);

test("says backups stopped because of the folder, with its fix, and with stand-ins under Screenshot mode", () => {
  const stopped: Problem = {
    kind: "backupsStopped",
    stopped: {
      attention: { kind: "folder", problem: "unreachable" },
      place: "Home › Backups",
    },
  };

  expect(wordsOf(stopped)).toEqual({
    title: "Backups stopped",
    detail: "Omnileaf can’t save to Home › Backups.",
    fix: "Choose the folder again",
  });
  expect(wordsOf(stopped, true).detail).not.toContain("Home");
});

test("says how long ago the last backup ran when backups were missed", () => {
  expect(
    wordsOf({
      kind: "backupsStopped",
      stopped: {
        attention: { kind: "missed", days: 4 },
        place: "Home › Backups",
      },
    }),
  ).toEqual({
    title: "Backups stopped",
    detail: "The last backup was 4 days ago.",
    fix: "Back up now",
  });
});

test("asks for the folder again when the app lost track of which one was chosen", () => {
  expect(
    wordsOf({
      kind: "backupsStopped",
      stopped: {
        attention: { kind: "folder", problem: "choiceLost" },
        place: "Home › Backups",
      },
    }),
  ).toEqual({
    title: "Backups stopped",
    detail: "Omnileaf lost track of the backups folder.",
    fix: "Choose the folder again",
  });
});

test("offers another folder when the folder can't hold backups", () => {
  expect(
    wordsOf({
      kind: "backupsStopped",
      stopped: {
        attention: { kind: "folder", problem: "cannotHoldBackups" },
        place: "Home › Backups",
      },
    }).fix,
  ).toBe("Choose a folder");
});
