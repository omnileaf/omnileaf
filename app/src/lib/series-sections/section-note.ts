import type { BookSection, NumberRange, Platform } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";

import { missingVolumeCount, missingVolumeNumbers } from "./book-number-words";

export interface NotedSeries {
  readonly sections: readonly BookSection[];
  readonly missingVolumes: readonly NumberRange[];
  readonly lastVolume: number | null;
}

function gapNote(
  missing: readonly NumberRange[],
  usesStandIns: boolean,
  hasGapTiles: boolean,
): string | undefined {
  const count = missingVolumeCount(missing);
  if (count === 0) {
    return undefined;
  }
  const gaps = missing.length;
  if (!hasGapTiles) {
    return usesStandIns
      ? m.stand_in_series_missing_volumes({ count })
      : m.series_missing_volumes({
          count,
          volumes: missingVolumeNumbers(missing),
        });
  }
  return usesStandIns
    ? m.stand_in_series_gap_note({ count, gaps })
    : m.series_gap_note({
        count,
        gaps,
        volumes: missingVolumeNumbers(missing),
      });
}

function chaptersNote(lastVolume: number | null): string {
  return lastVolume === null
    ? m.series_chapters_note()
    : m.series_chapters_note_after({ number: lastVolume });
}

export function sectionNote(
  section: BookSection,
  series: NotedSeries,
  usesStandIns: boolean,
  hasGapTiles = true,
): string | undefined {
  switch (section) {
    case "volumes":
      return gapNote(series.missingVolumes, usesStandIns, hasGapTiles);
    case "chapters":
      return series.sections.includes("volumes")
        ? chaptersNote(series.lastVolume)
        : undefined;
    case "specials":
      return m.series_specials_note();
  }
}

const SHOWS_SECTION_NOTES = {
  android: false,
  ios: true,
  linux: true,
  macos: true,
  windows: true,
} satisfies Record<Platform, boolean>;

export function showsSectionNotes(platform: Platform): boolean {
  return SHOWS_SECTION_NOTES[platform];
}
