import type { FolderProblem, Platform } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";

type ProblemKind = FolderProblem["kind"];

interface PlatformFix {
  readonly words: () => string;
  readonly fixes: readonly ProblemKind[];
}

const PLATFORM_FIXES: Record<Platform, PlatformFix | undefined> = {
  android: undefined,
  ios: { words: m.first_launch_ready_fix_ios, fixes: ["missing"] },
  macos: { words: m.first_launch_ready_fix_macos, fixes: ["missing"] },
  windows: {
    words: m.first_launch_ready_fix_windows,
    fixes: ["missing", "driveDisconnected"],
  },
  linux: {
    words: m.first_launch_ready_fix_linux,
    fixes: ["missing", "driveDisconnected"],
  },
};

/** Gives the platform's own fix for a folder that can't be read, unless it is wrong for the cause; a cause nobody could tell gets it too. */
export function platformFixFor(
  platform: Platform,
  problem: ProblemKind | undefined,
): string | undefined {
  const fix = PLATFORM_FIXES[platform];
  return fix !== undefined &&
    (problem === undefined || fix.fixes.includes(problem))
    ? fix.words()
    : undefined;
}
