import { expect, test } from "vitest";

import type { BackupStatus } from "#lib/ipc/bindings.ts";

import { backupWhen, daysBefore, lastBackupSummary } from "./backup-dates.ts";
import {
  backupsAttention,
  backupsSummary,
  holdsWords,
  homeBackupsPlace,
  leftOutWords,
  savedPlace,
  savedWords,
  statusWords,
  undoLosesWords,
} from "./backup-words.ts";

const NOW = new Date(2026, 11, 20, 16, 45).getTime();
const TODAY_AT_14 = new Date(2026, 11, 20, 14, 2).getTime();
const DAY_MS = 86_400_000;
const CLOCK = { now: NOW, hourCycle: "h23" } as const;
const HOME = "Home › Backups";

function status(change: Partial<BackupStatus> = {}): BackupStatus {
  return {
    settings: { on: true, every: "day", keep: "seven" },
    lastBackup: { atMs: TODAY_AT_14, place: "homeBackups" },
    failure: null,
    late: false,
    folderProblem: null,
    historyLeftOut: null,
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
      status({ failure: { atMs: NOW, kind: "unwritable" } }),
      CLOCK,
    ),
  ).toEqual({ text: "Backups stopped", isStopped: true });
});

test("asks for attention only after three days of a folder problem or missed backups", () => {
  const folder = (days: number) =>
    status({
      folderProblem: { kind: "unreachable", sinceMs: NOW - days * DAY_MS },
    });
  expect(backupsAttention(folder(2), NOW)).toBeUndefined();
  expect(backupsAttention(folder(3), NOW)).toEqual({ kind: "folder" });
  const missed = status({
    late: true,
    lastBackup: { atMs: NOW - 4 * DAY_MS, place: "homeBackups" },
  });
  expect(backupsAttention(missed, NOW)).toEqual({ kind: "missed", days: 4 });
  expect(
    backupsAttention(
      { ...missed, settings: { on: false, every: "day", keep: "seven" } },
      NOW,
    ),
  ).toBeUndefined();
  expect(backupsSummary(missed, CLOCK).isStopped).toBe(true);
});

test("words the status block for a late backup, a folder problem and a full phone", () => {
  const late = statusWords(
    status({
      late: true,
      lastBackup: { atMs: NOW - 4 * DAY_MS, place: "homeBackups" },
    }),
    HOME,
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
      HOME,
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
      HOME,
      CLOCK,
    ).lineAction,
  ).toBe("chooseFolder");
  expect(
    statusWords(
      status({ failure: { atMs: NOW, kind: "outOfSpace" } }),
      HOME,
      CLOCK,
    ).line,
  ).toBe("Couldn’t back up. This phone is out of space.");
  expect(
    statusWords(
      status({ lastBackup: { atMs: TODAY_AT_14, place: "insideApp" } }),
      HOME,
      CLOCK,
    ).line,
  ).toBe("Inside the app");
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
  expect(undoLosesWords({ sessions: 3, keptFromMs })).toMatch(
    /^Undo won’t bring back reading from before .*2025\.$/u,
  );
});

test("names folders with stand-ins under Screenshot mode", () => {
  expect(homeBackupsPlace("Home", false)).toBe("Home › Backups");
  expect(homeBackupsPlace("Home", true)).not.toContain("Home");
  expect(homeBackupsPlace("Home", true)).not.toContain("Backups");
  expect(savedWords(savedPlace("Drive", "Backups", false))).toBe(
    "Saved to Drive › Backups",
  );
  expect(savedWords(savedPlace(null, null, false))).toBe("Saved");
  expect(savedPlace("Drive", "Backups", true)).not.toContain("Drive");
});
