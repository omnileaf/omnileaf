import { describe, expect, test } from "vitest";

import type { Platform } from "#lib/ipc/bindings.ts";

import {
  foldersDescription,
  foldersState,
  notificationsRow,
  permissionsSummary,
  systemSettingsLabel,
} from "./permissions";

const LINKED = 3;

describe("the summary in Privacy and security", () => {
  test("says folders are allowed once one is linked", () => {
    expect(permissionsSummary(LINKED)).toBe(
      "Folders allowed; nothing else asked yet",
    );
  });

  test("says nothing was asked before a folder is linked", () => {
    expect(permissionsSummary(0)).toBe("Nothing asked yet");
  });

  test("says nothing while the folders can't be read", () => {
    expect(permissionsSummary(undefined)).toBe("");
  });
});

describe("the folders row", () => {
  test("is allowed once a folder is linked", () => {
    expect(foldersState(LINKED)).toBe("allowed");
  });

  test("is not asked before a folder is linked", () => {
    expect(foldersState(0)).toBe("notAsked");
  });

  test("shows no state while the folders can't be read", () => {
    expect(foldersState(undefined)).toBeUndefined();
  });

  test("counts the linked folders", () => {
    expect(foldersDescription(1)).toBe("1 folder");
    expect(foldersDescription(LINKED)).toBe("3 folders");
  });

  test("says no folders are linked before one is", () => {
    expect(foldersDescription(0)).toBe("No folders linked");
  });

  test("says nothing while the folders can't be read", () => {
    expect(foldersDescription(undefined)).toBeUndefined();
  });
});

describe("the way to the system's settings", () => {
  test.each<[Platform, string]>([
    ["android", "Open Android settings"],
    ["ios", "Open iOS Settings"],
    ["macos", "Open System Settings"],
    ["windows", "Open Windows Settings"],
  ])("is named for %s", (platform, label) => {
    expect(systemSettingsLabel(platform)).toBe(label);
  });

  test("is left out on Linux, which has no one settings app", () => {
    expect(systemSettingsLabel("linux")).toBeUndefined();
  });
});

describe("the notifications row", () => {
  const ACCESSES = ["allowed", "notAsked", "notAllowed"] as const;

  test("is for finished downloads and not asked away from Android", () => {
    expect(
      notificationsRow({ platform: "ios", checksForUpdates: false }, "allowed"),
    ).toEqual({
      description: "For finished downloads.",
      state: "notAsked",
    });
  });

  test.each([
    [true, "For updates, backups and finished downloads."],
    [false, "For backups and finished downloads."],
  ])(
    "says how Android stands and what they are for, with the update check %s",
    (checksForUpdates, description) => {
      const rows = ACCESSES.map((access) =>
        notificationsRow({ platform: "android", checksForUpdates }, access),
      );

      expect(rows).toEqual(ACCESSES.map((state) => ({ description, state })));
    },
  );

  test("shows no state while Android hasn't answered", () => {
    const row = notificationsRow(
      { platform: "android", checksForUpdates: true },
      undefined,
    );

    expect(row.state).toBeUndefined();
  });
});
