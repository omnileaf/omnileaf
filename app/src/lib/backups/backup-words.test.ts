import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";

import type { BackupStatus } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { backupWhen, daysBefore, lastBackupSummary } from "./backup-dates.ts";
import {
  backupsAttention,
  backupsSummary,
  copyFailureWords,
  holdsWords,
  backupsPlace,
  lastBackupPlace,
  leavesLastInsideApp,
  coversLeftOutWords,
  leftOutWords,
  outOfSpaceWords,
  refusalWords,
  savedPlace,
  savedWords,
  shownPlace,
  shownPlaces,
  statusWords,
  undoLosesWords,
} from "./backup-words.ts";

const NOW = new Date(2026, 11, 20, 16, 45).getTime();
const TODAY_AT_14 = new Date(2026, 11, 20, 14, 2).getTime();
const DAY_MS = 86_400_000;
const CLOCK = { now: NOW, hourCycle: "h23" } as const;
const HOME = "Home › Backups";
const SAFE = "SD card › Safe";
const AT_HOME = { folder: HOME, lastBackup: HOME };

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

function status(change: Partial<BackupStatus> = {}): BackupStatus {
  return {
    settings: { on: true, every: "day", keep: "seven" },
    lastBackup: { atMs: TODAY_AT_14, place: "homeBackups", location: null },
    destination: "homeBackups",
    chosenFolder: null,
    failure: null,
    late: false,
    folderProblem: null,
    historyLeftOut: null,
    coversLeftOut: null,
    stoppedSinceMs: null,
    ...change,
  };
}

test("names a backup made today, yesterday and earlier this week by day", () => {
  expect(backupWhen(TODAY_AT_14, CLOCK)).toBe("Today, 14:02");
  expect(backupWhen(TODAY_AT_14 - DAY_MS, CLOCK)).toBe("Yesterday, 14:02");
  expect(backupWhen(new Date(2026, 11, 15, 9, 15).getTime(), CLOCK)).toBe(
    "Tuesday, 09:15",
  );
  expect(backupWhen(new Date(2026, 9, 12, 9, 15).getTime(), CLOCK)).toMatch(
    /2026, 09:15$/u,
  );
});

test("names a backup dated after this device's clock by its date, never as today", () => {
  expect(backupWhen(TODAY_AT_14 + 3 * DAY_MS, CLOCK)).toMatch(/2026, 14:02$/u);
  expect(lastBackupSummary(TODAY_AT_14 + 3 * DAY_MS, CLOCK)).toMatch(
    /^Last backup .*2026, 14:02$/u,
  );
});

test("counts calendar days, not stretches of 24 hours", () => {
  expect(daysBefore(new Date(2026, 11, 19, 23, 50).getTime(), NOW)).toBe(1);
  expect(daysBefore(new Date(2026, 11, 20, 0, 5).getTime(), NOW)).toBe(0);
});

test("sums backups up on the Settings row in each of its four states", () => {
  expect(backupsSummary(status(), CLOCK)).toEqual({
    text: "Last backup today, 14:02",
    isStopped: false,
  });
  expect(lastBackupSummary(TODAY_AT_14 - DAY_MS, CLOCK)).toBe(
    "Last backup yesterday, 14:02",
  );
  expect(backupsSummary(status({ lastBackup: null }), CLOCK).text).toBe(
    "No backup yet",
  );
  expect(
    backupsSummary(
      status({ settings: { on: false, every: "day", keep: "seven" } }),
      CLOCK,
    ).text,
  ).toBe("Backups are off");
  expect(
    backupsSummary(
      status({
        failure: { atMs: NOW - 4 * DAY_MS, kind: "unwritable" },
        stoppedSinceMs: NOW - 4 * DAY_MS,
      }),
      CLOCK,
    ),
  ).toEqual({ text: "Backups stopped", isStopped: true });
});

test("says Backups stopped and asks for attention under one rule: three days since the trouble began", () => {
  const weekly = { on: true, every: "week", keep: "seven" } as const;
  const failedOnDaySix = () =>
    status({
      settings: weekly,
      lastBackup: {
        atMs: NOW - 6 * DAY_MS,
        place: "homeBackups",
        location: null,
      },
      failure: { atMs: NOW, kind: "unwritable" },
      stoppedSinceMs: NOW,
    });
  expect(backupsAttention(failedOnDaySix(), NOW)).toBeUndefined();
  expect(backupsSummary(failedOnDaySix(), CLOCK)).toEqual({
    text: "Last backup Monday, 16:45",
    isStopped: false,
  });
  const later = NOW + 3 * DAY_MS;
  expect(backupsAttention(failedOnDaySix(), later)).toEqual({
    kind: "missed",
    days: 9,
  });
  expect(backupsSummary(failedOnDaySix(), { ...CLOCK, now: later })).toEqual({
    text: "Backups stopped",
    isStopped: true,
  });
});

test("asks for a first backup when attempts have failed for three days", () => {
  const failed = status({
    lastBackup: null,
    failure: { atMs: NOW, kind: "unwritable" },
    stoppedSinceMs: NOW - 3 * DAY_MS,
  });

  expect(backupsAttention(failed, NOW)).toEqual({ kind: "missed", days: null });
  expect(backupsSummary(failed, CLOCK).text).toBe("Backups stopped");
});

test("asks for attention only after three days of a folder problem or missed backups", () => {
  const folder = (days: number, kind: "unreachable" | "cannotHoldBackups") =>
    status({
      folderProblem: { kind, sinceMs: NOW - days * DAY_MS },
      stoppedSinceMs: NOW - days * DAY_MS,
    });
  expect(backupsAttention(folder(2, "unreachable"), NOW)).toBeUndefined();
  expect(backupsAttention(folder(3, "unreachable"), NOW)).toEqual({
    kind: "folder",
    problem: "unreachable",
  });
  expect(backupsAttention(folder(3, "cannotHoldBackups"), NOW)).toEqual({
    kind: "folder",
    problem: "cannotHoldBackups",
  });
  const missed = status({
    late: true,
    lastBackup: {
      atMs: NOW - 4 * DAY_MS,
      place: "homeBackups",
      location: null,
    },
    stoppedSinceMs: NOW - DAY_MS,
  });
  expect(backupsAttention(missed, NOW)).toBeUndefined();
  const missedLonger = { ...missed, stoppedSinceMs: NOW - 3 * DAY_MS };
  expect(backupsAttention(missedLonger, NOW)).toEqual({
    kind: "missed",
    days: 4,
  });
  expect(
    backupsAttention(
      { ...missedLonger, settings: { on: false, every: "day", keep: "seven" } },
      NOW,
    ),
  ).toBeUndefined();
});

test("leaves the late lines out while a failure or a folder problem explains the missed backups", () => {
  const late = {
    late: true,
    lastBackup: {
      atMs: NOW - 4 * DAY_MS,
      place: "homeBackups",
      location: null,
    },
  } as const;
  expect(
    statusWords(
      status({ ...late, failure: { atMs: NOW, kind: "unwritable" } }),
      AT_HOME,
      CLOCK,
    ),
  ).toMatchObject({ isLate: false, valueTone: "plain" });
  expect(
    statusWords(
      status({
        ...late,
        folderProblem: { kind: "unreachable", sinceMs: NOW },
      }),
      AT_HOME,
      CLOCK,
    ).isLate,
  ).toBe(false);
});

test("words the status block for a late backup, a folder problem and a full phone", () => {
  const late = statusWords(
    status({
      late: true,
      lastBackup: {
        atMs: NOW - 4 * DAY_MS,
        place: "homeBackups",
        location: null,
      },
    }),
    AT_HOME,
    CLOCK,
  );
  expect(late).toMatchObject({
    value: "4 days ago",
    valueTone: "warning",
    isLate: true,
    line: HOME,
  });
  expect(
    statusWords(
      status({ folderProblem: { kind: "unreachable", sinceMs: NOW } }),
      AT_HOME,
      CLOCK,
    ),
  ).toMatchObject({
    line: "Couldn’t save to Home › Backups",
    lineTone: "danger",
    lineAction: "chooseFolderAgain",
  });
  expect(
    statusWords(
      status({ folderProblem: { kind: "cannotHoldBackups", sinceMs: NOW } }),
      AT_HOME,
      CLOCK,
    ).lineAction,
  ).toBe("chooseFolder");
  expect(
    statusWords(
      status({ failure: { atMs: NOW, kind: "outOfSpace" } }),
      AT_HOME,
      CLOCK,
    ).line,
  ).toBe("Couldn’t back up. This phone is out of space.");
});

test("calls a tablet a tablet where it runs out of space or memory", async () => {
  await page.viewport(820, 1180);
  followCorePlatform("ios");

  expect([
    outOfSpaceWords(),
    refusalWords("needsMoreMemory"),
    copyFailureWords("needsMoreMemory"),
  ]).toEqual([
    "Couldn’t back up. This tablet is out of space.",
    "This tablet doesn’t have enough free memory to open this backup.",
    "Couldn’t save the copy. This tablet doesn’t have enough free memory.",
  ]);
});

test("says a lost choice of folder, and asks for the folder again", () => {
  const lost = status({ folderProblem: { kind: "choiceLost", sinceMs: NOW } });

  expect(statusWords(lost, AT_HOME, CLOCK)).toMatchObject({
    line: "Omnileaf lost track of the backups folder.",
    lineTone: "danger",
    lineAction: "chooseFolderAgain",
  });
});

test("tells where the last backup is, not where the next one goes", () => {
  const lastAt = (change: Partial<BackupStatus>): string =>
    lastBackupPlace(status(change), "Home");
  const chosen = { destination: "chosenFolder", chosenFolder: SAFE } as const;
  const at = { atMs: TODAY_AT_14 };

  expect(lastAt(chosen)).toBe(HOME);
  expect(
    lastAt({
      ...chosen,
      lastBackup: { ...at, place: "insideApp", location: null },
    }),
  ).toBe("Inside the app");
  expect(
    lastAt({
      ...chosen,
      lastBackup: { ...at, place: "chosenFolder", location: "SD card › Old" },
    }),
  ).toBe("SD card › Old");
  expect(
    lastAt({
      ...chosen,
      lastBackup: { ...at, place: "chosenFolder", location: null },
    }),
  ).toBe(SAFE);
  expect(lastAt({ ...chosen, lastBackup: null })).toBe(SAFE);
  expect(lastAt({ lastBackup: null })).toBe(HOME);
  expect(lastAt({ lastBackup: null, destination: "insideApp" })).toBe(
    "Inside the app",
  );
});

test("warns that the last backup is erased with the app until one has reached the folder", () => {
  const inside = {
    lastBackup: { atMs: TODAY_AT_14, place: "insideApp", location: null },
  } as const;

  expect(leavesLastInsideApp(status(inside))).toBe(true);
  expect(
    leavesLastInsideApp(status({ ...inside, destination: "insideApp" })),
  ).toBe(false);
  expect(leavesLastInsideApp(status())).toBe(false);
  expect(leavesLastInsideApp(status({ lastBackup: null }))).toBe(false);
});

test("shows both places with stand-ins under Screenshot mode, but never one for inside the app", () => {
  const chosen = status({
    destination: "chosenFolder",
    chosenFolder: SAFE,
    lastBackup: { atMs: TODAY_AT_14, place: "insideApp", location: null },
  });

  expect(shownPlaces(chosen, "Home", false)).toEqual({
    folder: SAFE,
    lastBackup: "Inside the app",
  });
  const masked = shownPlaces(chosen, "Home", true);
  expect(masked.lastBackup).toBe("Inside the app");
  expect(masked.folder).not.toContain("Safe");
  expect(
    shownPlaces(status({ chosenFolder: SAFE }), "Home", true).lastBackup,
  ).not.toContain("Home");
});

test("tells what a backup holds with counts, and without them when counts are hidden", () => {
  expect(
    holdsWords({ books: 1_204, bookmarks: 86, categories: 12, tags: 1 }),
  ).toBe("Progress for 1,204 books · 86 bookmarks · 12 categories · 1 tag");
  expect(holdsWords(null)).toBe(
    "Progress, bookmarks, history, categories and tags",
  );
});

test("tells history left out with a count, and without one when counts are hidden", () => {
  const keptFromMs = new Date(2025, 10, 15).getTime();
  expect(leftOutWords({ sessions: 1_240, keptFromMs })).toMatch(
    /^The last backup left out 1,240 reading sessions from before .*2025\.$/u,
  );
  expect(leftOutWords({ sessions: null, keptFromMs })).toMatch(
    /^The last backup left out reading from before .*2025\.$/u,
  );
  expect(leftOutWords({ sessions: null, keptFromMs: null })).toBe(
    "The last backup left out the oldest reading.",
  );
  expect(
    undoLosesWords({
      historyLeftOut: { sessions: 3, keptFromMs },
      coversLeftOut: null,
    }),
  ).toMatch(/^Undo won’t bring back reading from before .*2025\.$/u);
});

test("tells chosen covers left out with a count, and without one when counts are hidden", () => {
  expect(coversLeftOutWords({ series: 1 })).toBe(
    "The last backup left out 1 chosen cover.",
  );
  expect(coversLeftOutWords({ series: 1_200 })).toBe(
    "The last backup left out 1,200 chosen covers.",
  );
  expect(coversLeftOutWords({ series: null })).toBe(
    "The last backup left out some chosen covers.",
  );
});

test("tells everything Undo can't bring back, and nothing when it brings back all", () => {
  const historyLeftOut = { sessions: null, keptFromMs: null };
  const coversLeftOut = { series: 3 };
  expect(undoLosesWords({ historyLeftOut, coversLeftOut })).toBe(
    "Undo won’t bring back the oldest reading. Undo won’t bring back some chosen covers.",
  );
  expect(undoLosesWords({ historyLeftOut: null, coversLeftOut })).toBe(
    "Undo won’t bring back some chosen covers.",
  );
  expect(
    undoLosesWords({ historyLeftOut: null, coversLeftOut: null }),
  ).toBeUndefined();
});

test("names the folder chosen for backups, or the home folder's Backups folder without a choice", () => {
  expect(backupsPlace(status(), "Home")).toBe("Home › Backups");
  expect(backupsPlace(status({ chosenFolder: "SD card › Safe" }), "Home")).toBe(
    "SD card › Safe",
  );
});

test("names folders with stand-ins under Screenshot mode", () => {
  expect(shownPlace("Home › Backups", false)).toBe("Home › Backups");
  expect(shownPlace("Home › Backups", true)).not.toContain("Home");
  expect(shownPlace("Home › Backups", true)).not.toContain("Backups");
  expect(savedWords(savedPlace("Drive", "Backups", false))).toBe(
    "Saved to Drive › Backups",
  );
  expect(savedWords(savedPlace(null, null, false))).toBe("Saved");
  expect(savedPlace("Drive", "Backups", true)).not.toContain("Drive");
});
