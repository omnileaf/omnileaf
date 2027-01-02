import type {
  BookKind,
  BookSection,
  ChapterVolume,
  NumberRange,
  SeriesBook,
  SeriesSection,
  VolumesRead,
} from "#lib/ipc/bindings.ts";

export interface SampleNumbering {
  readonly kind: BookKind | null;
  readonly numbers: NumberRange | null;
  readonly volume: number | null;
  readonly section: BookSection | null;
}

const DISPLAYED_RANGES = 12;
const FILED_CHAPTER_TITLE = /^Volume (?<volume>\d+) · Chapter (?<chapter>\d+)/u;
const NUMBERED_TITLE = /^(?<marker>Volume|Chapter) (?<number>\d+)/u;
const SPECIAL_TITLE = /^Special \d+| SP\d+$/u;
const FILE_NAMED = /^Sample Series \d+ (?<marker>[vc])(?<number>\d+)$/u;
const TITLED = /^(?:Volume|Chapter) \d+ · (?!Chapter \d)(?<own>.+)$/u;
const SPECIAL: SampleNumbering = {
  kind: "special",
  numbers: null,
  volume: null,
  section: "specials",
};
const SECTION_OF_KIND = {
  volume: "volumes",
  chapter: "chapters",
} as const satisfies Record<string, BookSection>;
const SECTIONS_IN_ORDER: readonly BookSection[] = [
  "volumes",
  "chapters",
  "specials",
];
const NOT_PLACED: SampleNumbering = {
  kind: null,
  numbers: null,
  volume: null,
  section: null,
};

export function numberingOf(title: string): SampleNumbering {
  const filed = FILED_CHAPTER_TITLE.exec(title)?.groups;
  if (filed?.volume !== undefined && filed.chapter !== undefined) {
    const chapter = Number(filed.chapter);
    return {
      kind: "chapter",
      numbers: { first: chapter, last: chapter },
      volume: Number(filed.volume),
      section: "volumes",
    };
  }
  if (SPECIAL_TITLE.test(title)) {
    return SPECIAL;
  }
  const groups = (NUMBERED_TITLE.exec(title) ?? FILE_NAMED.exec(title))?.groups;
  if (groups?.marker === undefined || groups.number === undefined) {
    return NOT_PLACED;
  }
  const kind = ["Volume", "v"].includes(groups.marker) ? "volume" : "chapter";
  const number = Number(groups.number);
  return {
    kind,
    numbers: { first: number, last: number },
    volume: null,
    section: SECTION_OF_KIND[kind],
  };
}

/** A book's numbering, with the volume folder of a chapter whose title does not name it. */
export function bookNumberingOf(book: {
  readonly title: string;
  readonly volume?: number;
}): SampleNumbering {
  const numbering = numberingOf(book.title);
  return book.volume !== undefined && numbering.kind === "chapter"
    ? { ...numbering, volume: book.volume, section: "volumes" }
    : numbering;
}

export function ownTitleOf(book: {
  readonly title: string;
  readonly ownTitle?: string;
}): string | null {
  return book.ownTitle ?? TITLED.exec(book.title)?.groups?.own ?? null;
}

export function isListedIn(
  section: BookSection | null | undefined,
  book: SampleNumbering,
): boolean {
  return section === undefined || section === null || section === book.section;
}

export function isFiledInVolume(
  volume: number | null | undefined,
  book: SampleNumbering,
): boolean {
  return (
    volume === undefined ||
    volume === null ||
    (book.kind === "chapter" && book.volume === volume)
  );
}

export function sectionsOf(books: readonly ReadNumbering[]): SeriesSection[] {
  return SECTIONS_IN_ORDER.map((section) => {
    const held = books.filter(({ numbering }) => numbering.section === section);
    return {
      section,
      bookCount: held.length,
      readCount: held.filter(({ isRead }) => isRead).length,
    };
  }).filter(({ bookCount }) => bookCount > 0);
}

export interface ReadNumbering {
  readonly numbering: SampleNumbering;
  readonly isRead: boolean;
}

function volumeOf({ kind, numbers, volume }: SampleNumbering): number | null {
  return kind === "volume" ? (numbers?.first ?? null) : volume;
}

export function chapterCountOf(books: readonly SampleNumbering[]): number {
  return books.filter(({ section }) => section === "chapters").length;
}

export function volumeCountOf(books: readonly SampleNumbering[]): number {
  const spans = books
    .flatMap(({ kind, numbers, volume }) => {
      if (kind === "volume" && numbers !== null) {
        return [[numbers.first, numbers.last] as const];
      }
      return kind === "chapter" && volume !== null
        ? [[volume, volume] as const]
        : [];
    })
    .sort(([left], [right]) => left - right);
  let counted = 0;
  let covered = 0;
  for (const [first, last] of spans) {
    const next = Math.max(first, covered + 1);
    if (last >= next) {
      counted += last - next + 1;
      covered = last;
    }
  }
  return counted;
}

export function volumesReadOf(
  books: readonly ReadNumbering[],
): VolumesRead | null {
  const readByVolume = new Map<number, boolean>();
  for (const { numbering, isRead } of books) {
    const volume = volumeOf(numbering);
    if (volume !== null) {
      readByVolume.set(volume, (readByVolume.get(volume) ?? true) && isRead);
    }
  }
  const volumes = readByVolume.size;
  const read = [...readByVolume.values()].filter(Boolean).length;
  return volumes === 0 ? null : { volumes, read };
}

type BookNumbers = Pick<SampleNumbering, "kind" | "numbers" | "volume">;

function volumesHeld(books: readonly BookNumbers[]): NumberRange[] {
  return books.flatMap(({ kind, numbers, volume }) => {
    if (kind === "volume" && numbers !== null) {
      return [numbers];
    }
    return kind === "chapter" && volume !== null
      ? [{ first: volume, last: volume }]
      : [];
  });
}

function summarizedRanges(ranges: NumberRange[]) {
  ranges.sort((first, next) => first.first - next.first);
  const merged: NumberRange[] = [];
  for (const next of ranges) {
    const last = merged.at(-1);
    if (
      last !== undefined &&
      (next.first <= last.last ||
        (Number.isInteger(last.last) && next.first === last.last + 1))
    ) {
      merged[merged.length - 1] = {
        first: last.first,
        last: Math.max(last.last, next.last),
      };
    } else {
      merged.push(next);
    }
  }
  return {
    ranges: merged.slice(0, DISPLAYED_RANGES),
    moreRanges: Math.max(0, merged.length - DISPLAYED_RANGES),
  };
}

export function numberingSummary(books: readonly BookNumbers[]) {
  return {
    volumes: summarizedRanges(volumesHeld(books)),
    looseChapters: summarizedRanges(
      books.flatMap(({ kind, volume, numbers }) =>
        kind === "chapter" && volume === null && numbers !== null
          ? [numbers]
          : [],
      ),
    ),
  };
}

export function missingVolumes(
  books: readonly SampleNumbering[],
): NumberRange[] {
  const volumes = volumesHeld(books).sort((a, b) => a.first - b.first);
  const highest = volumes.reduce(
    (last, range) => Math.max(last, Math.floor(range.last)),
    0,
  );
  let next = volumes[0]?.first === 0 ? 0 : 1;
  const missing: NumberRange[] = [];
  for (const range of volumes) {
    const first = Math.ceil(range.first);
    const last = Math.floor(range.last);
    if (first > last) {
      continue;
    }
    if (first > next) {
      missing.push({ first: next, last: first - 1 });
    }
    next = Math.max(next, last + 1);
  }
  if (next <= highest) {
    missing.push({ first: next, last: highest });
  }
  return missing;
}

export function lastVolume(books: readonly SampleNumbering[]): number | null {
  return volumesHeld(books).reduce<number | null>(
    (last, range) => (last === null ? range.last : Math.max(last, range.last)),
    null,
  );
}

export function chapterVolumesOf(
  books: readonly Pick<SeriesBook, "kind" | "volume" | "reading">[],
): ChapterVolume[] {
  const counted = new Map<number, ChapterVolume>();
  for (const { kind, volume, reading } of books) {
    if (kind !== "chapter" || volume === null) {
      continue;
    }
    const before = counted.get(volume) ?? {
      volume,
      bookCount: 0,
      readCount: 0,
      startedCount: 0,
    };
    counted.set(volume, {
      volume,
      bookCount: before.bookCount + 1,
      readCount: before.readCount + Number(reading.state === "read"),
      startedCount:
        before.startedCount + Number(reading.state !== "notStarted"),
    });
  }
  return [...counted.values()].toSorted(
    (earlier, later) => earlier.volume - later.volume,
  );
}
