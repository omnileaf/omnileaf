import { expect, test } from "vitest";

import type { FolderProblem, Platform } from "#lib/ipc/bindings.ts";

import { platformFixFor } from "./platform-fix.ts";

const KINDS = [
  "missing",
  "driveDisconnected",
  "lostAccess",
  "looksEmpty",
  "needsSignIn",
  "needsMounting",
  "shareUnreachable",
] as const satisfies readonly FolderProblem["kind"][];

test.each([
  ["android", []],
  ["ios", ["missing"]],
  ["macos", ["missing"]],
  ["windows", ["missing", "driveDisconnected"]],
  ["linux", ["missing", "driveDisconnected"]],
] as const satisfies readonly (readonly [
  Platform,
  readonly FolderProblem["kind"][],
])[])(
  "keeps the fix %s has only for the causes it is right for",
  (platform, kept) => {
    expect(
      KINDS.filter((kind) => platformFixFor(platform, kind) !== undefined),
    ).toEqual(kept);
  },
);

test.each(["ios", "macos", "windows", "linux"] as const)(
  "gives the fix %s has when nobody could tell the cause",
  (platform) => {
    expect(platformFixFor(platform, undefined)).toBe(
      platformFixFor(platform, "missing"),
    );
  },
);

test("has no fix of its own on Android, where the cause is told", () => {
  expect(platformFixFor("android", undefined)).toBeUndefined();
});
