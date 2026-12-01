import { describe, expect, test } from "vitest";

import type { Platform } from "#lib/ipc/bindings.ts";

import {
  foldersDescription,
  foldersState,
  notificationsRow,
  permissionsSummary,
  systemSettingsLabel,
} from "./permissions";

const LINKED = ["Comics", "Manga", "Old comics"];

describe("the summary in Privacy and security", () => {
  test("says folders are allowed once one is linked", () => {
    expect(permissionsSummary(LINKED)).toBe(
      "Folders allowed; nothing else asked yet",
    );
  });

  test("says nothing was asked before a folder is linked", () => {
    expect(permissionsSummary([])).toBe("Nothing asked yet");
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
    expect(foldersState([])).toBe("notAsked");
  });

  test("shows no state while the folders can't be read", () => {
    expect(foldersState(undefined)).toBeUndefined();
  });

  test("counts the linked folders", () => {
    expect(foldersDescription(["Comics"])).toBe("1 folder");
    expect(foldersDescription(LINKED)).toBe("3 folders");
  });

  test("says no folder is linked before one is", () => {
    expect(foldersDescription([])).toBe("No folder linked");
  });

  test("never names a folder", () => {
    const longName = "Comics ".repeat(20).trim();

    expect(foldersDescription([longName, "Manga", "Old comics"])).toBe(
      "3 folders",
    );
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
