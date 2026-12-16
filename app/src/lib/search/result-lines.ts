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

const FIRST_SLOT = "\u0001";
const SECOND_SLOT = "\u0002";

function plain(text: string): TitlePart[] {
  return text === "" ? [] : [{ text, isMatch: false }];
}

/** Fills a message's two slots with runs of words, keeping the message's own words and order around them. */
function filled(
  formatted: string,
  first: readonly TitlePart[],
  second: readonly TitlePart[] = [],
): TitlePart[] {
  const parts: TitlePart[] = [];
  let run = "";
  for (const letter of formatted) {
    if (letter === FIRST_SLOT || letter === SECOND_SLOT) {
      parts.push(...plain(run), ...(letter === FIRST_SLOT ? first : second));
      run = "";
    } else {
      run += letter;
    }
  }
  return [...parts, ...plain(run)];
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
  }
}

function shownName(
  match: Exclude<SeriesMatch, { field: "title" }>,
  index: number,
  usesStandIns: boolean,
): string {
  if (!usesStandIns) {
    return match.name;
  }
  return match.field === "tag" ? tagStandIn(index) : writerStandIn(match.name);
}

function fieldParts(
  match: SeriesMatch,
  index: number,
  typed: string,
  usesStandIns: boolean,
): TitlePart[] {
  if (match.field === "title") {
    return plain(fieldName(match));
  }
  const name = shownName(match, index, usesStandIns);
  return filled(
    m.search_matched_in({ field: fieldName(match), words: FIRST_SLOT }),
    usesStandIns ? plain(name) : matchedWords(name, typed),
  );
}

/** Where the words matched a series, its fields joined and the matched words marked as the title's are. */
export function matchedLine(
  matched: readonly SeriesMatch[],
  typed: string,
  usesStandIns: boolean,
): TitlePart[] {
  const [first, second] = matched.map((match, index) =>
    fieldParts(match, index, typed, usesStandIns),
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
    .map((part) => part.text)
    .join("");
  return matched === ""
    ? m.search_result_name_unmatched({ title, count: countLine })
    : m.search_result_name({ title, matched, count: countLine });
}
