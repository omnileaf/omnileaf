import { m } from "#lib/paraglide/messages.js";
import { saysOnlyANumber } from "#lib/series-sections/book-number-words.ts";

export interface MoreHeading {
  readonly lead: string;
  readonly tail: string;
}

export function moreHeading(
  bookTitle: string,
  seriesTitle: string,
): MoreHeading {
  return saysOnlyANumber(bookTitle)
    ? { lead: seriesTitle, tail: m.reader_more_volume({ volume: bookTitle }) }
    : { lead: bookTitle, tail: "" };
}
