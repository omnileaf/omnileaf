import type { SampleBackupsMade } from "./sample-backups.ts";
import type {
  HarbourChapters,
  LinkedFolder,
  SampleContent,
} from "./sample-content.ts";
import {
  DESIGN_CONTENT,
  DESIGN_FILE_SUMMARY,
} from "./sample-design-content.ts";
import {
  LONG_CHAPTER_TITLES,
  LONG_TITLE,
  NOT_STARTED,
  READ,
  type SampleArt,
  type SampleBook,
  type SampleCreator,
  type SampleFile,
  type SampleReading,
  type SampleSeries,
  STRIP_SERIES_NUMBER,
  book,
  sampleLibrary,
  series,
  stripChapters,
  volumes,
} from "./sample-library.ts";
import { SAMPLE_FILE_CONTENT, harbourLetters } from "./sample-states.ts";

export const DESIGN_VARIANT_KINDS = [
  "designs-chapters",
  "designs-tabs",
  "designs-all-read",
  "designs-empty-series",
  "designs-right-to-left",
  "designs-200-chapters",
  "designs-long-title",
  "designs-128-series",
  "designs-webtoon",
  "designs-long-text",
  "designs-edit-details",
  "designs-not-connected",
  "designs-long-title-library",
  "designs-cover-near-white",
  "designs-cover-near-black",
  "designs-cover-red",
  "designs-one-category",
  "designs-one-series",
  "designs-empty-category",
  "designs-no-related",
  "designs-volume-gaps",
  "designs-long-title-history",
  "designs-grouped-history",
  "designs-split-series",
  "designs-not-connected-search",
  "designs-first-launch",
  "designs-long-home-path",
  "designs-strip",
  "designs-first-launch-unreadable",
  "designs-settings-folders",
  "designs-no-downloads",
  "designs-reader-problems",
  "designs-tabs-volume-10",
  "designs-volume-5-started",
  "designs-harbour-search",
  "designs-more-categories",
  "designs-edit-details-two-people",
  "designs-chapter-not-connected",
  "designs-file-named",
  "designs-backups",
  "designs-backups-hidden",
] as const;

/** A backup the designs name: that many days before 20 December 2026, at that time. */
const backedUp = (daysAgo: number, minute: number, hour = 14): number =>
  Date.UTC(2026, 11, 20 - daysAgo, hour, minute);

const DESIGN_BACKUPS: SampleBackupsMade = {
  device: "Galaxy S24",
  atMs: [2, 5, 1, 3, 0, 2, 4, 1].map((minute, daysAgo) =>
    backedUp(daysAgo, minute),
  ),
  listed: 7,
  nextAtMs: backedUp(0, 45, 16),
  beforeRestoreAtMs: backedUp(0, 50, 16),
  readSince: false,
  alwaysNamesFolders: false,
};

const BACKED_UP = { made: DESIGN_BACKUPS, homeName: "Home" } as const;

type Rewrite = (series: SampleSeries) => SampleSeries;
type ShelfRewrite = (
  shelf: SampleSeries[],
  sixthVolume: SampleFile,
) => SampleSeries[];

const rewriting =
  (number: number, change: Rewrite): ShelfRewrite =>
  (shelf) =>
    shelf.map((one) => (one.number === number ? change(one) : one));

const inOrder =
  (...rewrites: readonly ShelfRewrite[]): ShelfRewrite =>
  (shelf, sixthVolume) =>
    rewrites.reduce(
      (rewritten, rewrite) => rewrite(rewritten, sixthVolume),
      shelf,
    );

function derived(
  rewrite: ShelfRewrite,
  changes: Partial<SampleContent> = {},
): SampleContent {
  return {
    ...DESIGN_CONTENT,
    ...changes,
    shelf: (sixthVolume) =>
      rewrite(DESIGN_CONTENT.shelf(sixthVolume), sixthVolume),
  };
}

const withBooks = (
  one: SampleSeries,
  books: SampleSeries["books"],
): SampleSeries => ({ ...one, books });

const started = (page: number): SampleReading => ({ state: "started", page });
const CHAPTER_PAGES = 24;
const SIXTH_VOLUME = 6;

function newBook(title: string, pages: number): SampleBook {
  return { ...book(title, pages), isNew: true };
}

function chaptersNinetySevenTo102(): SampleBook[] {
  return [
    book("Chapter 97", CHAPTER_PAGES, READ),
    book("Chapter 98", CHAPTER_PAGES, READ),
    book("Chapter 99", CHAPTER_PAGES, started(9)),
    book("Chapter 100", CHAPTER_PAGES),
    newBook("Chapter 101", CHAPTER_PAGES),
    newBook("Chapter 102", CHAPTER_PAGES),
  ];
}

const withChapters: Rewrite = (one) =>
  withBooks(one, [...one.books, ...chaptersNinetySevenTo102()]);

const SPECIALS = [book("Special 1", 20), book("Special 2", 20)];

const VOLUME_PAGES = [
  188, 176, 192, 184, 190, 186, 200, 196, 188, 190, 182, 192,
];
const VOLUME_THREE_CHAPTERS: readonly (readonly [number, SampleReading])[] = [
  [24, READ],
  [24, READ],
  [22, started(6)],
  [22, NOT_STARTED],
  [22, NOT_STARTED],
  [24, NOT_STARTED],
  [24, NOT_STARTED],
  [24, NOT_STARTED],
];
const FIRST_FILED_CHAPTER = 17;
const SERIES_04_YEAR = 2019;

function twelveVolumes(
  sixthVolume: SampleFile,
  volumeThree: SampleBook[],
): SampleBook[] {
  const volume = (number: number): SampleBook => {
    const pageCount = VOLUME_PAGES[number - 1] ?? 180;
    const reading: SampleReading =
      number === 10 ? started(42) : number === 12 ? NOT_STARTED : READ;
    return {
      ...book(`Volume ${String(number)}`, pageCount, reading),
      isNew: number === 12,
      file: number === SIXTH_VOLUME ? sixthVolume : "present",
    };
  };
  return Array.from({ length: 12 }, (_, index) =>
    index === 2 ? volumeThree : [volume(index + 1)],
  ).flat();
}

const filedVolumeThree = (): SampleBook[] =>
  VOLUME_THREE_CHAPTERS.map(([pages, reading], index) =>
    book(
      `Volume 3 · Chapter ${String(FIRST_FILED_CHAPTER + index)}`,
      pages,
      reading,
    ),
  );

const plainVolumeThree = (): SampleBook[] => [
  book("Volume 3", VOLUME_PAGES[2] ?? 192, started(14)),
];

const readVolumeThree = (): SampleBook[] => [
  book("Volume 3", VOLUME_PAGES[2] ?? 192, READ),
];

const COVER_TONES = 5;

/** The covers of the volumes in the tones the designs give them, one after another from Volume 1. */
const inDesignTones: Rewrite = (one) =>
  withBooks(
    one,
    one.books.map((each) => {
      const found = /^Volume (\d+)$/u.exec(each.title);
      return found === null
        ? each
        : {
            ...each,
            art: (((Number(found[1]) - 1) % COVER_TONES) + 1) as SampleArt,
          };
    }),
  );

const seriesFourInTabs =
  (volumeThree: () => SampleBook[]): ShelfRewrite =>
  (shelf, sixthVolume) =>
    rewriting(4, (one) => ({
      ...one,
      year: SERIES_04_YEAR,
      readingDirection: "rightToLeft",
      books: [
        ...twelveVolumes(sixthVolume, volumeThree()),
        ...chaptersNinetySevenTo102(),
        ...SPECIALS,
      ],
    }))(shelf, sixthVolume);

const CHAPTERS_OF_SERIES_11 = 200;
const CURRENT_CHAPTER_OF_SERIES_11 = 148;
const BOOKMARKED_OF_SERIES_11 = 146;

function twoHundredChapters(): SampleBook[] {
  return Array.from({ length: CHAPTERS_OF_SERIES_11 }, (_, index) => {
    const number = index + 1;
    const reading: SampleReading =
      number < CURRENT_CHAPTER_OF_SERIES_11
        ? READ
        : number === CURRENT_CHAPTER_OF_SERIES_11
          ? started(9)
          : NOT_STARTED;
    const pages =
      number < CURRENT_CHAPTER_OF_SERIES_11
        ? 22
        : number === CURRENT_CHAPTER_OF_SERIES_11
          ? 24
          : 26;
    const name = LONG_CHAPTER_TITLES[number];
    return {
      ...book(
        name === undefined
          ? `Chapter ${String(number)}`
          : `Chapter ${String(number)} · ${name}`,
        pages,
        reading,
      ),
      isBookmarked: number === BOOKMARKED_OF_SERIES_11,
    };
  });
}

const AUTHOR_A = "Author A";
const LONG_TITLED_SERIES = 19;
const LONG_TITLE_SHELF_ORDER = [1, 4, 2, 19, 3, 5, 6, 8, 9, 10, 11, 12, 7];

const LONG_TITLED_BOOKS: readonly (readonly [string, number, SampleReading])[] =
  [
    ["Volume 1 · Arrival at the Harbour Gate", 188, READ],
    ["Volume 2 · The Lighthouse Keeper and the Long Winter", 176, READ],
    ["Volume 3 · Letters from Across the Northern Sea", 192, started(14)],
    ["Volume 4 · A Quiet Season by the Northern Sea", 184, NOT_STARTED],
    ["Volume 5 · The Lamp at Low Tide", 190, NOT_STARTED],
    ["Volume 6 · A Letter Unsent", 186, NOT_STARTED],
    ["Volume 7 · The Second Winter", 200, NOT_STARTED],
    ["Volume 8 · What the Keeper Kept", 196, NOT_STARTED],
  ];
const BOOKMARKED_OF_LONG_TITLED = new Set([1, 2]);

function withoutAuthorA(one: SampleSeries): SampleSeries {
  return {
    ...one,
    creators: one.creators.filter(({ name }) => name !== AUTHOR_A),
  };
}

const longTitle: ShelfRewrite = (shelf) => {
  const pick = (number: number): SampleSeries | undefined =>
    shelf.find((one) => one.number === number);
  const longTitled = series(
    LONG_TITLED_SERIES,
    LONG_TITLE,
    2,
    LONG_TITLED_BOOKS.map(([title, pages, reading], index) => ({
      ...book(title, pages, reading),
      isBookmarked: BOOKMARKED_OF_LONG_TITLED.has(index),
    })),
    {
      format: "Light novel",
      creators: [
        { name: AUTHOR_A, roles: ["writer"] },
        { name: "Author B", roles: ["writer"] },
        { name: "Author C", roles: ["penciller"] },
        { name: "Author D", roles: ["penciller"] },
      ],
      summary:
        "A lighthouse keeper’s apprentice spends a winter at the harbour gate, writing letters to a sister across the northern sea.",
      tags: ["Slice of life", "Sea", "Letters"],
    },
  );
  const seven = pick(7);
  return LONG_TITLE_SHELF_ORDER.flatMap((number) => {
    const found = number === LONG_TITLED_SERIES ? longTitled : pick(number);
    if (found === undefined) {
      return [];
    }
    switch (number) {
      case 4:
        return [
          {
            ...withoutAuthorA(found),
            related: [
              { number: 7, reason: { kind: "sharedTag" as const, tag: "Sea" } },
              {
                number: 6,
                reason: { kind: "sharedTag" as const, tag: "Slice of life" },
              },
            ],
          },
        ];
      case 5:
        return [
          {
            ...found,
            creators: [{ name: "Author B", roles: ["writer" as const] }],
          },
        ];
      case 6:
        return [
          {
            ...found,
            creators: [
              {
                name: AUTHOR_A,
                roles: ["writer" as const, "letterer" as const],
              },
            ],
          },
        ];
      case 10:
        return [
          {
            ...found,
            creators: [{ name: "Author D", roles: ["penciller" as const] }],
          },
        ];
      case 7:
        return [seven === undefined ? found : withoutAuthorA(seven)];
      default:
        return [found];
    }
  });
};

const FIRST_FILLER = 13;
const LIBRARY_SIZE = 128;
const CATEGORY_SIZES = {
  reading: 6,
  manga: 64,
  comics: 41,
  "plan-to-read": 12,
} as const;
const JAPANESE_FILLERS = 21;
const OTHER_LANGUAGES = ["en", "fr", "de"] as const;
const EXTRA_TAGS: readonly (readonly [string, number])[] = [
  ["Slice of life", 10],
  ["Seinen", 5],
  ["Letters", 1],
  ["Mystery", 7],
  ["Romance", 4],
  ["Sports", 3],
  ["Humour", 5],
  ["School", 4],
  ["Historical", 3],
  ["Fantasy", 2],
  ["Adventure", 2],
  ["Horror", 1],
  ["Science fiction", 1],
];

interface Fillers {
  readonly series: SampleSeries[];
  readonly byCategory: Record<keyof typeof CATEGORY_SIZES, number[]>;
  readonly uncategorised: number[];
}

function fillersFor(): Fillers {
  const numbers = Array.from(
    { length: LIBRARY_SIZE - FIRST_FILLER + 1 },
    (_, index) => FIRST_FILLER + index,
  );
  const taken = new Map<number, string[]>();
  let cursor = 0;
  for (const [tag, count] of EXTRA_TAGS) {
    for (let held = 0; held < count; held += 1) {
      const number = numbers[(cursor + held) % numbers.length] ?? FIRST_FILLER;
      taken.set(number, [...(taken.get(number) ?? []), tag]);
    }
    cursor += count;
  }
  const byCategory: Fillers["byCategory"] = {
    reading: [],
    manga: [],
    comics: [],
    "plan-to-read": [],
  };
  const uncategorised: number[] = [];
  const room = {
    reading: CATEGORY_SIZES.reading - 3,
    manga: CATEGORY_SIZES.manga - 4,
    comics: CATEGORY_SIZES.comics - 2,
    "plan-to-read": CATEGORY_SIZES["plan-to-read"] - 1,
  };
  let rest = [...numbers];
  for (const name of ["reading", "manga", "comics", "plan-to-read"] as const) {
    byCategory[name] = rest.slice(0, room[name]);
    rest = rest.slice(room[name]);
  }
  uncategorised.push(...rest);
  return {
    series: numbers.map((number, index) => ({
      ...series(
        number,
        `Sample Series ${String(number)}`,
        (((number - 1) % 5) + 1) as SampleSeries["art"],
        volumes(2, 0),
        {
          tags: taken.get(number) ?? [],
          format: byCategory.comics.includes(number) ? "Comic" : "Manga",
        },
      ),
      language:
        index < JAPANESE_FILLERS
          ? "ja"
          : (OTHER_LANGUAGES[
              (index - JAPANESE_FILLERS) % OTHER_LANGUAGES.length
            ] ?? null),
    })),
    byCategory,
    uncategorised,
  };
}

function hundredAndTwentyEight(): SampleContent {
  const fillers = fillersFor();
  const union = (
    base: ReadonlySet<number> | undefined,
    more: readonly number[],
  ): ReadonlySet<number> => new Set([...(base ?? []), ...more]);
  const category = (id: string) => DESIGN_CONTENT.categories.get(id);
  const [manga, comics, books] = DESIGN_CONTENT.linkedFolders;
  const bookFillers = [
    ...fillers.byCategory.reading,
    ...fillers.byCategory["plan-to-read"],
    ...fillers.uncategorised,
  ];
  return derived((shelf) => [...shelf, ...fillers.series], {
    categories: new Map([
      ["reading", union(category("reading"), fillers.byCategory.reading)],
      ["manga", union(category("manga"), fillers.byCategory.manga)],
      ["comics", union(category("comics"), fillers.byCategory.comics)],
      [
        "plan-to-read",
        union(category("plan-to-read"), fillers.byCategory["plan-to-read"]),
      ],
    ]),
    linkedFolders:
      manga === undefined || comics === undefined || books === undefined
        ? DESIGN_CONTENT.linkedFolders
        : [
            { ...manga, series: union(manga.series, fillers.byCategory.manga) },
            {
              ...comics,
              series: union(comics.series, fillers.byCategory.comics),
            },
            { ...books, series: union(books.series, bookFillers) },
          ],
    missingFolderSeries: union(
      DESIGN_CONTENT.missingFolderSeries ?? undefined,
      fillers.byCategory.comics,
    ),
  });
}

const CREATORS_BY_GROUP: ReadonlyMap<number, readonly SampleCreator[]> =
  new Map([
    [1, [{ name: AUTHOR_A, roles: ["writer", "penciller"] }]],
    [2, [{ name: "Author B", roles: ["writer"] }]],
    [4, [{ name: AUTHOR_A, roles: ["writer", "penciller"] }]],
    [5, [{ name: "Author B", roles: ["writer"] }]],
    [6, []],
    [7, [{ name: AUTHOR_A, roles: ["writer"] }]],
  ]);

const WEBTOON_CHAPTERS = 142;
const WEBTOON_PAGES = 64;
const WEBTOON_UNREAD_PAGES = 58;
const WEBTOON_CURRENT = 138;

function webtoonChapters(): SampleBook[] {
  return Array.from({ length: WEBTOON_CHAPTERS }, (_, index) => {
    const number = index + 1;
    const reading: SampleReading =
      number < WEBTOON_CURRENT
        ? READ
        : number === WEBTOON_CURRENT
          ? started(WEBTOON_PAGES / 2)
          : NOT_STARTED;
    return {
      ...book(
        `Chapter ${String(number)}`,
        number > WEBTOON_CURRENT ? WEBTOON_UNREAD_PAGES : WEBTOON_PAGES,
        reading,
      ),
      isNew: number > WEBTOON_CHAPTERS - 2,
    };
  });
}

const WEBTOON_SERIES = 7;
const CURRENT_CHAPTER = `Chapter ${String(WEBTOON_CURRENT)}`;

/** The chapter being read sits on a drive that is away while the rest of the series stays connected. */
const awayCurrentChapter: Rewrite = (one) =>
  withBooks(
    one,
    one.books.map((each) =>
      each.title === CURRENT_CHAPTER
        ? { ...each, inMissingFolder: true }
        : each,
    ),
  );

const SERIES_02_PAGES = [180, 187, 190, 201, 185] as const;

const webtoonLibrary: ShelfRewrite = inOrder(
  seriesFourInTabs(plainVolumeThree),
  (shelf) =>
    shelf.map((one) => {
      const creators = CREATORS_BY_GROUP.get(one.number);
      return creators === undefined ? one : { ...one, creators };
    }),
  rewriting(4, (one) => ({
    ...one,
    related: [
      { number: 7, reason: { kind: "sameWriter" } },
      { number: 1, reason: { kind: "sameWriter" } },
      { number: 6, reason: { kind: "sharedTag", tag: "Slice of life" } },
    ],
  })),
  rewriting(WEBTOON_SERIES, (one) => ({
    ...withBooks(one, webtoonChapters()),
    format: "Webtoon",
    isStrip: true,
  })),
  rewriting(2, (one) =>
    withBooks(
      one,
      SERIES_02_PAGES.map((pages, index) =>
        book(
          `Volume ${String(index + 1)}`,
          pages,
          index < 2 ? READ : index === 2 ? started(42) : NOT_STARTED,
        ),
      ),
    ),
  ),
  rewriting(8, (one) => withBooks(one, volumes(4, 3))),
);

const LONG_NAMES = new Map([
  [1, LONG_TITLE],
  [
    4,
    "A Very Long Series Title That Keeps Going Past Two Lines on a Narrow Phone Screen",
  ],
  [
    2,
    "Sample Series With a Subtitle: The Harbour Gate Years, Collected Edition",
  ],
]);
const REPORT_LINES = 200;

function longReport(): string[] {
  const levels = ["INFO", "INFO", "WARN", "INFO"] as const;
  return Array.from(
    { length: REPORT_LINES },
    (_, index) =>
      `${levels[index % levels.length] ?? "INFO"} omnileaf_engine::scan: step ${String(index + 1)} of the scan of Folder ${String(731 + (index % 7))}`,
  );
}

const NOT_CONNECTED_SERIES = new Set([2, 4]);

const LONG_TITLED_ART = 4;

const longTitleInLibrary: ShelfRewrite = (shelf, sixthVolume) => {
  const asTiled = sampleLibrary(sixthVolume).find(
    ({ number }) => number === LONG_TITLED_SERIES,
  );
  return longTitle(shelf, sixthVolume).map((one) =>
    one.number === LONG_TITLED_SERIES && asTiled !== undefined
      ? { ...one, art: LONG_TITLED_ART, books: asTiled.books }
      : one,
  );
};

const FILE_PEOPLE: readonly SampleCreator[] = [
  { name: AUTHOR_A, roles: ["writer"] },
  { name: "Author C", roles: ["penciller"] },
  { name: "Author D", roles: ["colourist"] },
  { name: "Author E", roles: ["letterer"] },
  { name: "Author F", roles: ["coverArtist"] },
  { name: "Author G", roles: ["translator"] },
  { name: "Author H", roles: ["writer"] },
  { name: "Author J", roles: ["editor"] },
  { name: "Author K", roles: ["inker", "colourist"] },
  { name: "Author L", roles: [] },
  { name: "Author M", roles: ["writer"] },
  { name: "Author N", roles: [] },
];

const NEAR_WHITE_ART: SampleArt = 6;
const NEAR_BLACK_ART: SampleArt = 7;
const RED_ART: SampleArt = 8;
const SERIES_04 = 4;

const withArt =
  (art: SampleArt): Rewrite =>
  (one) => ({ ...one, art });

const onlyCategory = (
  id: string,
  members?: ReadonlySet<number>,
): ReadonlyMap<string, ReadonlySet<number>> =>
  new Map([
    [id, members ?? DESIGN_CONTENT.categories.get(id) ?? new Set<number>()],
  ]);

const FIRST_AWAY_BOOK = 6;
const FIFTH_VOLUME = 4;
const SEARCHED_AND_AWAY = new Set([2, 22]);

const COUNTED_FOLDER = {
  name: "Comics",
  location: "Internal storage › Comics",
  found: DESIGN_CONTENT.troubledFolders.counting.found,
} as const;
const LONG_HOME_PATH =
  "SD card › Backups › Reading › Omnileaf library (moved from the old phone)";

const MISSING_VOLUMES = new Set(["Volume 5", "Volume 6"]);
const UNSHARED_TAG = "Lighthouse";
const UNSHARED_WRITER = "Author Z";

/** Two volumes of the series History opens with, finished before the one it is left in, on the same day. */
const EARLIER_TODAY = [
  {
    series: SERIES_04,
    book: 1,
    isFinished: true,
    at: { daysAgo: 0, hour: 20, minute: 15 },
  },
  {
    series: SERIES_04,
    book: 0,
    isFinished: true,
    at: { daysAgo: 0, hour: 18, minute: 30 },
  },
] as const;

const longTitledReadLast = {
  series: LONG_TITLED_SERIES,
  book: 2,
  isFinished: false,
  at: { daysAgo: 0, hour: 21, minute: 40 },
} as const;

const FILE_NAMED_SERIES = 22;
const FILE_NAMED_TITLE = `Sample Series ${String(FILE_NAMED_SERIES)}`;

/** A series whose books carry their files' names: volumes, chapters and a special, two with a title of their own. */
const fileNamedSeries = (): SampleSeries =>
  series(FILE_NAMED_SERIES, FILE_NAMED_TITLE, 3, [
    book(`${FILE_NAMED_TITLE} v01`, 188, READ),
    book(`${FILE_NAMED_TITLE} v02`, 176, READ),
    {
      ...book(`${FILE_NAMED_TITLE} v03`, 192, started(14)),
      ownTitle: "Letters from Across the Northern Sea",
    },
    book(`${FILE_NAMED_TITLE} c012`, 24),
    {
      ...book(`${FILE_NAMED_TITLE} c013`, 24),
      ownTitle: "The Second Letter",
    },
    book(`${FILE_NAMED_TITLE} SP01`, 20),
  ]);

const fileNamedReadLast = {
  ...longTitledReadLast,
  series: FILE_NAMED_SERIES,
} as const;

const shortBookNames: Rewrite = (one) =>
  withBooks(
    one,
    one.books.map((each) => ({
      ...each,
      title: each.title.split(" · ")[0] ?? each.title,
    })),
  );

const LAST_CHAPTER_OF_STRIP = 12;
const CHAPTERS_OF_STRIP = 13;
const FOURTH_BOOK = 3;
const SALT_AND_LIGHTS = "Chapter 4 · Salt and Harbour Lights";
const VOLUME_OF_THE_GATE = 3;
const THE_GATE_AFTER_ITS_VOLUME = VOLUME_OF_THE_GATE;
const SEARCH_CHAPTERS: HarbourChapters = new Map([
  [2, new Map([[FOURTH_BOOK, SALT_AND_LIGHTS]])],
  [
    4,
    new Map([
      [THE_GATE_AFTER_ITS_VOLUME, "Chapter 12 · The Harbour Gate at Night"],
    ]),
  ],
]);
const AUTHOR_HARBOUR = "Author Harbour";
const BOOKS_OF_SERIES_01 = 12;

/** Series 04 keeps its volumes and gains the searched chapter, filed in the volume folder its reading is in. */
const withTheGateInItsVolume = (books: readonly SampleBook[]): SampleBook[] => [
  ...books.slice(0, THE_GATE_AFTER_ITS_VOLUME),
  {
    ...newBook("Chapter 12", books[VOLUME_OF_THE_GATE - 1]?.pageCount ?? 0),
    isNew: false,
    volume: VOLUME_OF_THE_GATE,
  },
  ...books.slice(THE_GATE_AFTER_ITS_VOLUME),
];

const harbourShelf: ShelfRewrite = (shelf) => {
  const four = shelf.find(({ number }) => number === SERIES_04);
  const rest = shelf.filter(({ number }) => number !== SERIES_04);
  return [
    ...(four === undefined
      ? []
      : [
          {
            ...four,
            tags: [...four.tags, "Harbour gate"],
            books: withTheGateInItsVolume(four.books),
          },
        ]),
    harbourLetters(),
    ...rest.map((one) => {
      switch (one.number) {
        case 1:
          return {
            ...one,
            creators: [{ name: AUTHOR_HARBOUR, roles: ["writer" as const] }],
            tags: ["Sea"],
            books: volumes(BOOKS_OF_SERIES_01, 9),
          };
        case 2:
          return withBooks(
            one,
            one.books.map((each, index) => ({
              ...each,
              title: `Chapter ${String(index + 1)}`,
            })),
          );
        default:
          return one;
      }
    }),
  ];
};

const folderIn = (index: number): LinkedFolder => {
  const found = DESIGN_CONTENT.linkedFolders[index];
  if (found === undefined) {
    throw new Error("the designs name three folders");
  }
  return found;
};
const MANGA_FOLDER = folderIn(0);
const COMICS_FOLDER = folderIn(1);
const BOOKS_FOLDER = folderIn(2);
const COMICS_WITH_BOOKS: LinkedFolder = {
  ...COMICS_FOLDER,
  series: new Set([...COMICS_FOLDER.series, ...BOOKS_FOLDER.series]),
};
const MANGA_BOOKS_IN_FIRST_LAUNCH = 214;
const BOOKS_IN_THE_COMICS_FOLDER = 214;
const SERIES_IN_THE_ONLY_FOLDER = 180;
const THIRD_VOLUME_OF_SERIES_04 = 2;
const SAVED_PAGE_OF_A_FAILING_READ = 15;

const readFiledVolumeThree = (): SampleBook[] =>
  filedVolumeThree().map((each) => ({ ...each, reading: READ }));

const continuingOnVolumeTen: Rewrite = (one) =>
  withBooks(
    one,
    one.books.map((each) => {
      switch (each.title) {
        case "Volume 11":
          return { ...each, reading: NOT_STARTED };
        case "Special 1":
          return { ...each, reading: READ };
        default:
          return each;
      }
    }),
  );

const asSampledSeriesFour: ShelfRewrite = (shelf, sixthVolume) => {
  const sampled = sampleLibrary(sixthVolume).find(
    ({ number }) => number === SERIES_04,
  );
  return rewriting(SERIES_04, (one) =>
    withBooks(
      one,
      one.books.map((each, index) => {
        const before = sampled?.books[index];
        return before === undefined
          ? each
          : { ...each, pageCount: before.pageCount, reading: before.reading };
      }),
    ),
  )(shelf, sixthVolume);
};

const FAVOURITES = new Set([1, 4]);
const SEINEN = new Set([4, 7]);
const SEA_STORIES = new Set([4, 6, 7]);

function moreCategories(): SampleContent {
  const hundred = hundredAndTwentyEight();
  return {
    ...hundred,
    categories: new Map([
      ...hundred.categories,
      ["favourites", FAVOURITES],
      ["seinen", SEINEN],
      ["sea-stories", SEA_STORIES],
    ]),
    libraryTabs: [
      { id: { kind: "all" }, isHidden: false },
      { id: { kind: "newChapters" }, isHidden: false },
    ],
  };
}

const editDetails = (people: readonly SampleCreator[]): SampleContent =>
  derived(
    rewriting(4, (one) => ({
      ...one,
      title: LONG_TITLE,
      summary: DESIGN_FILE_SUMMARY,
    })),
    {
      file: {
        ...SAMPLE_FILE_CONTENT,
        summary: DESIGN_FILE_SUMMARY,
        people,
        keepsSummary: true,
      },
    },
  );

/** The named variants of the designs content, each a small rewrite of the base for the screens whose designs contradict it. */
export const DESIGN_VARIANTS = {
  "designs-chapters": derived(rewriting(4, withChapters)),
  "designs-tabs": derived(seriesFourInTabs(filedVolumeThree)),
  "designs-all-read": derived(
    rewriting(4, (one) =>
      withBooks(
        one,
        one.books.map((each) => ({ ...each, reading: READ })),
      ),
    ),
  ),
  "designs-empty-series": derived(rewriting(4, (one) => withBooks(one, []))),
  "designs-right-to-left": derived(
    rewriting(4, (one) => ({ ...one, readingDirection: "rightToLeft" })),
  ),
  "designs-200-chapters": derived(
    rewriting(11, (one) => withBooks(one, twoHundredChapters())),
  ),
  "designs-long-title": derived(longTitle, {
    adultSeries: new Set([7]),
    adultTreatment: "hide",
  }),
  "designs-128-series": hundredAndTwentyEight(),
  "designs-webtoon": derived(webtoonLibrary),
  "designs-long-text": derived(
    (shelf) =>
      shelf.map((one) => {
        const title = LONG_NAMES.get(one.number);
        return title === undefined ? one : { ...one, title };
      }),
    { reportLog: longReport() },
  ),
  "designs-edit-details": editDetails(FILE_PEOPLE),
  "designs-long-title-library": derived(longTitleInLibrary, {
    adultSeries: new Set([7]),
    adultTreatment: "hide",
  }),
  "designs-not-connected": derived((shelf) => shelf, {
    missingFolderSeries: NOT_CONNECTED_SERIES,
  }),
  "designs-cover-near-white": derived(
    rewriting(SERIES_04, withArt(NEAR_WHITE_ART)),
  ),
  "designs-cover-near-black": derived(
    rewriting(SERIES_04, withArt(NEAR_BLACK_ART)),
  ),
  "designs-cover-red": derived(rewriting(SERIES_04, withArt(RED_ART))),
  "designs-one-category": derived((shelf) => shelf, {
    categories: onlyCategory("reading"),
  }),
  "designs-one-series": derived(
    (shelf) =>
      shelf
        .filter(({ number }) => number === SERIES_04)
        .map((one) => ({ ...one, related: [] })),
    { categories: onlyCategory("reading", new Set([SERIES_04])) },
  ),
  "designs-empty-category": derived((shelf) => shelf, {
    categories: new Map([
      ...DESIGN_CONTENT.categories,
      ["reading", new Set<number>()],
    ]),
  }),
  "designs-no-related": derived(
    rewriting(SERIES_04, (one) => ({
      ...one,
      related: [],
      tags: [UNSHARED_TAG],
      creators: [{ name: UNSHARED_WRITER, roles: ["writer", "penciller"] }],
    })),
  ),
  "designs-volume-gaps": derived(
    inOrder(
      seriesFourInTabs(readVolumeThree),
      rewriting(SERIES_04, (one) =>
        withBooks(
          one,
          one.books
            .filter(({ title }) => !MISSING_VOLUMES.has(title))
            .map((each) =>
              each.title === "Volume 11"
                ? { ...each, reading: NOT_STARTED }
                : each,
            ),
        ),
      ),
      rewriting(SERIES_04, inDesignTones),
    ),
  ),
  "designs-split-series": derived(
    inOrder(
      rewriting(SERIES_04, (one) =>
        withBooks(
          one,
          one.books.map((each, index) =>
            index === FIFTH_VOLUME
              ? { ...each, reading: NOT_STARTED }
              : index >= FIRST_AWAY_BOOK
                ? { ...each, inMissingFolder: true }
                : each,
          ),
        ),
      ),
      rewriting(SERIES_04, inDesignTones),
    ),
    { missingFolderSeries: new Set() },
  ),
  "designs-not-connected-search": derived(harbourShelf, {
    missingFolderSeries: SEARCHED_AND_AWAY,
    searchChapters: SEARCH_CHAPTERS,
  }),
  "designs-first-launch": derived((shelf) => shelf, {
    troubledFolders: {
      ...DESIGN_CONTENT.troubledFolders,
      counting: COUNTED_FOLDER,
    },
    linkedFolders: [
      COMICS_WITH_BOOKS,
      { ...MANGA_FOLDER, books: MANGA_BOOKS_IN_FIRST_LAUNCH },
    ],
  }),
  "designs-first-launch-unreadable": derived((shelf) => shelf, {
    linkedFolders: [
      {
        ...COMICS_WITH_BOOKS,
        series: new Set([...COMICS_WITH_BOOKS.series, ...MANGA_FOLDER.series]),
        seriesCount: SERIES_IN_THE_ONLY_FOLDER,
        books: BOOKS_IN_THE_COMICS_FOLDER,
      },
    ],
  }),
  "designs-settings-folders": derived((shelf) => shelf, {
    adultTreatment: "blur",
    linkedFolders: [
      { ...COMICS_WITH_BOOKS, books: BOOKS_IN_THE_COMICS_FOLDER },
      MANGA_FOLDER,
    ],
  }),
  "designs-no-downloads": derived((shelf) => shelf, {
    downloadedSeries: new Set(),
  }),
  "designs-reader-problems": derived(
    rewriting(SERIES_04, (one) =>
      withBooks(
        one,
        one.books.map((each, index) =>
          index === THIRD_VOLUME_OF_SERIES_04
            ? { ...each, reading: started(SAVED_PAGE_OF_A_FAILING_READ) }
            : each,
        ),
      ),
    ),
  ),
  "designs-strip": derived((shelf, sixthVolume) => {
    const strip = sampleLibrary(sixthVolume).find(
      ({ number }) => number === STRIP_SERIES_NUMBER,
    );
    return strip === undefined
      ? shelf
      : [
          ...shelf,
          withBooks(
            strip,
            stripChapters(CHAPTERS_OF_STRIP, LAST_CHAPTER_OF_STRIP),
          ),
        ];
  }),
  "designs-long-home-path": derived((shelf) => shelf, {
    homeLocations: { android: LONG_HOME_PATH },
  }),
  "designs-grouped-history": {
    ...DESIGN_CONTENT,
    history: (DESIGN_CONTENT.history ?? []).toSpliced(1, 0, ...EARLIER_TODAY),
  },
  "designs-long-title-history": derived(
    inOrder(longTitle, rewriting(LONG_TITLED_SERIES, shortBookNames)),
    {
      history: [
        longTitledReadLast,
        ...(DESIGN_CONTENT.history ?? []).filter(
          ({ series: number }) => number !== SERIES_04,
        ),
      ],
    },
  ),
  "designs-tabs-volume-10": derived(
    inOrder(
      seriesFourInTabs(readFiledVolumeThree),
      rewriting(SERIES_04, continuingOnVolumeTen),
    ),
  ),
  "designs-volume-5-started": derived(asSampledSeriesFour),
  "designs-harbour-search": derived(harbourShelf, {
    searchChapters: SEARCH_CHAPTERS,
  }),
  "designs-more-categories": moreCategories(),
  "designs-edit-details-two-people": editDetails(SAMPLE_FILE_CONTENT.people),
  "designs-chapter-not-connected": derived(
    inOrder(webtoonLibrary, rewriting(WEBTOON_SERIES, awayCurrentChapter)),
    { missingFolderSeries: new Set() },
  ),
  "designs-file-named": derived((shelf) => [fileNamedSeries(), ...shelf], {
    history: [fileNamedReadLast, ...(DESIGN_CONTENT.history ?? [])],
  }),
  "designs-backups": { ...hundredAndTwentyEight(), backups: BACKED_UP },
  "designs-backups-hidden": {
    ...hundredAndTwentyEight(),
    backups: BACKED_UP,
    adultTreatment: "hide",
  },
} as const satisfies Record<
  (typeof DESIGN_VARIANT_KINDS)[number],
  SampleContent
>;
