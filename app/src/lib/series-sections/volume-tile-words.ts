import type { ChapterVolume } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";
import { bookRunStandIn } from "#lib/series/series-stand-ins.ts";

import type { SectionTile } from "./section-tiles";

export function volumeTileTitle(volume: number): string {
  return m.series_volume({ number: volume });
}

export function volumeTileName(
  { volume, places }: Extract<SectionTile, { kind: "volume" }>,
  isStandIn: boolean,
): string {
  return isStandIn ? bookRunStandIn(places) : volumeTileTitle(volume);
}

export function volumeTileMeta({
  bookCount,
  readCount,
  startedCount,
}: Pick<ChapterVolume, "bookCount" | "readCount" | "startedCount">): string {
  if (readCount === bookCount) {
    return m.series_book_read();
  }
  return startedCount === 0
    ? m.series_book_unread()
    : m.series_volume_read_count({ read: readCount, total: bookCount });
}

export interface VolumeProgress {
  readonly read: number;
  readonly total: number;
}

export function volumeProgressOf({
  bookCount,
  readCount,
  startedCount,
}: Pick<ChapterVolume, "bookCount" | "readCount" | "startedCount">):
  VolumeProgress | undefined {
  const isInProgress = startedCount > 0 && readCount < bookCount;
  return isInProgress ? { read: readCount, total: bookCount } : undefined;
}
