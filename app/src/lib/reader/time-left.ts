import {
  readingTime,
  wholeHoursAndMinutes,
} from "#lib/history/reading-time.ts";
import { m } from "#lib/paraglide/messages.js";
import type { BookKindName } from "#lib/series-sections/book-number-words.ts";

const TIME_LEFT_IN = {
  volume: m.reader_time_left_volume,
  chapter: m.reader_time_left_chapter,
  book: m.reader_time_left_book,
} satisfies Record<BookKindName, (inputs: { time: string }) => string>;

const UNDER_A_MINUTE_LEFT_IN = {
  volume: m.reader_time_left_short_volume,
  chapter: m.reader_time_left_short_chapter,
  book: m.reader_time_left_short_book,
} satisfies Record<BookKindName, () => string>;

export function timeLeftWords(secondsLeft: number, kind: BookKindName): string {
  const { hours, minutes } = wholeHoursAndMinutes(secondsLeft);
  return hours === 0 && minutes === 0
    ? UNDER_A_MINUTE_LEFT_IN[kind]()
    : TIME_LEFT_IN[kind]({ time: readingTime(secondsLeft) });
}
