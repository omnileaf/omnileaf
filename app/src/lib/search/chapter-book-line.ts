import { m } from "#lib/paraglide/messages.js";
import { volumeTileTitle } from "#lib/series-sections/volume-tile-words.ts";

/** A chapter's series, then the volume it is read inside where it is in one. */
export function chapterBookLine(
  seriesTitle: string,
  volume: number | null,
): string {
  return volume === null
    ? seriesTitle
    : m.search_chapter_in_book({
        series: seriesTitle,
        book: volumeTileTitle(volume),
      });
}
