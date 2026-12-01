import type {
  BookKind,
  BookSection,
  NumberRange,
  SeriesSection,
  VolumesRead,
} from "#lib/ipc/bindings.ts";

export interface SampleNumbering {
  readonly kind: BookKind | null;
  readonly numbers: NumberRange | null;
  readonly volume: number | null;
  readonly section: BookSection | null;
}

const FILED_CHAPTER_TITLE = /^Volume (?<volume>\d+) · Chapter (?<chapter>\d+)/u;
const NUMBERED_TITLE = /^(?<marker>Volume|Chapter) (?<number>\d+)/u;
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
  const groups = NUMBERED_TITLE.exec(title)?.groups;
  if (groups?.marker === undefined || groups.number === undefined) {
    return NOT_PLACED;
  }
  const kind = groups.marker === "Volume" ? "volume" : "chapter";
  const number = Number(groups.number);
  return {
    kind,
    numbers: { first: number, last: number },
    volume: null,
    section: SECTION_OF_KIND[kind],
  };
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

export function missingVolumes(
  books: readonly SampleNumbering[],
): NumberRange[] {
  const present = new Set(
    books.flatMap((book) =>
      book.kind === "volume" && book.numbers !== null
        ? [book.numbers.first]
        : book.volume === null
          ? []
          : [book.volume],
    ),
  );
  const highest = Math.max(0, ...present);
  const missing: NumberRange[] = [];
  for (let volume = present.has(0) ? 0 : 1; volume <= highest; volume += 1) {
    if (present.has(volume)) {
      continue;
    }
    const run = missing.at(-1);
    if (run?.last === volume - 1) {
      missing[missing.length - 1] = { first: run.first, last: volume };
    } else {
      missing.push({ first: volume, last: volume });
    }
  }
  return missing;
}

export function lastVolume(books: readonly SampleNumbering[]): number | null {
  const volumes = books.flatMap((book) =>
    book.kind === "volume" && book.numbers !== null
      ? [book.numbers.last]
      : book.volume === null
        ? []
        : [book.volume],
  );
  return volumes.length === 0 ? null : Math.max(...volumes);
}
