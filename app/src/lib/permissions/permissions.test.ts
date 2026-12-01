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
  test("is for finished downloads and not asked in a build without the update check", () => {
    expect(notificationsRow(false, "allowed")).toEqual({
      description: "For finished downloads.",
      state: "notAsked",
    });
  });

  test("mentions updates and shows how Android stands in a build with the check", () => {
    const states = (["allowed", "notAsked", "notAllowed"] as const).map(
      (access) => notificationsRow(true, access),
    );

    expect(states).toEqual(
      ["allowed", "notAsked", "notAllowed"].map((state) => ({
        description: "For updates and finished downloads.",
        state,
      })),
    );
  });

  test("shows no state while Android hasn't answered", () => {
    expect(notificationsRow(true, undefined).state).toBeUndefined();
  });
});
