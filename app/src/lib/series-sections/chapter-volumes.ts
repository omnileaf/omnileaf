import type { ResolvedPathname } from "$app/types";
import type { ChapterVolume, Platform, SeriesBook } from "#lib/ipc/bindings.ts";
import { phoneOf } from "#lib/page/platform.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";

export interface ChapterVolumes {
  readonly counts: readonly ChapterVolume[];
  readonly pageOf: (volume: number) => ResolvedPathname;
  /** Every book filed in a volume, or nothing when they can't all be read. */
  readonly booksOf: (
    volume: number,
  ) => Promise<readonly SeriesBook[] | undefined>;
}

const FOLDS_CHAPTER_VOLUMES = {
  android: "onPhones",
  ios: "never",
  linux: "always",
  macos: "never",
  windows: "never",
} as const satisfies Record<Platform, "always" | "onPhones" | "never">;

export function foldsChapterVolumes(
  platform: Platform,
  width: WidthClass,
): boolean {
  const folds = FOLDS_CHAPTER_VOLUMES[platform];
  return (
    folds === "always" ||
    (folds === "onPhones" && phoneOf(platform, width) !== undefined)
  );
}
