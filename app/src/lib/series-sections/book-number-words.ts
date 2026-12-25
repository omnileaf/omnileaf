import type {
  NumberedNames,
  NumberRange,
  SeriesBook,
} from "#lib/ipc/bindings.ts";
import { joinedList } from "#lib/language/joined-list.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";

type KindAndNumbers = Pick<SeriesBook, "kind" | "numbers">;

export type NamedBook = KindAndNumbers & Pick<SeriesBook, "title">;

export type TitledBook = NamedBook & Pick<SeriesBook, "ownTitle">;

export type NumberedBook = NamedBook & Pick<SeriesBook, "volume">;

export interface GapWords {
  readonly title: string;
  readonly label: string;
}

interface RangeNames {
  readonly one: (inputs: { number: number }) => string;
  readonly many: (inputs: { first: number; last: number }) => string;
}

const VOLUME_NAMES: RangeNames = {
  one: m.series_volume,
  many: m.series_volumes_range,
};

const CHAPTER_NAMES: RangeNames = {
  one: m.series_chapter,
  many: m.series_chapters_range,
};

function rangeWords(range: NumberRange, names: RangeNames): string {
  return range.first === range.last
    ? names.one({ number: range.first })
    : names.many(range);
}

export type BookKindName = "volume" | "chapter" | "book";

type BookName =
  | { readonly kind: "volume" | "chapter"; readonly numbers: NumberRange }
  | { readonly kind: "book" };

function bookName({ kind, numbers }: KindAndNumbers): BookName {
  if (numbers === null) {
    return { kind: "book" };
  }
  switch (kind) {
    case "volume":
    case "chapter":
      return { kind, numbers };
    case "special":
    case null:
      return { kind: "book" };
  }
}

export function bookKindName(book: KindAndNumbers): BookKindName {
  return bookName(book).kind;
}

export function bookWords(book: NamedBook): string {
  const name = bookName(book);
  switch (name.kind) {
    case "volume":
      return rangeWords(name.numbers, VOLUME_NAMES);
    case "chapter":
      return rangeWords(name.numbers, CHAPTER_NAMES);
    case "book":
      return book.title;
  }
}

const A_NUMBER_WITH_EVERY_MARK = 12_345.5;

const ONLY_A_NUMBER =
  /^(?:(?:vol(?:ume)?|chapter|ch|tome|book|part|episode|ep|issue|no|v)\.? ?)?[#第제]?\p{Nd}+(?:\.\p{Nd}+)?(?: ?[巻卷話话권화])?$/iu;

export function saysOnlyANumber(title: string): boolean {
  return ONLY_A_NUMBER.test(title);
}

/** The long form, for lists a reader picks a book from: its number, then the title its own details give. */
export function bookListWords(book: TitledBook): string {
  const words = bookWords(book);
  return bookName(book).kind === "book" ||
    book.ownTitle === null ||
    saysOnlyANumber(book.ownTitle)
    ? words
    : m.series_book_titled({ book: words, title: book.ownTitle });
}

/** Every name a search finds a book by: the words lists show and the name of its file. */
export function searchedBookNames(book: TitledBook): readonly string[] {
  return [bookListWords(book), book.title];
}

function numberMark(
  type: "decimal" | "group",
  numbers: Intl.NumberFormat,
): string {
  return (
    numbers
      .formatToParts(A_NUMBER_WITH_EVERY_MARK)
      .find((part) => part.type === type)?.value ?? ""
  );
}

/** How a book is named by its numbers in the language shown, for a search outside the interface. */
export function numberedNames(): NumberedNames {
  const [first, last] = [1, 2];
  const numbers = new Intl.NumberFormat(getLocale());
  const named = (words: string): string =>
    words
      .replace(numbers.format(first), "{first}")
      .replace(numbers.format(last), "{last}");
  return {
    volume: named(VOLUME_NAMES.one({ number: first })),
    volumes: named(VOLUME_NAMES.many({ first, last })),
    chapter: named(CHAPTER_NAMES.one({ number: first })),
    chapters: named(CHAPTER_NAMES.many({ first, last })),
    decimalMark: numberMark("decimal", numbers),
    groupMark: numberMark("group", numbers),
  };
}

export function chapterRunWords(chapters: NumberRange | undefined): string {
  return chapters === undefined
    ? m.series_chapters_unnumbered()
    : rangeWords(chapters, CHAPTER_NAMES);
}

export function volumeWords(book: NumberedBook): string | undefined {
  return book.kind === "chapter" && book.volume !== null
    ? m.series_in_volume({ number: book.volume })
    : undefined;
}

export function missingVolumeCount(missing: readonly NumberRange[]): number {
  return missing.reduce(
    (count, { first, last }) => count + last - first + 1,
    0,
  );
}

export function gapWords(missing: NumberRange): GapWords {
  return {
    title: rangeWords(missing, VOLUME_NAMES),
    label: m.series_gap_label({
      count: missingVolumeCount([missing]),
      volumes: missingVolumeNumbers([missing]),
    }),
  };
}

const LONGEST_RUN_NAMED_ONE_BY_ONE = 2;

function runNumbers(
  { first, last }: NumberRange,
  numbers: Intl.NumberFormat,
): string[] {
  return last - first + 1 <= LONGEST_RUN_NAMED_ONE_BY_ONE
    ? [...new Set([first, last])].map((number) => numbers.format(number))
    : [numbers.formatRange(first, last)];
}

export function missingVolumeNumbers(missing: readonly NumberRange[]): string {
  const numbers = new Intl.NumberFormat(getLocale());
  return joinedList(missing.flatMap((run) => runNumbers(run, numbers)));
}
