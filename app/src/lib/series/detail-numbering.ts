import { reportFailure } from "#lib/errors/report-failure.ts";
import {
  commands,
  type NumberRange,
  type SeriesBook,
  type SeriesOverview,
} from "#lib/ipc/bindings.ts";
import { joinedList } from "#lib/language/joined-list.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";

import { EVERY_BOOK_IN_ORDER } from "./book-listing.ts";

type NumberedSection = "volumes" | "chapters";
type BookCursor = Parameters<typeof commands.seriesBooks>[2];

export type DetailNumbering = Readonly<
  Record<NumberedSection, readonly NumberRange[] | undefined>
>;

export function hasDetailNumbering(overview: SeriesOverview): boolean {
  return overview.sections.some(
    ({ section }) => section === "volumes" || section === "chapters",
  );
}

function rangeIn(
  book: SeriesBook,
  section: NumberedSection,
): NumberRange | null {
  if (section === "chapters") {
    return book.kind === "chapter" && book.volume === null
      ? book.numbers
      : null;
  }
  if (book.kind === "volume") {
    return book.numbers;
  }
  return book.kind === "chapter" && book.volume !== null
    ? { first: book.volume, last: book.volume }
    : null;
}

function touches(first: NumberRange, next: NumberRange): boolean {
  return (
    next.first <= first.last ||
    (Number.isInteger(first.last) && next.first === first.last + 1)
  );
}

function mergedRanges(ranges: readonly NumberRange[]): NumberRange[] {
  const [first, ...later] = ranges.toSorted((a, b) => a.first - b.first);
  if (first === undefined) {
    return [];
  }
  const merged: NumberRange[] = [];
  let current = first;
  for (const next of later) {
    if (touches(current, next)) {
      current = {
        first: current.first,
        last: Math.max(current.last, next.last),
      };
    } else {
      merged.push(current);
      current = next;
    }
  }
  merged.push(current);
  return merged;
}

async function rangesIn(
  overview: SeriesOverview,
  section: NumberedSection,
  isHere: () => boolean,
): Promise<readonly NumberRange[] | undefined> {
  if (!overview.sections.some((held) => held.section === section)) {
    return [];
  }
  const listing = { ...EVERY_BOOK_IN_ORDER, section };
  const ranges: NumberRange[] = [];
  let after: BookCursor = null;
  while (isHere()) {
    let reply: Awaited<ReturnType<typeof commands.seriesBooks>>;
    try {
      reply = await commands.seriesBooks(overview.id, listing, after);
    } catch (error) {
      reportFailure(error);
      return undefined;
    }
    if (reply.status === "error" || !isHere()) {
      return undefined;
    }
    for (const book of reply.data.books) {
      const range = rangeIn(book, section);
      if (range !== null) {
        ranges.push(range);
      }
    }
    after = reply.data.next;
    if (after === null) {
      return mergedRanges(ranges);
    }
  }
  return undefined;
}

export async function readDetailNumbering(
  overview: SeriesOverview,
  isHere: () => boolean,
): Promise<DetailNumbering> {
  const [volumes, chapters] = await Promise.all([
    rangesIn(overview, "volumes", isHere),
    rangesIn(overview, "chapters", isHere),
  ]);
  return { volumes, chapters };
}

function numberWords(
  ranges: readonly NumberRange[] | undefined,
): string | undefined {
  if (ranges === undefined || ranges.length === 0) {
    return undefined;
  }
  const numbers = new Intl.NumberFormat(getLocale());
  return joinedList(
    ranges.map(({ first, last }) =>
      first === last ? numbers.format(first) : numbers.formatRange(first, last),
    ),
  );
}

export function detailedVolumes(
  present: readonly NumberRange[] | undefined,
  missing: readonly NumberRange[],
): string | undefined {
  const known = numberWords(present);
  const absent = numberWords(missing);
  if (absent === undefined) {
    return known;
  }
  return known === undefined
    ? m.series_detail_missing_volumes({ missing: absent })
    : m.series_detail_volumes_with_missing({ present: known, missing: absent });
}

export function detailedChapters(
  ranges: readonly NumberRange[] | undefined,
  lastVolume: number | null,
): string | undefined {
  const chapters = numberWords(ranges);
  return chapters === undefined || lastVolume === null
    ? chapters
    : m.series_detail_chapters_after_volume({ chapters, volume: lastVolume });
}
