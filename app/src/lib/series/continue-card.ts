import {
  readingTime,
  wholeHoursAndMinutes,
} from "#lib/history/reading-time.ts";
import type { SeriesBook, SeriesOverview } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";
import { missingVolumeCount } from "#lib/series-sections/book-number-words.ts";

export type ContinuePlace = "pageOfPages" | "howFarIn";

export interface ContinueProgress {
  readonly upNext: SeriesBook | null;
  readonly bookCount: number;
  readonly readCount: number;
  readonly secondsLeft: number | null;
}

export interface ReadCounts {
  readonly read: number;
  readonly total: number;
}

export interface ContinueWords {
  readonly allRead: () => string;
  readonly allReadBody: () => string;
  readonly readCount: (counts: ReadCounts) => string;
}

export const SERIES_CONTINUE_WORDS: ContinueWords = {
  allRead: m.series_all_read,
  allReadBody: m.series_all_read_body,
  readCount: m.series_read_count,
};

export const VOLUME_CONTINUE_WORDS: ContinueWords = {
  allRead: m.series_volume_all_read,
  allReadBody: m.series_volume_all_read_body,
  readCount: m.series_volume_read_count,
};

export const VOLUMES_CONTINUE_WORDS: ContinueWords = {
  ...SERIES_CONTINUE_WORDS,
  readCount: m.series_volumes_read_count,
};

export interface CountedContinue {
  readonly progress: ContinueProgress;
  readonly words: ContinueWords;
}

export function countedByVolumes(
  overview: ContinueProgress &
    Pick<SeriesOverview, "volumesRead" | "missingVolumes">,
): CountedContinue {
  const { volumesRead, missingVolumes } = overview;
  return volumesRead === null
    ? { progress: overview, words: SERIES_CONTINUE_WORDS }
    : {
        progress: {
          ...overview,
          bookCount: volumesRead.volumes + missingVolumeCount(missingVolumes),
          readCount: volumesRead.read,
        },
        words: VOLUMES_CONTINUE_WORDS,
      };
}

const NO_BREAK_SPACE = "\u00a0";

export function unbrokenReadingTime(seconds: number): string {
  return readingTime(seconds).replaceAll(" ", NO_BREAK_SPACE);
}

export function withSeriesTimeLeft(
  where: string,
  secondsLeft: number,
  timeWords: (seconds: number) => string = readingTime,
): string {
  const { hours, minutes } = wholeHoursAndMinutes(secondsLeft);
  return hours === 0 && minutes === 0
    ? m.series_time_left_short({ where })
    : m.series_time_left({ where, time: timeWords(secondsLeft) });
}

const HOW_FAR_IN: readonly {
  readonly from: number;
  readonly words: () => string;
}[] = [
  { from: 0.87, words: m.series_strip_nearly_done },
  { from: 0.62, words: m.series_strip_three_quarters_in },
  { from: 0.37, words: m.series_strip_halfway },
  { from: 0.12, words: m.series_strip_quarter_in },
];

export function howFarThrough(share: number): string {
  const reached = HOW_FAR_IN.find(({ from }) => share >= from);
  return reached === undefined
    ? m.series_strip_just_started()
    : reached.words();
}

const MIDDLE_OF_A_PAGE = 0.5;

export function placeInChapter(
  page: number,
  pages: number,
): string | undefined {
  if (pages <= 0) {
    return undefined;
  }
  const share = (page - MIDDLE_OF_A_PAGE) / pages;
  return howFarThrough(Math.min(1, Math.max(0, share)));
}

export function longStripWhere(
  title: string,
  page: number | null,
  pages: number | null,
): string {
  if (page === null) {
    return title;
  }
  const where = pages === null ? undefined : placeInChapter(page, pages);
  return where === undefined
    ? m.series_continue_where_unknown({ title, page })
    : m.series_continue_how_far({ title, where });
}
