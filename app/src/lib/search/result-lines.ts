import type {
  CreditRole,
  FoundSeries,
  ReadingPlace,
  SeriesMatch,
} from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";
import { tagStandIn, writerStandIn } from "#lib/screenshot-mode/stand-ins.ts";
import { bookWords } from "#lib/series-sections/book-number-words.ts";
import { bookStandIn } from "#lib/series/series-stand-ins.ts";

import { matchedWords, type TitlePart } from "./matched-words";

const ROLE_NAMES: Record<CreditRole, () => string> = {
  writer: m.search_matched_writer,
  penciller: m.search_matched_penciller,
  inker: m.search_matched_inker,
  colourist: m.search_matched_colourist,
  letterer: m.search_matched_letterer,
  coverArtist: m.search_matched_cover_artist,
  editor: m.search_matched_editor,
  translator: m.search_matched_translator,
};

/** A run of the line's words, set apart where it is a name out of the library, whose own direction is not the line's. */
export interface LineRun {
  readonly parts: readonly TitlePart[];
  readonly isName: boolean;
}

const FIRST_SLOT = "\u0001";
const SECOND_SLOT = "\u0002";

function plain(text: string): LineRun[] {
  return text === ""
    ? []
    : [{ parts: [{ text, isMatch: false }], isName: false }];
}

/** Fills a message's two slots with runs of words, keeping the message's own words and order around them. */
function filled(
  formatted: string,
  first: readonly LineRun[],
  second: readonly LineRun[] = [],
): LineRun[] {
  const runs: LineRun[] = [];
  let run = "";
  for (const letter of formatted) {
    if (letter === FIRST_SLOT || letter === SECOND_SLOT) {
      runs.push(...plain(run), ...(letter === FIRST_SLOT ? first : second));
      run = "";
    } else {
      run += letter;
    }
  }
  return [...runs, ...plain(run)];
}

function fieldName(match: SeriesMatch): string {
  switch (match.field) {
    case "title":
      return m.search_matched_title();
    case "tag":
      return m.search_matched_tag();
    case "person":
      return match.role === null
        ? m.search_matched_creator()
        : ROLE_NAMES[match.role]();
    case "chapterTitle":
      return m.search_matched_chapter_title();
  }
}

/** The words the field holds, or none where the field's own name says it all: a series' title is above the line, and a chapter's title has no stand-in to show in its place. */
function shownWords(match: SeriesMatch, usesStandIns: boolean): string | null {
  switch (match.field) {
    case "title":
      return null;
    case "tag":
      return usesStandIns ? tagStandIn(match.name) : match.name;
    case "person":
      return usesStandIns ? writerStandIn(match.name) : match.name;
    case "chapterTitle":
      return usesStandIns ? null : match.title;
  }
}

function fieldRuns(
  match: SeriesMatch,
  typed: string,
  usesStandIns: boolean,
): LineRun[] {
  const words = shownWords(match, usesStandIns);
  if (words === null) {
    return plain(fieldName(match));
  }
  const parts = usesStandIns
    ? [{ text: words, isMatch: false }]
    : matchedWords(words, typed);
  return filled(
    m.search_matched_in({ field: fieldName(match), words: FIRST_SLOT }),
    [{ parts, isName: true }],
  );
}

/** Where the words matched a series, its fields joined and the matched words marked as the title's are. */
export function matchedLine(
  matched: readonly SeriesMatch[],
  typed: string,
  usesStandIns: boolean,
): LineRun[] {
  const [first, second] = matched.map((match) =>
    fieldRuns(match, typed, usesStandIns),
  );
  if (first === undefined) {
    return [];
  }
  return second === undefined
    ? first
    : filled(
        m.search_matched_fields({ first: FIRST_SLOT, second: SECOND_SLOT }),
        first,
        second,
      );
}

export function readingPlaceWords(
  place: ReadingPlace,
  usesStandIns: boolean,
): string {
  return m.search_reading_place({
    book: usesStandIns ? bookStandIn(place.position) : bookWords(place),
    page: place.page,
  });
}

/** The count line, with where reading stands on the platforms whose designs say it. */
export function countAndPlace(
  count: string,
  place: ReadingPlace | null,
  showsPlace: boolean,
  usesStandIns: boolean,
): string {
  return place === null || !showsPlace
    ? count
    : m.search_count_and_place({
        count,
        place: readingPlaceWords(place, usesStandIns),
      });
}

/** The one name a screen reader reads for a result: its title, where it matched and its count line. */
export function resultName(
  title: string,
  found: Pick<FoundSeries, "matched">,
  countLine: string,
  typed: string,
  usesStandIns: boolean,
): string {
  const matched = matchedLine(found.matched, typed, usesStandIns)
    .flatMap(({ parts }) => parts.map(({ text }) => text))
    .join("");
  return matched === ""
    ? m.search_result_name_unmatched({ title, count: countLine })
    : m.search_result_name({ title, matched, count: countLine });
}
