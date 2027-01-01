import {
  type AdultContent,
  type AppLock,
  type BookFileState,
  type ChapterVolume,
  type CreditRole,
  type DetailEdits,
  type DetailField,
  type FileOutcome,
  type FolderProblem,
  type HistoryOf,
  type Inclusion,
  type IpcErrorCode,
  type LabelTagSources,
  type LibraryFilter,
  type LibraryListing,
  type LibrarySortBy,
  type LibraryView,
  type PageDimensions,
  type PagePanelRect,
  type ReadingDirection,
  type Platform,
  type ReadMark,
  type ReadTo,
  type RemovalFailure,
  type SeriesBook,
  type SeriesConnection,
  type SeriesFormat,
  type SeriesMatch,
  type SignInOutcome,
  type SmartFilter,
  type SourcedLanguage,
  type StandInKind,
  type WindowBackdrop,
} from "#lib/ipc/bindings.ts";
import { assertNever } from "#lib/assert-never.ts";
import { CommandFailure, type FakeBackend } from "#lib/ipc/fake-backend.ts";
import { FakeBackupWork } from "#lib/ipc/fake-backup-work.ts";
import { FakeFolderScans } from "#lib/ipc/fake-folder-scans.ts";
import { FROM_ITS_LISTS } from "#lib/ipc/section-reads.ts";
import { NEW_APP_LOCK } from "#lib/app-lock/app-lock.ts";
import { NEW_ADULT_CONTENT } from "#lib/library/adult-content.ts";
import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";
import { defaultLibraryView } from "#lib/library/library-view.ts";
import { categoryNameProblem } from "#lib/library/category-name.ts";
import { labelKey } from "#lib/library/label-key.ts";
import { NEW_LIBRARY_TABS } from "#lib/library/library-tabs.ts";
import { displayModesFrom } from "#lib/page/display-modes.ts";
import { phrasesOf } from "./chapter-phrases.ts";
import { closestTitle, isTooShortToSuggest } from "./closest-words.ts";
import { matchedFields } from "./sample-search-match.ts";
import { isShownBy } from "#lib/series/books-shown.ts";
import { cleanDetailText } from "#lib/series/detail-text.ts";
import { bookWords } from "#lib/series-sections/book-number-words.ts";
import {
  bookNumberingOf,
  chapterCountOf,
  isFiledInVolume,
  isListedIn,
  lastVolume,
  missingVolumes,
  numberingSummary,
  ownTitleOf,
  sectionsOf,
  volumeCountOf,
  volumesReadOf,
} from "./sample-numbers.ts";

import {
  type SampleArt,
  type SampleBook,
  type SampleCreator,
  type SampleFile,
  type SampleReading,
  type SampleSeries,
  sampleBookId,
  sampleSeriesId,
} from "./sample-library.ts";
import {
  CONTENT_KINDS,
  type ContentKind,
  type HistoryPlace,
  type LinkedFolder,
  type SampleContent,
  contentFor,
} from "./sample-content.ts";
import { samplePanelPng } from "./sample-panel-export.ts";
import { HELD_PAGE_PREFIX, SAMPLE_PAGE_PANELS } from "./sample-art.ts";
import { SampleReadingProgress } from "./sample-reading.ts";
import {
  BACK_UP_NOW_OUTCOMES,
  BACKUP_STATES,
  type BackUpNowScenario,
  type BackupState,
  COPY_OUTCOMES,
  type CopyScenario,
  DEFAULT_AUTOMATIC_BACKUPS,
  FOLDER_PICKS,
  type FolderPick,
  RESTORE_OUTCOMES,
  type RestoreScenario,
  applyBackupSettings,
  sampleBackupCommands,
  UNDO_OUTCOMES,
  type UndoScenario,
} from "./sample-backups.ts";
import {
  BACKUP_WORK_STANDS,
  type BackupWorkStand,
  openOn,
  standing,
} from "./sample-backup-stands.ts";
import { SampleBookmarks, validateBookmarkPage } from "./sample-bookmarks.ts";
import { standInScreenshot } from "./sample-screenshot.ts";
import { placeParts, SampleStandIns } from "./sample-stand-ins.ts";
import {
  type UpdateKind,
  UPDATE_KINDS,
  sampleUpdates,
} from "./sample-updates.ts";
import {
  BUILD_KINDS,
  type BuildKind,
  CAPTURE_KINDS,
  type CaptureKind,
  CLOCK_KINDS,
  type ClockKind,
  DETAIL_KINDS,
  type DetailKind,
  FAILING_PAGE_PREFIX,
  FOLDER_KINDS,
  type FolderKind,
  READER_KINDS,
  type ReaderKind,
  fileDetailsFor,
  SAMPLE_WALLPAPER,
  SEARCH_KINDS,
  type SearchKind,
  SYSTEM_CLOCKS,
  SYSTEM_CONTRAST_KINDS,
  SYSTEM_CONTRASTS,
  type SystemContrastKind,
  EMPTIED_FOLDER_SERIES,
  WALLPAPER_KINDS,
  type WallpaperKind,
  FILE_SERIES_NUMBER,
  withFileDetails,
  withHarbourSearch,
} from "./sample-states.ts";

type LibraryState = (typeof LIBRARY_STATES)[number];
type SeriesState = "ready" | "loading" | "failed" | "empty";
type SkippedKind = (typeof SKIPPED_KINDS)[number];
type RescanKind = (typeof RESCAN_KINDS)[number];
type HiddenKind = (typeof HIDDEN_KINDS)[number];
type RemovalKind = (typeof REMOVAL_KINDS)[number];

export interface SampleScenario {
  readonly platform: Platform;
  readonly library: LibraryState;
  readonly series: SeriesState;
  readonly sixthVolume: SampleFile;
  readonly missing: MissingKind;
  readonly signIn: SignInOutcome;
  readonly launch: LaunchKind;
  readonly home: HomeKind;
  readonly homePick: HomePick;
  readonly homeRead: HomeRead;
  readonly space: SpaceKind;
  readonly skipped: SkippedKind;
  readonly rescan: RescanKind;
  readonly hidden: HiddenKind;
  readonly removal: RemovalKind;
  readonly backdrop: WindowBackdrop;
  readonly wallpaper: WallpaperKind;
  readonly clock: ClockKind;
  readonly folders: FolderKind;
  readonly search: SearchKind;
  readonly details: DetailKind;
  readonly content: ContentKind;
  readonly updates: UpdateKind;
  readonly shownMissing: ShownMissingKind;
  readonly reader: ReaderKind;
  readonly build: BuildKind;
  readonly capture: CaptureKind;
  readonly systemContrast: SystemContrastKind;
  readonly reducesTransparency: boolean;
  readonly backups: BackupState;
  readonly restore: RestoreScenario;
  readonly undo: UndoScenario;
  readonly backUpNow: BackUpNowScenario;
  readonly backupsFolder: FolderPick;
  readonly backupWork: BackupWorkStand;
  readonly copy: CopyScenario;
}

export interface SampleEvents {
  emit(event: string, payload: unknown): void;
}

interface BookLocation {
  readonly series: SampleSeries;
  readonly index: number;
}

interface BookOfSeries extends BookLocation {
  readonly id: string;
}

interface RemovedBook {
  readonly series: SampleSeries;
  readonly book: SampleBook;
  readonly slot: number;
}

type RemovalTarget = Parameters<FakeBackend["removeFromLibrary"]>[0][number];

const RECENT_UNDO_LIMIT = 32;

const PLATFORMS = ["android", "ios", "macos", "windows", "linux"] as const;
const LIBRARY_STATES = [
  "ready",
  "empty",
  "loading",
  "failed",
  "thousands",
] as const;
const THOUSANDS_OF_SERIES = 12_480;
const SAMPLE_FIRST_YEAR = 2004;
const SERIES_STATES = ["ready", "loading", "failed", "empty"] as const;
const SIXTH_VOLUME_FILES = [
  "present",
  "missing",
  "damaged",
  "unsupported",
] as const;
const READ_FILE_TYPE = "cbz";
const UNSUPPORTED_FILE_TYPE = "cbr";
const FILE_TYPES_NOT_READ_YET: readonly string[] = ["cbr", "rar"];
const REMOVAL_KINDS = ["clean", "mixed", "failed"] as const;
const WINDOW_BACKDROPS = [
  "mica",
  "none",
] as const satisfies readonly WindowBackdrop[];
const PLATFORMS_WITHOUT_TRASH: readonly Platform[] = ["ios", "android"];
const MIXED_FILE_OUTCOMES = [
  { kind: "trashed" },
  { kind: "deleted" },
  { kind: "missing" },
  { kind: "failed", reason: "permissionDenied" },
] as const satisfies readonly FileOutcome[];
const FILE_FAILURES = [
  "permissionDenied",
  "locked",
  "unsupportedLocation",
  "other",
] as const satisfies readonly RemovalFailure[];
const SKIPPED_KINDS = ["none", "types"] as const;
const RESCAN_KINDS = ["unchanged", "changes"] as const;
const RESCAN_CHANGES = { added: 2, updated: 1, moved: 0, removed: 1 } as const;
const HIDDEN_KINDS = ["none", "types"] as const;
const SKIPPED_TYPES = [
  {
    fileType: "cbr",
    files: 3,
    firstLocations: [
      "Sample Series 04/Extras.cbr",
      "Sample Series 04/Volume 7.cbr",
      "Sample Series 07/Volume 1.cbr",
    ],
  },
  { fileType: "rar", files: 1, firstLocations: ["Sample Series 09/Art.rar"] },
] as const;
const SKIPPED_FILES = SKIPPED_TYPES.reduce(
  (files, skipped) => files + skipped.files,
  0,
);
const MISSING_KINDS = [
  "none",
  "folder",
  "drive",
  "access",
  "sign-in",
  "mount",
  "share",
] as const;

type MissingKind = (typeof MISSING_KINDS)[number];

const COUNTING_FOLDERS: ReadonlySet<FolderKind> = new Set([
  "counting",
  "counting-further",
  "importing",
  "importing-one",
  "importing-further",
  "importing-beside-empty",
]);
const FOLDERS_FOUND_EMPTY: ReadonlySet<FolderKind> = new Set([
  "trouble",
  "importing-beside-empty",
]);
const LISTS_THE_EMPTY_FOLDER: ReadonlySet<FolderKind> = new Set([
  ...FOLDERS_FOUND_EMPTY,
  "unreadable",
]);
const FURTHER_COUNT = 120;
const SHOWN_MISSING_KINDS = ["hidden", "anyway"] as const;

type ShownMissingKind = (typeof SHOWN_MISSING_KINDS)[number];

const SIGN_IN_OUTCOMES = [
  "signedIn",
  "cancelled",
  "failed",
] as const satisfies readonly SignInOutcome[];
const SAMPLE_SYSTEMS = {
  android: "Android 16",
  ios: "iOS 26",
  macos: "macOS 26",
  windows: "Windows 11",
  linux: "Fedora 43",
} as const satisfies Record<Platform, string>;
const SAMPLE_PHONE = "Pixel 8";
const LOGGED_SERIES = 4;

function numberedWord(word: string, number: number | undefined): string {
  return number === undefined
    ? word
    : `${word} ${String(number).padStart(2, "0")}`;
}

/** The log lines a report carries, naming the folder and the series by the stand-ins the screens show, as the engine's do. */
function sampleLog(
  folderNumber: number | undefined,
  seriesNumber: number | undefined,
): string[] {
  const folder = numberedWord("Folder", folderNumber);
  const series = numberedWord("Series", seriesNumber);
  return [
    "INFO omnileaf_app: open the library",
    `INFO omnileaf_engine::scan: found 24 books in ${folder}`,
    "WARN omnileaf_engine::scan: skip a book it couldn't read path=<path>",
    "WARN omnileaf_engine::pages: keep a transcoded page for next time error=disk full",
    `INFO omnileaf_engine::rescan: ${series} gained a book`,
  ];
}

const SAMPLE_REPORT_CODE = "R-8M4T";
const SAVED_REPORT = "omnileaf-report-2026-10-16-142507";
const REPORT_FRAME_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** Android keeps the picture in use and the one being checked, and forgets older ones. */
const KEPT_SCREENSHOTS = 2;
const SAMPLE_STATUS_KEY = "c2FtcGxlLWtleQ";
const SAMPLE_DOWNLOADS = {
  android: "Downloads",
  ios: "Downloads",
  macos: "Downloads",
  windows: "Downloads",
  linux: "~/Downloads",
} as const satisfies Record<Platform, string>;
const LAUNCH_KINDS = ["returning", "first"] as const;

type LaunchKind = (typeof LAUNCH_KINDS)[number];
const HOME_KINDS = ["empty", "library", "backups"] as const;

type HomeKind = (typeof HOME_KINDS)[number];
const HOME_READS = ["done", "counting"] as const;

type HomeRead = (typeof HOME_READS)[number];
const HOME_PICKS = ["cancel", "empty", "current", "unreadable"] as const;

type HomePick = (typeof HOME_PICKS)[number];
const LAST_BACKUP_MS = Date.UTC(2026, 9, 12, 9);
const SPACE_KINDS = ["plenty", "low"] as const;

type SpaceKind = (typeof SPACE_KINDS)[number];

const GIGABYTE = 1_000_000_000;
const MEGABYTE = 1_000_000;
const LOW_SPACE_BYTES = 2 * GIGABYTE;
const SAMPLE_STORAGE = {
  cachedPagesBytes: 1.2 * GIGABYTE,
  coversBytes: 210 * MEGABYTE,
  databaseBytes: 30 * MEGABYTE,
  totalBytes: 128 * GIGABYTE,
  freeBytes: { plenty: 41 * GIGABYTE, low: 1.1 * GIGABYTE },
} as const satisfies { freeBytes: Record<SpaceKind, number> } & Record<
  string,
  unknown
>;

const MISSING_FOLDER_ID = "5a4d1e00-0000-4000-8002-000000000002";
const MISSING_FOLDER_SERIES = new Set([3, 6, 9, 12, 15, 18]);
const NAS_MANGA = { server: "nas", name: "nas/manga" };
const MISSING_FOLDERS = {
  folder: {
    name: "Comics",
    location: "/media/Comics",
    problem: { kind: "missing" },
  },
  drive: {
    name: "Comics",
    location: "/Volumes/Archive/Comics",
    problem: { kind: "driveDisconnected" },
  },
  access: {
    name: "Manga",
    location: "Internal storage › Manga",
    problem: { kind: "lostAccess" },
  },
  "sign-in": {
    name: "Manga",
    location: "/run/user/1000/gvfs/smb-share:server=nas,share=manga",
    problem: { kind: "needsSignIn", share: NAS_MANGA },
  },
  mount: {
    name: "Manga",
    location: "/mnt/manga",
    problem: { kind: "needsMounting", share: NAS_MANGA },
  },
  share: {
    name: "Manga",
    location: "nas › Manga",
    problem: { kind: "shareUnreachable", share: NAS_MANGA },
  },
} as const satisfies Record<
  Exclude<MissingKind, "none">,
  { name: string; location: string; problem: FolderProblem }
>;
const DAMAGED_PAGES_LOST = 6;

function oneOf<Choice extends string>(
  choices: readonly Choice[],
  asked: string | null,
  fallback: Choice,
): Choice {
  return choices.find((choice) => choice === asked) ?? fallback;
}

export function scenarioFrom(search: URLSearchParams): SampleScenario {
  const platform = oneOf(PLATFORMS, search.get("platform"), "linux");
  return {
    platform,
    library: oneOf(LIBRARY_STATES, search.get("library"), "ready"),
    series: oneOf(SERIES_STATES, search.get("series"), "ready"),
    sixthVolume: oneOf(SIXTH_VOLUME_FILES, search.get("volume6"), "missing"),
    missing: oneOf(MISSING_KINDS, search.get("missing"), "none"),
    signIn: oneOf(SIGN_IN_OUTCOMES, search.get("signin"), "signedIn"),
    launch: oneOf(LAUNCH_KINDS, search.get("launch"), "returning"),
    home: oneOf(HOME_KINDS, search.get("home"), "empty"),
    homePick: oneOf(HOME_PICKS, search.get("homepick"), "cancel"),
    homeRead: oneOf(HOME_READS, search.get("homeread"), "done"),
    space: oneOf(SPACE_KINDS, search.get("space"), "plenty"),
    skipped: oneOf(SKIPPED_KINDS, search.get("skipped"), "none"),
    rescan: oneOf(RESCAN_KINDS, search.get("rescan"), "unchanged"),
    hidden: oneOf(HIDDEN_KINDS, search.get("hidden"), "none"),
    removal: oneOf(REMOVAL_KINDS, search.get("removal"), "clean"),
    backdrop: oneOf(WINDOW_BACKDROPS, search.get("backdrop"), "none"),
    wallpaper: oneOf(WALLPAPER_KINDS, search.get("wallpaper"), "none"),
    clock: oneOf(CLOCK_KINDS, search.get("clock"), "language"),
    folders: oneOf(FOLDER_KINDS, search.get("folders"), "healthy"),
    search: oneOf(SEARCH_KINDS, search.get("search"), "none"),
    details: oneOf(DETAIL_KINDS, search.get("details"), "folder"),
    content: oneOf(CONTENT_KINDS, search.get("content"), "sample"),
    updates: oneOf(UPDATE_KINDS, search.get("updates"), "none"),
    reader: oneOf(READER_KINDS, search.get("reader"), "fine"),
    build: oneOf(BUILD_KINDS, search.get("build"), "development"),
    capture: oneOf(CAPTURE_KINDS, search.get("capture"), "unavailable"),
    reducesTransparency: displayModesFrom(search).transparency === "reduced",
    systemContrast: oneOf(
      SYSTEM_CONTRAST_KINDS,
      search.get("systemcontrast"),
      "unreported",
    ),
    shownMissing: oneOf(
      SHOWN_MISSING_KINDS,
      search.get("shownmissing"),
      "hidden",
    ),
    backups: oneOf(BACKUP_STATES, search.get("backups"), "none"),
    restore: oneOf(RESTORE_OUTCOMES, search.get("restore"), "succeeds"),
    undo: oneOf(UNDO_OUTCOMES, search.get("undo"), "succeeds"),
    backUpNow: oneOf(BACK_UP_NOW_OUTCOMES, search.get("backupnow"), "written"),
    backupsFolder: oneOf(FOLDER_PICKS, search.get("backupsfolder"), "chosen"),
    backupWork: oneOf(BACKUP_WORK_STANDS, search.get("backupwork"), "moving"),
    copy: oneOf(COPY_OUTCOMES, search.get("copy"), "saved"),
  };
}

const PAGE_SIZE = 50;
const CHAPTERS_PER_PAGE = 20;
const SAMPLE_SECONDS_PER_PAGE = 8.5;
const SAMPLE_LEARNED_SECONDS_PER_PAGE = Math.round(SAMPLE_SECONDS_PER_PAGE);
const QUICK_READ_SECONDS = 30 * 60;
const SAMPLE_BOOK_KILOBYTES = 24_000;
const SAMPLE_SUMMARY_SECONDS_PER_PAGE = 22.5;
/** The panels of a drawn page as a reader takes them, each row from the side the book is read from. */
function panelsRead(direction: ReadingDirection): PagePanelRect[] {
  const side = direction === "rightToLeft" ? -1 : 1;
  return SAMPLE_PAGE_PANELS.toSorted(
    (one, other) => one.y - other.y || side * (one.x - other.x),
  );
}

const PAGE_WIDTH = 1000;
const PAGE_HEIGHT = 1500;
const STRIP_WIDTH = 800;
const STRIP_HEIGHT = 2400;
const LIBRARY_FOLDER_ID = "5a4d1e00-0000-4000-8002-000000000001";
const HOME_FOLDER_ID = "5a4d1e00-0000-4000-8002-000000000000";
const HOME_FOLDER_LOCATIONS = {
  android: "/data/user/0/app.omnileaf",
  ios: "/var/mobile/Containers/Data/Application/Omnileaf/Documents",
  macos: "~/Library/Application Support/app.omnileaf",
  windows: "C:\\Users\\Reader\\AppData\\Roaming\\app.omnileaf",
  linux: "~/.local/share/app.omnileaf",
} as const satisfies Record<Platform, string>;
const ANDROID_PICKED_HOME = "Internal storage › Folder";
const SAMPLE_FOLDERS_HOLDING_BOOKS = 1;
const LIBRARY_GROUP_ID = "5a4d1e00-0000-4000-8003-000000000000";
const WRITER_GROUP_ID = "5a4d1e00-0000-4000-8003-000000000001";
const WRITER_GROUP_FOLDER = "Author A";
const WRITER_GROUP_SERIES = new Set([1, 4]);
const FOLDER_GROUPS = [
  { id: LIBRARY_GROUP_ID, path: [] },
  { id: WRITER_GROUP_ID, path: [WRITER_GROUP_FOLDER] },
] as const;
const NEWEST_ADDED_MS = Date.UTC(2026, 9, 14, 9);
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const PANEL_PREVIEW_LIFETIME_MS = 300_000;
const MINUTE_MS = 60_000;
const HOURS_AGO_READ = [2, 27, 28, 31, 75, 99];

/** The moment a designed History entry names: that clock time, that many days before the day of `now`. */
function placedAt(
  now: number,
  { daysAgo, hour, minute }: NonNullable<HistoryPlace["at"]>,
): number {
  const day = new Date(now);
  day.setDate(day.getDate() - daysAgo);
  day.setHours(hour, minute, 0, 0);
  return day.getTime();
}
const MINUTE = 60;
const SESSION_SECONDS = 25 * MINUTE;
const NEVER = new Promise<never>(() => undefined);

function holdsPhrases(title: string, phrases: readonly string[]): boolean {
  const folded = title.toLocaleLowerCase();
  return (
    phrases.length > 0 && phrases.every((phrase) => folded.includes(phrase))
  );
}

function titlesOf(book: SampleBook): string[] {
  return book.ownTitle === undefined
    ? [book.title]
    : [book.title, book.ownTitle];
}

/** The title a search finds a book by, its own before its file's name, as the engine lists a book both titles match once. */
function titleHolding(
  book: SampleBook,
  phrases: readonly string[],
): string | undefined {
  return titlesOf(book).findLast((title) => holdsPhrases(title, phrases));
}

function shelfFor(
  scenario: SampleScenario,
  content: SampleContent,
): SampleSeries[] {
  const shelf = content.shelf(scenario.sixthVolume);
  const found =
    scenario.search === "harbour"
      ? withHarbourSearch(shelf, content.searchChapters ?? undefined)
      : shelf;
  return scenario.details === "file"
    ? withFileDetails(found, content.file)
    : found;
}

function libraryFor(
  scenario: SampleScenario,
  content: SampleContent,
): SampleSeries[] {
  if (scenario.library === "empty") {
    return [];
  }
  const shelf = shelfFor(scenario, content);
  if (scenario.library !== "thousands") {
    return shelf;
  }
  const more = Array.from(
    { length: THOUSANDS_OF_SERIES - shelf.length },
    (_, index) => shelf.length + index + 1,
  );
  return [
    ...shelf,
    ...more.flatMap((number) => {
      const base = shelf[(number - 1) % shelf.length];
      return base === undefined
        ? []
        : [
            {
              ...base,
              number,
              title: `Sample Series ${String(number).padStart(5, "0")}`,
            },
          ];
    }),
  ];
}

function failure(code: IpcErrorCode, message: string): CommandFailure {
  return new CommandFailure({ code, message });
}

function refuseUpdateCheck(): never {
  throw failure(
    "updateCheckUnavailable",
    "this build doesn't check for updates",
  );
}

function offsetFrom(cursor: string | null): number {
  return cursor === null ? 0 : Number(cursor);
}

function pageOf<Item>(
  items: readonly Item[],
  cursor: string | null,
  size = PAGE_SIZE,
): { readonly items: Item[]; readonly next: string | null } {
  const start = offsetFrom(cursor);
  const end = start + size;
  return {
    items: items.slice(start, end),
    next: end < items.length ? String(end) : null,
  };
}

function writes({ roles }: SampleCreator): boolean {
  return roles.includes("writer");
}

function isRead(book: SampleBook): boolean {
  return book.reading.state === "read";
}

function isStarted(book: SampleBook): boolean {
  return book.reading.state !== "notStarted";
}

function admits(inclusion: Inclusion, holds: boolean): boolean {
  return inclusion === "any" || (inclusion === "only") === holds;
}

function isOneOf<T>(chosen: readonly T[], value: T | null): boolean {
  return chosen.length === 0 || (value !== null && chosen.includes(value));
}

function formatOf(series: SampleSeries): SeriesFormat {
  if (series.number % COMICS_EVERY === 0) {
    return "comic";
  }
  return MANGA_FORMATS.has(series.format) ? "manga" : "book";
}

function holdsFormats(
  chosen: readonly SeriesFormat[],
  series: SampleSeries,
): boolean {
  if (chosen.length === 0) {
    return true;
  }
  const holdsManga = formatOf(series) === "manga";
  const wantsComic = chosen.includes("comic");
  const wantsManga = chosen.includes("manga");
  if (wantsComic && wantsManga) {
    return true;
  }
  return wantsComic ? !holdsManga : wantsManga && holdsManga;
}

function languageOf(series: SampleSeries): string | null {
  return series.language !== undefined
    ? series.language
    : (SAMPLE_LANGUAGES[series.number % SAMPLE_LANGUAGES.length] ?? null);
}

function languageNamed(series: SampleSeries): SourcedLanguage | null {
  const language = languageOf(series);
  return language === null ? null : { fromFile: language, source: "fileName" };
}

function yearOf(series: SampleSeries): number {
  return series.year ?? SAMPLE_FIRST_YEAR + series.number;
}

interface SeriesFacts {
  readonly isBookmarked: (series: SampleSeries) => boolean;
  readonly tagsOf: (series: SampleSeries) => readonly string[];
  readonly isAdult: (series: SampleSeries) => boolean;
  readonly hidesAdult: () => boolean;
  readonly isOutOfReach: (series: SampleSeries) => boolean;
  readonly hasDownloads: (series: SampleSeries) => boolean;
}

function passes(
  series: SampleSeries,
  filter: LibraryFilter,
  facts: SeriesFacts,
): boolean {
  const { isBookmarked, tagsOf, isAdult, hidesAdult, isOutOfReach } = facts;
  return (
    !isOutOfReach(series) &&
    !(hidesAdult() && isAdult(series)) &&
    admits(
      filter.unread,
      series.books.some((book) => !isRead(book)),
    ) &&
    admits(filter.started, series.books.some(isStarted)) &&
    admits(filter.finished, series.books.every(isRead)) &&
    isOneOf(filter.formats, formatOf(series)) &&
    isOneOf(filter.languages, languageOf(series)) &&
    (filter.tags.length === 0 ||
      tagsOf(series).some((tag) =>
        filter.tags.some((chosen) => labelKey(chosen) === labelKey(tag)),
      )) &&
    (hidesAdult() || admits(filter.adult, isAdult(series))) &&
    admits(filter.bookmarked, isBookmarked(series)) &&
    filter.smart.every((smart) => SMART_FILTERS[smart](series, facts))
  );
}

interface SampleCategory {
  readonly id: string;
  readonly name: string;
  readonly holds: (series: SampleSeries) => boolean;
}

const SAMPLE_LANGUAGES = ["ja", "ja", "en", "fr", "ja", "en", "de"] as const;
const SERIES_WITH_DOWNLOADS = new Set([1, 4, 6, 15]);

function pagesLeftIn(series: SampleSeries): number {
  return series.books.reduce((pages, book) => {
    if (isRead(book)) {
      return pages;
    }
    const readUpTo = book.reading.state === "started" ? book.reading.page : 0;
    return pages + book.pageCount - readUpTo;
  }, 0);
}

function isQuickRead(series: SampleSeries): boolean {
  const pagesLeft = pagesLeftIn(series);
  return (
    pagesLeft > 0 &&
    pagesLeft * SAMPLE_LEARNED_SECONDS_PER_PAGE < QUICK_READ_SECONDS
  );
}

const SMART_FILTERS: Record<
  SmartFilter,
  (series: SampleSeries, facts: SeriesFacts) => boolean
> = {
  quickReads: isQuickRead,
  forgotten: (series) => [9, 12, 17].includes(series.number),
  duplicates: (series) => [5, 14].includes(series.number),
  readyToCleanUp: (series, { hasDownloads }) =>
    hasDownloads(series) && series.books.every(isRead),
};
const FORMATS: readonly SeriesFormat[] = ["comic", "manga", "book"];
const COMICS_EVERY = 3;
const MANGA_FORMATS: ReadonlySet<string> = new Set(["Manga", "Webtoon"]);
const SUGGESTED_TAGS = 3;
const FAVOURITES_EVERY = 5;
const FAVOURITE_REMAINDER = 4;

const SAMPLE_CATEGORIES: readonly SampleCategory[] = [
  {
    id: "reading",
    name: "Reading",
    holds: (series) =>
      series.books.some(isStarted) && !series.books.every(isRead),
  },
  {
    id: "manga",
    name: "Manga",
    holds: (series) => series.format === "Manga",
  },
  {
    id: "comics",
    name: "Comics",
    holds: (series) => series.number % COMICS_EVERY === 0,
  },
  {
    id: "plan-to-read",
    name: "Plan to read",
    holds: (series) => !series.books.some(isStarted),
  },
  {
    id: "favourites",
    name: "Favourites",
    holds: (series) => series.number % FAVOURITES_EVERY === FAVOURITE_REMAINDER,
  },
  {
    id: "seinen",
    name: "Seinen",
    holds: (series) => series.tags.includes("Seinen"),
  },
  {
    id: "sea-stories",
    name: "Sea stories",
    holds: (series) => series.tags.includes("Sea"),
  },
];

function chapterVolumesOf(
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

function pageCountOf(
  books: readonly Pick<SeriesBook, "pageCount">[],
): number | null {
  let pages = 0;
  for (const { pageCount } of books) {
    if (pageCount === null) {
      return null;
    }
    pages += pageCount;
  }
  return pages;
}

const MARKED = {
  read: { state: "read" },
  unread: { state: "notStarted" },
} as const satisfies Record<ReadMark, SampleReading>;

function wireReading(reading: SampleReading) {
  return reading.state === "started"
    ? { state: "started" as const, page: reading.page }
    : reading;
}

function slotOf(series: SampleSeries, index: number): number {
  return series.books[index]?.slot ?? index + 1;
}

function bookIdIn(series: SampleSeries, index: number): string {
  return sampleBookId(series.number, slotOf(series, index));
}

function fileTypeOfBook(book: SampleBook): string {
  return book.file === "unsupported" ? UNSUPPORTED_FILE_TYPE : READ_FILE_TYPE;
}

function cycled<Choice>(choices: readonly Choice[], position: number): Choice {
  const choice = choices[position % choices.length];
  if (choice === undefined) {
    throw new Error("the sample has nothing to choose from");
  }
  return choice;
}

function cleanOutcomeOf(platform: Platform, book: SampleBook): FileOutcome {
  if (book.file === "missing") {
    return { kind: "missing" };
  }
  return PLATFORMS_WITHOUT_TRASH.includes(platform)
    ? { kind: "deleted" }
    : { kind: "trashed" };
}

function outcomeOfFile(
  scenario: SampleScenario,
  book: SampleBook,
  position: number,
): FileOutcome {
  switch (scenario.removal) {
    case "clean":
      return cleanOutcomeOf(scenario.platform, book);
    case "mixed":
      return cycled(MIXED_FILE_OUTCOMES, position);
    case "failed":
      return { kind: "failed", reason: cycled(FILE_FAILURES, position) };
    default:
      return assertNever(scenario.removal);
  }
}

function bookCount(library: readonly SampleSeries[]): number {
  return library.reduce((count, series) => count + series.books.length, 0);
}

function coverOf(series: SampleSeries): string {
  return `covers/${String(series.number)}-${String(series.art)}`;
}

function seriesCoverOf(series: SampleSeries): string | null {
  return series.books.length === 0 ? null : coverOf(series);
}

function bookCoverOf(
  series: SampleSeries,
  number: number,
  art: SampleArt = series.art,
): string {
  return `covers/${String(series.number)}-${String(art)}-${String(number)}`;
}

function foundCoverOf(
  series: SampleSeries,
  book: SampleBook,
  index: number,
): string | null {
  return book.file === "missing"
    ? null
    : bookCoverOf(series, slotOf(series, index), book.art);
}

const NO_DETAIL_EDITS: DetailEdits = {
  title: null,
  people: null,
  tags: null,
  summary: null,
  isMarkedAdult: false,
};

const DETAIL_KEYS = {
  title: "title",
  people: "people",
  tags: "tags",
  summary: "summary",
  adultMark: "isMarkedAdult",
} as const satisfies Record<DetailField, keyof DetailEdits>;

function cleanDetailTags(tags: readonly string[]): string[] {
  return [...new Set(tags.map(cleanDetailText).filter(Boolean))];
}

function cleanDetailPeople(people: NonNullable<DetailEdits["people"]>) {
  const cleaned = new Map<string, Set<CreditRole>>();
  for (const person of people) {
    const name = cleanDetailText(person.name);
    if (name === "") {
      continue;
    }
    const roles = cleaned.get(name) ?? new Set();
    for (const role of person.roles) {
      roles.add(role);
    }
    cleaned.set(name, roles);
  }
  return Array.from(cleaned, ([name, roles]) => ({ name, roles: [...roles] }));
}

function compareTagSpellings(left: string, right: string): number {
  const asciiLower = (tag: string) =>
    tag.replace(/[A-Z]/gu, (letter) => letter.toLowerCase());
  const one = asciiLower(left);
  const other = asciiLower(right);
  if (one !== other) {
    return one < other ? -1 : 1;
  }
  return left < right ? -1 : Number(left !== right);
}

type DetailSubmission = Parameters<FakeBackend["editSeriesDetailsUndoable"]>[1];
type CoverChoice = Parameters<FakeBackend["changeSeriesCover"]>[1];

interface DetailEditor {
  readonly series: string;
  latest?: {
    readonly revision: number;
    readonly contents: string;
    readonly receipt: number | null;
  };
}

const SAMPLE_ARTS = 9;
const SAMPLE_PICTURE_SIZE = { width: 1600, height: 2400 } as const;
const DETAIL_EDITOR_LIMIT = 32;
const MAX_DETAIL_EDIT_NUMBER = 2 ** 32 - 1;

function detailSubmissionContents({
  edits,
  fields,
  cover,
}: DetailSubmission): string {
  return JSON.stringify([
    fields,
    edits.title,
    edits.people?.map(({ name, roles }) => [name, roles]) ?? null,
    edits.tags,
    edits.summary,
    edits.isMarkedAdult,
    cover ?? null,
  ]);
}

export function sampleBackend(
  scenario: SampleScenario,
  events: SampleEvents,
): FakeBackend {
  const content = contentFor(scenario.content);
  const library: SampleSeries[] = libraryFor(scenario, content);
  const missingSeries = content.missingFolderSeries ?? MISSING_FOLDER_SERIES;
  const linkedFolders: readonly LinkedFolder[] =
    content.linkedFolders.length > 0
      ? content.linkedFolders
      : [
          {
            id: LIBRARY_FOLDER_ID,
            name: content.libraryFolder.name,
            location: content.libraryFolder.location,
            series: new Set(),
          },
        ];
  const updates = sampleUpdates(
    scenario.platform === "android" ? scenario.updates : "none",
  );
  const sharesPanels =
    scenario.platform === "android" || scenario.platform === "ios";
  const hasOwnFolders = content.linkedFolders.length > 0;
  const folderOf = (series: SampleSeries): LinkedFolder | undefined =>
    hasOwnFolders
      ? linkedFolders.find((folder) => folder.series.has(series.number))
      : undefined;
  let openPanelBook: string | undefined;
  let openingGeneration = 0;
  let openPageSizes = new Map<string, PageDimensions>();
  let listing: LibraryListing = {
    ...NEW_LIBRARY_LISTING,
    sort: { by: "dateAdded", direction: "descending" },
  };
  let view: LibraryView = defaultLibraryView(scenario.platform);
  let isFullScreen = false;
  let hasFinishedFirstLaunch = scenario.launch === "returning";
  const pickedHome = content.pickedHome ?? ANDROID_PICKED_HOME;
  let homeLocation: string =
    content.homeLocations[scenario.platform] ??
    HOME_FOLDER_LOCATIONS[scenario.platform];
  const bookmarks = new SampleBookmarks();
  for (const series of library) {
    for (const [index, book] of series.books.entries()) {
      if (book.isBookmarked) {
        bookmarks.setPages(bookIdIn(series, index), [0], true);
      }
    }
  }
  const progress = new SampleReadingProgress();
  const markVersions = new Map<string, number>();
  type UndoOutcome = Awaited<ReturnType<FakeBackend["undoLibraryChange"]>>;
  type RestoreAddition = NonNullable<
    ReturnType<SampleBookmarks["add"]>["restore"]
  >;
  type UndoEntry =
    | { kind: "change"; restore: () => UndoOutcome }
    | { kind: "bookmarkAddition"; restore: RestoreAddition };
  const undo = new Map<number, UndoEntry>();
  let undoId = 0;

  function keepReceipt(entry: UndoEntry): number {
    if (undo.size >= RECENT_UNDO_LIMIT) {
      const oldest = undo.keys().next().value;
      if (oldest !== undefined) {
        undo.delete(oldest);
      }
    }
    undoId += 1;
    undo.set(undoId, entry);
    return undoId;
  }
  function keepUndo(restore: () => UndoOutcome): number {
    return keepReceipt({ kind: "change", restore });
  }
  function undoAddition(restore: RestoreAddition) {
    const removed = restore();
    if (removed.length > 0) {
      events.emit("library-changed", null);
    }
    return removed;
  }
  function keepBookmarkUndo(
    restore: (() => UndoOutcome) | null,
  ): number | null {
    if (restore === null) {
      return null;
    }
    events.emit("library-changed", null);
    return keepUndo(() => {
      const result = restore();
      if (result === "restored") {
        events.emit("library-changed", null);
      }
      return result;
    });
  }
  const hiddenTypes = new Set<string>(
    scenario.hidden === "types" ? FILE_TYPES_NOT_READ_YET : [],
  );
  const scans = new FakeFolderScans((state) => {
    events.emit("folder-scan-changed", state);
  });
  const removedBooks = new Map<string, RemovedBook>();

  function troubledFolder() {
    const { id, name, location } = content.troubledFolders.empty;
    return { id, kind: "linked" as const, name, location, isAvailable: false };
  }

  const isCountingFolder = (location: string): boolean =>
    COUNTING_FOLDERS.has(scenario.folders) &&
    location === content.troubledFolders.counting.location;

  function countingScan(found: number): Promise<void> {
    const { counting } = content.troubledFolders;
    return new Promise<void>((counted) => {
      void scans.add("untilForgotten", async (report) => {
        await report({
          stage: "adding",
          name: counting.name,
          location: counting.location,
        });
        await report({ stage: "finding", found });
        counted();
        return NEVER;
      });
    });
  }

  /** Android imports every folder it is given, one at a time, so a folder being counted is an import rather than a desktop's add. */
  function importing(found: number): Promise<number> {
    return scans.startImport(content.troubledFolders.counting, {
      kind: "running",
      count: { stage: "finding", found },
    });
  }

  function foundEmpty(): ReturnType<FakeFolderScans["rescan"]> {
    const { empty } = content.troubledFolders;
    return scans.rescan(empty.id, "untilForgotten", () =>
      Promise.resolve({
        id: empty.id,
        name: empty.name,
        outcome: { kind: "foundEmpty" },
      }),
    );
  }

  const troubledScans = (() => {
    if (library.length === 0 && scenario.folders !== "importing-one") {
      return undefined;
    }
    const { counting } = content.troubledFolders;
    switch (scenario.folders) {
      case "healthy":
      case "unreadable":
        return undefined;
      case "counting":
        return countingScan(counting.found);
      case "counting-further":
        return countingScan(FURTHER_COUNT);
      case "importing":
        return importing(counting.found).then(() =>
          scans.startImport(content.troubledFolders.waiting, {
            kind: "queued",
          }),
        );
      case "importing-one":
        return importing(counting.found);
      case "importing-further":
        return importing(FURTHER_COUNT);
      case "trouble":
        return foundEmpty().then(() => countingScan(counting.found));
      case "importing-beside-empty":
        return foundEmpty().then(() => importing(counting.found));
    }
  })();

  const categoriesCreated: { readonly id: string; readonly name: string }[] =
    [];
  const categoriesRenamed = new Map<string, string>();
  const categoryNameVersions = new Map<string, number>();
  const categoriesDeleted = new Set<string>();
  const categoryChanges = new Map<
    string,
    { readonly added: Set<number>; readonly removed: Set<number> }
  >();
  const tagChanges = new Map<
    number,
    {
      readonly added: Map<string, string>;
      readonly removed: Set<string>;
      readonly versions: Map<string, number>;
    }
  >();
  const tagNameVersions = new Map<string, number>();
  const personalTagIds = new Map<string, number>();
  let lastPersonalTagId = 0;
  const detailEditors = new Map<number, DetailEditor>();
  let lastDetailEditorId = 0;
  const detailEdits = new Map<number, DetailEdits>();
  const detailVersions = new Map<number, Map<keyof DetailEdits, number>>();
  const fileDetails = (() => {
    const shown = library.find(({ number }) => number === FILE_SERIES_NUMBER);
    return scenario.details === "file" && shown !== undefined
      ? fileDetailsFor(shown, content.file)
      : undefined;
  })();
  if (fileDetails !== undefined) {
    detailEdits.set(fileDetails.series, fileDetails.edits);
  }

  function writeDetails(
    series: number,
    wanted: DetailEdits,
    keys: Iterable<keyof DetailEdits>,
  ) {
    const kept = detailEdits.get(series) ?? NO_DETAIL_EDITS;
    const wasAdult = isAdultNumbered(series);
    const versions =
      detailVersions.get(series) ?? new Map<keyof DetailEdits, number>();
    let next = kept;
    const changed = new Map<keyof DetailEdits, number>();
    for (const key of new Set(keys)) {
      if (JSON.stringify(wanted[key]) === JSON.stringify(kept[key])) {
        continue;
      }
      next = { ...next, [key]: wanted[key] };
      const version = (versions.get(key) ?? 0) + 1;
      versions.set(key, version);
      changed.set(key, version);
    }
    if (changed.size > 0) {
      detailEdits.set(series, next);
      detailVersions.set(series, versions);
    }
    if (wasAdult !== isAdultNumbered(series)) {
      events.emit("folder-count-visibility-changed", null);
    }
    return changed;
  }

  function cleanedDetails(edits: DetailEdits): DetailEdits {
    return {
      ...edits,
      title:
        (edits.title === null ? null : cleanDetailText(edits.title)) || null,
      people: edits.people === null ? null : cleanDetailPeople(edits.people),
      tags: edits.tags === null ? null : cleanDetailTags(edits.tags),
    };
  }

  const chosenCovers = new Map<number, string>();
  let pickedPictures = 0;
  let heldPicture: string | undefined;
  const coverVersions = new Map<number, number>();

  const shownCoverOf = (series: SampleSeries): string | null =>
    chosenCovers.get(series.number) ?? seriesCoverOf(series);

  function pickedCoverOf(
    series: SampleSeries,
    choice: CoverChoice,
  ): string | undefined {
    switch (choice.kind) {
      case "original": {
        return undefined;
      }
      case "page": {
        const page = Number(
          choice.page.slice(choice.page.lastIndexOf("-") + 1),
        );
        return `covers/${String(series.number)}-${String((series.art + page) % SAMPLE_ARTS)}-${String(page)}`;
      }
      case "picture": {
        if (choice.picture !== heldPicture) {
          throw failure(
            "pickedPictureGone",
            "the picked picture is no longer held",
          );
        }
        return `covers/${String(series.number)}-${String((series.art + 1) % SAMPLE_ARTS)}-1`;
      }
    }
  }

  /** Shows the series by another cover and gives what undoes it, which does nothing once the cover was changed again. */
  function writeCover(
    number: number,
    cover: string | undefined,
  ): (() => boolean) | undefined {
    const before = chosenCovers.get(number);
    if (cover === before) {
      return undefined;
    }
    const version = (coverVersions.get(number) ?? 0) + 1;
    coverVersions.set(number, version);
    setCover(number, cover);
    return () => {
      const isLatest = coverVersions.get(number) === version;
      if (isLatest) {
        coverVersions.set(number, version + 1);
        setCover(number, before);
      }
      return isLatest;
    };
  }

  function setCover(number: number, cover: string | undefined) {
    if (cover === undefined) {
      chosenCovers.delete(number);
    } else {
      chosenCovers.set(number, cover);
    }
  }

  const titleOf = (series: SampleSeries): string =>
    detailEdits.get(series.number)?.title ?? series.title;
  const peopleOf = (series: SampleSeries): readonly SampleCreator[] =>
    detailEdits.get(series.number)?.people ?? series.creators;

  const sampleStandIns = new SampleStandIns();

  function folderNamesShown(): string[] {
    const missing =
      scenario.missing === "none" ? [] : [MISSING_FOLDERS[scenario.missing]];
    const { empty, counting, waiting } = content.troubledFolders;
    const named = [
      { name: "Omnileaf", location: homeLocation },
      content.libraryFolder,
      ...linkedFolders,
      ...missing,
      empty,
      counting,
      waiting,
    ];
    return [
      ...named.flatMap(({ name, location }) => [name, ...placeParts(location)]),
      ...library.map((series) => series.title),
    ];
  }

  /** Numbers every name the sample holds as the engine numbers a library's, forgetting those it no longer holds. */
  function numberTheLibrary(): void {
    const held = [
      ["series", library.map((series) => sampleSeriesId(series.number))],
      [
        "person",
        library.flatMap((series) => peopleOf(series).map(({ name }) => name)),
      ],
      ["tag", library.flatMap(tagsOf)],
      ["category", everyCategory().map(({ id }) => id)],
    ] as const satisfies readonly (readonly [StandInKind, string[]])[];
    for (const [kind, names] of held) {
      sampleStandIns.keepOnly(kind, names);
      sampleStandIns.number(kind, names);
    }
    sampleStandIns.number("folder", folderNamesShown());
  }

  function numberOf(kind: StandInKind, name: string): number | undefined {
    numberTheLibrary();
    return sampleStandIns.numbersOf(kind, [name])[0]?.number;
  }

  function categoryChangesOf(category: string) {
    const changes = categoryChanges.get(category) ?? {
      added: new Set<number>(),
      removed: new Set<number>(),
    };
    categoryChanges.set(category, changes);
    return changes;
  }

  function tagChangesOf(series: number) {
    const changes = tagChanges.get(series) ?? {
      added: new Map<string, string>(),
      removed: new Set<string>(),
      versions: new Map<string, number>(),
    };
    tagChanges.set(series, changes);
    return changes;
  }

  function metadataTagsOf(series: SampleSeries): readonly string[] {
    return detailEdits.get(series.number)?.tags ?? series.tags;
  }

  function metadataTagVersion(series: SampleSeries): string {
    return JSON.stringify([
      series.number,
      detailVersions.get(series.number)?.get("tags") ?? 0,
      metadataTagsOf(series),
    ]);
  }

  function tagsChangedSince(
    series: SampleSeries,
    sources: LabelTagSources,
    removed: ReadonlySet<string>,
  ): boolean {
    return (
      sources.metadata !== metadataTagVersion(series) ||
      [...removed].some((name) => {
        const observation = personalTagObservation(series.number, name);
        return (
          observation !== undefined &&
          sources.personal[observation[0]] !== observation[1]
        );
      })
    );
  }

  function personalTagObservation(
    series: number,
    name: string,
  ): [string, string] | undefined {
    const changes = tagChanges.get(series);
    const id = personalTagIds.get(name);
    const tag = changes?.added.get(name);
    if (id === undefined || tag === undefined) {
      return undefined;
    }
    return [
      String(id),
      JSON.stringify([series, id, tag, changes?.versions.get(name)]),
    ];
  }

  function visibleMetadataTagsOf(series: SampleSeries): readonly string[] {
    const removed = tagChanges.get(series.number)?.removed;
    return metadataTagsOf(series).filter(
      (tag) => removed?.has(labelKey(tag)) !== true,
    );
  }

  function tagsOf(series: SampleSeries): readonly string[] {
    const changes = tagChanges.get(series.number);
    const tags = new Map<string, string>();
    for (const tag of visibleMetadataTagsOf(series)) {
      const name = labelKey(tag);
      if (!tags.has(name)) {
        tags.set(name, tag);
      }
    }
    for (const [name, tag] of changes?.added ?? []) {
      tags.set(name, tag);
    }
    return [...tags.values()];
  }

  function setPersonalTag(
    series: number,
    tag: string,
    isHeld: boolean,
  ): number {
    const name = labelKey(tag);
    const { added, versions } = tagChangesOf(series);
    const version = (versions.get(name) ?? 0) + 1;
    versions.set(name, version);
    if (isHeld) {
      if (!personalTagIds.has(name)) {
        lastPersonalTagId += 1;
        personalTagIds.set(name, lastPersonalTagId);
      }
      added.set(name, tag);
    } else {
      added.delete(name);
    }
    return version;
  }

  function setManagedTag(series: number, tag: string, isHeld: boolean): number {
    const { removed } = tagChangesOf(series);
    const name = labelKey(tag);
    if (isHeld) {
      removed.delete(name);
    } else {
      removed.add(name);
    }
    return setPersonalTag(series, tag, isHeld);
  }

  function holdersOf(tag: string): SampleSeries[] {
    return library.filter((series) => tagsOf(series).includes(tag));
  }

  function changeTagName(tag: string): number {
    const version = (tagNameVersions.get(tag) ?? 0) + 1;
    tagNameVersions.set(tag, version);
    return version;
  }

  function moveTag(from: string, to: string): void {
    changeTagName(from);
    if (holdersOf(to).length === 0) {
      changeTagName(to);
    }
    const source = labelKey(from);
    const target = labelKey(to);
    if (source !== target) {
      const identity = personalTagIds.get(source);
      personalTagIds.delete(source);
      if (identity !== undefined && !personalTagIds.has(target)) {
        personalTagIds.set(target, identity);
      }
    }
    for (const series of holdersOf(from)) {
      setManagedTag(series.number, from, false);
      if (!tagsOf(series).includes(to)) {
        setManagedTag(series.number, to, true);
      }
    }
    events.emit("library-changed", null);
  }

  function everyCategory(): { readonly id: string; readonly name: string }[] {
    return [
      ...SAMPLE_CATEGORIES.filter(
        ({ id }) => content.categories.size === 0 || content.categories.has(id),
      ).map(({ id, name }) => ({ id, name })),
      ...categoriesCreated,
    ]
      .filter(({ id }) => !categoriesDeleted.has(id))
      .map(({ id, name }) => ({ id, name: categoriesRenamed.get(id) ?? name }));
  }

  function changeCategoryName(category: string): void {
    categoryNameVersions.set(
      category,
      (categoryNameVersions.get(category) ?? 0) + 1,
    );
  }

  function renameCategory(
    category: string,
    to: string,
  ): Awaited<ReturnType<FakeBackend["renameLibraryCategory"]>> {
    const kept = everyCategory();
    const others = kept
      .filter(({ id }) => id !== category)
      .map(({ name }) => name);
    const problem = categoryNameProblem(to, others);
    if (problem === "empty") {
      return { kind: "nameEmpty" };
    }
    if (!kept.some(({ id }) => id === category)) {
      return { kind: "gone" };
    }
    switch (problem) {
      case "taken":
        return { kind: "nameTaken" };
      case undefined:
        categoriesRenamed.set(category, to.trim());
        changeCategoryName(category);
        events.emit("library-changed", null);
        return { kind: "renamed" };
    }
  }

  function inNoCategory(): (series: SampleSeries) => boolean {
    const holders = everyCategory().map(({ id }) => categoryHolds(id));
    return (series) => !holders.some((holds) => holds(series));
  }

  function categoryHolds(category: string): (series: SampleSeries) => boolean {
    const rule = SAMPLE_CATEGORIES.find(({ id }) => id === category)?.holds;
    const members = content.categories.get(category);
    return (series) => {
      const changes = categoryChanges.get(category);
      if (changes?.removed.has(series.number) === true) {
        return false;
      }
      return (
        changes?.added.has(series.number) === true ||
        (members === undefined
          ? rule?.(series) === true
          : members.has(series.number))
      );
    };
  }

  const isBookmarked = (series: SampleSeries): boolean =>
    series.books.some(
      (_, index) => bookmarks.pages(bookIdIn(series, index)).length > 0,
    );
  let adultContent: AdultContent = {
    ...NEW_ADULT_CONTENT,
    treatment: content.adultTreatment,
  };
  let libraryTabs: Parameters<FakeBackend["setLibraryTabs"]>[0] = [
    ...(content.libraryTabs ?? NEW_LIBRARY_TABS),
  ];
  const isAdultNumbered = (series: number): boolean =>
    (adultContent.countsAgeRatings && content.adultSeries.has(series)) ||
    detailEdits.get(series)?.isMarkedAdult === true;
  const isAdult = (series: SampleSeries): boolean =>
    isAdultNumbered(series.number);
  let panelPreviewId = 0;
  let panelPreview:
    { token: string; expires: number; pngBase64: string } | undefined;
  const currentPanel = (token: string) => {
    if (panelPreview !== undefined && panelPreview.expires <= Date.now()) {
      panelPreview = undefined;
    }
    return !screenshotMode && panelPreview?.token === token;
  };
  let screenshotMode = false;
  /** Only Android takes a report's screenshot, and the sample only when asked to hand over its stand-in. */
  const capturesStandIn =
    scenario.capture === "stand-in" && scenario.platform === "android";
  const keptScreenshots: string[] = [];
  let appLock: AppLock = NEW_APP_LOCK;
  const hidesAdult = (): boolean =>
    screenshotMode || adultContent.treatment === "hide";
  const isHiddenAdult = (series: SampleSeries): boolean =>
    hidesAdult() && isAdult(series);
  const shownLibrary = (): SampleSeries[] =>
    library.filter((series) => !isHiddenAdult(series));
  const countUnlessHidingAdult = (count: number): number | null =>
    hidesAdult() ? null : count;
  scans.leaveCountsOutWhile(hidesAdult);
  const storage = {
    cachedPagesBytes: SAMPLE_STORAGE.cachedPagesBytes,
    coversBytes: SAMPLE_STORAGE.coversBytes,
  };
  let automaticBackups = DEFAULT_AUTOMATIC_BACKUPS;
  const backupWork = new FakeBackupWork((list) => {
    events.emit("backup-work-changed", list);
  });
  const sampleBackups = sampleBackupCommands({
    state: scenario.backups,
    restore: scenario.restore,
    undo: scenario.undo,
    backUpNow: scenario.backUpNow,
    folder: scenario.backupsFolder,
    copy: scenario.copy,
    hidesAdult,
    leftInHome: scenario.home === "backups",
    isFirstLaunch: () => !hasFinishedFirstLaunch,
    settings: () => automaticBackups,
    restoreCommitted: () => {
      undo.clear();
    },
    made: content.backups?.made,
  });
  const backupCommands = standing(
    scenario.backupWork,
    () => backupWork,
    sampleBackups.commands,
  );
  const trackedBackups = backupWork.tracking(backupCommands);
  openOn(scenario.backupWork, backupWork, trackedBackups.restoreBackup);
  const missingFolder = {
    isFound: scenario.missing === "none",
    isShownAnyway: scenario.shownMissing === "anyway",
  };
  const emptiedFolder = { isShownAnyway: false };
  const isEmptied = (series: SampleSeries): boolean =>
    FOLDERS_FOUND_EMPTY.has(scenario.folders) &&
    EMPTIED_FOLDER_SERIES.has(series.number);
  const isOutOfReach = (series: SampleSeries): boolean =>
    (!missingFolder.isFound &&
      !missingFolder.isShownAnyway &&
      missingSeries.has(series.number)) ||
    (isEmptied(series) && !emptiedFolder.isShownAnyway);
  const isConnected = (series: SampleSeries): boolean =>
    (missingFolder.isFound || !missingSeries.has(series.number)) &&
    !isEmptied(series);
  const isBookAway = (series: SampleSeries, book: SampleBook): boolean =>
    book.inMissingFolder === true &&
    !missingFolder.isFound &&
    scenario.missing !== "none" &&
    isConnected(series);
  const booksAway = (series: SampleSeries): number =>
    booksOf(series).filter((book) => isBookAway(series, book)).length;
  const connectionOf = (series: SampleSeries): SeriesConnection => {
    if (isConnected(series) || booksOf(series).length === 0) {
      const away = booksAway(series);
      return away === 0
        ? { kind: "connected" }
        : { kind: "partlyConnected", booksNotConnected: away };
    }
    return { kind: "notConnected" };
  };
  const wireFileState = (
    series: SampleSeries,
    book: SampleBook,
  ): BookFileState => {
    if (!isConnected(series) || isBookAway(series, book)) {
      return { kind: "notConnected" };
    }
    return book.file === "missing" ? { kind: "missing" } : { kind: "present" };
  };
  const hasBooksToFind = (series: SampleSeries): boolean =>
    !isOutOfReach(series) && booksOf(series).length > 0;
  const downloaded = content.downloadedSeries ?? SERIES_WITH_DOWNLOADS;
  const hasDownloads = (series: SampleSeries): boolean =>
    downloaded.has(series.number);
  const facts: SeriesFacts = {
    isBookmarked,
    tagsOf,
    isAdult,
    hidesAdult,
    isOutOfReach,
    hasDownloads,
  };
  const fieldsMatching = (
    series: SampleSeries,
    text: string,
  ): SeriesMatch[] | null =>
    matchedFields(
      {
        title: titleOf(series),
        tags: tagsOf(series),
        people: peopleOf(series),
        chapterTitles: booksOf(series).flatMap(
          ({ ownTitle }) => ownTitle ?? [],
        ),
      },
      text,
    );
  const namesMatching = (series: SampleSeries, text: string): boolean =>
    fieldsMatching(series, text) !== null;
  /** Whether a list of titles alone holds the series, which one found only by a chapter's title could not say why. */
  const isNamedBy = (series: SampleSeries, text: string): boolean => {
    const matched = fieldsMatching(series, text);
    return (
      matched !== null &&
      (matched.length === 0 ||
        matched.some(({ field }) => field !== "chapterTitle"))
    );
  };
  const passesTextSearch = (
    series: SampleSeries,
    filter: LibraryFilter,
  ): boolean =>
    holdsFormats(filter.formats, series) &&
    passes(series, { ...filter, formats: [] }, facts);

  function missingFolderOf(kind: Exclude<MissingKind, "none">) {
    const { name, location } = MISSING_FOLDERS[kind];
    return {
      id: MISSING_FOLDER_ID,
      kind: "linked" as const,
      name,
      location,
      isAvailable: missingFolder.isFound,
    };
  }

  function missingFolderEntry(kind: Exclude<MissingKind, "none">) {
    return {
      folder: missingFolderOf(kind),
      problem: MISSING_FOLDERS[kind].problem,
      hiddenSeries: countUnlessHidingAdult(missingSeries.size),
      isShownAnyway: missingFolder.isShownAnyway,
    };
  }

  function emptiedFolderEntry() {
    return {
      folder: troubledFolder(),
      problem: { kind: "looksEmpty" } as const,
      hiddenSeries: countUnlessHidingAdult(EMPTIED_FOLDER_SERIES.size),
      isShownAnyway: emptiedFolder.isShownAnyway,
    };
  }

  function unreadableFolderEntry() {
    return {
      folder: troubledFolder(),
      problem: { kind: "lostAccess" } as const,
      hiddenSeries: countUnlessHidingAdult(0),
      isShownAnyway: false,
    };
  }

  function missingFolderHolding(
    series: SampleSeries | undefined,
    book?: SampleBook,
  ) {
    if (series !== undefined && isEmptied(series)) {
      return emptiedFolderEntry();
    }
    if (scenario.missing === "none" || series === undefined) {
      return null;
    }
    const { kind } = connectionOf(series);
    const holds =
      book === undefined
        ? kind !== "connected"
        : kind === "notConnected" || isBookAway(series, book);
    return holds ? missingFolderEntry(scenario.missing) : null;
  }

  function hiddenSeries(): number | null {
    return countUnlessHidingAdult(library.filter(isOutOfReach).length);
  }

  const addedAt = (series: SampleSeries): number =>
    NEWEST_ADDED_MS - library.indexOf(series) * DAY_MS;

  const lastReadAt = (series: SampleSeries): number =>
    series.books.some((book) => book.reading.state === "started")
      ? addedAt(series)
      : 0;

  const unreadCountOf = (series: SampleSeries): number =>
    series.books.filter((book) => !isRead(book)).length;

  const updatedAt = (series: SampleSeries): number =>
    series.books.some((book) => book.isNew)
      ? NEWEST_ADDED_MS + DAY_MS
      : addedAt(series);

  const ORDERS = {
    title: (one, other) => one.title.localeCompare(titleOf(other)),
    dateAdded: (one, other) => addedAt(one) - addedAt(other),
    lastRead: (one, other) => lastReadAt(one) - lastReadAt(other),
    lastUpdated: (one, other) => updatedAt(one) - updatedAt(other),
    unreadCount: (one, other) => unreadCountOf(one) - unreadCountOf(other),
    timeLeft: (one, other) => secondsLeftIn(one) - secondsLeftIn(other),
  } satisfies Record<
    LibrarySortBy,
    (one: SampleSeries, other: SampleSeries) => number
  >;

  function sorted(chosen: LibraryListing): SampleSeries[] {
    const ordered = library
      .filter((series) => passes(series, chosen.filter, facts))
      .toSorted(ORDERS[chosen.sort.by]);
    return chosen.sort.direction === "ascending"
      ? ordered
      : ordered.toReversed();
  }

  function continuesFrom(series: SampleSeries): string | null {
    const index = series.books.findIndex((book) => !isRead(book));
    return index === -1 || !series.books.some(isStarted)
      ? null
      : bookIdIn(series, index);
  }

  /** The book the series continues from, by the engine's rule, where it was left on a page. */
  function readingPlaceOf(series: SampleSeries) {
    const isOpenUnread = (book: SampleBook) => isStarted(book) && !isRead(book);
    const isLeftOpen = series.books.some(isOpenUnread);
    const index = series.books.findIndex((book) =>
      isLeftOpen ? isOpenUnread(book) : !isRead(book),
    );
    const book = series.books[index];
    if (book?.reading.state !== "started") {
      return null;
    }
    return {
      book: bookIdIn(series, index),
      position: index + 1,
      title: book.title,
      ...kindAndNumbersOf(book),
      page: book.reading.page,
    };
  }

  function wireSeries(series: SampleSeries) {
    return {
      id: sampleSeriesId(series.number),
      localNumber: series.number,
      title: titleOf(series),
      bookCount: series.books.length,
      volumeCount: volumeCountOf(series.books.map(bookNumberingOf)),
      chapterCount: chapterCountOf(series.books.map(bookNumberingOf)),
      unreadCount: unreadCountOf(series),
      cover: shownCoverOf(series),
      language: languageOf(series),
      hasDownloads: hasDownloads(series),
      isConnected: isConnected(series),
      continuesFrom: continuesFrom(series),
      isAdult: isAdult(series),
    };
  }

  function seriesBy(creator: string): SampleSeries[] {
    return shownLibrary().filter((series) =>
      peopleOf(series).some(({ name }) => name === creator),
    );
  }

  function seriesWrittenBy(writer: string): SampleSeries[] {
    return shownLibrary().filter(
      (series) =>
        !isOutOfReach(series) &&
        peopleOf(series).some(
          (creator) => creator.name === writer && writes(creator),
        ),
    );
  }

  function seriesNamingNoWriter(): SampleSeries[] {
    return library.filter(
      (series) => !isOutOfReach(series) && !peopleOf(series).some(writes),
    );
  }

  function holdsInFolder(folder: string, series: SampleSeries): boolean {
    return hasOwnFolders
      ? folderOf(series)?.id === folder
      : folder === LIBRARY_FOLDER_ID;
  }

  function seriesInGroup(group: string): SampleSeries[] {
    if (hasOwnFolders) {
      return shownLibrary().filter(
        (series) => !isOutOfReach(series) && holdsInFolder(group, series),
      );
    }
    const isInWriterGroup = (series: SampleSeries): boolean =>
      WRITER_GROUP_SERIES.has(series.number);
    return shownLibrary().filter(
      (series) =>
        !isOutOfReach(series) &&
        ((group === LIBRARY_GROUP_ID && !isInWriterGroup(series)) ||
          (group === WRITER_GROUP_ID && isInWriterGroup(series))),
    );
  }

  function writerNames(): string[] {
    const inReach = shownLibrary().filter((series) => !isOutOfReach(series));
    const names = inReach.flatMap((series) =>
      peopleOf(series)
        .filter(writes)
        .map(({ name }) => name),
    );
    return [...new Set(names)].toSorted((one, other) =>
      one.localeCompare(other),
    );
  }

  function locateSeries(id: string): SampleSeries | undefined {
    return library.find((series) => sampleSeriesId(series.number) === id);
  }

  function seriesWith(id: string): SampleSeries {
    const found = locateSeries(id);
    if (found === undefined) {
      throw failure("seriesNotFound", "that series isn't in the library");
    }
    return found;
  }

  function locateBook(id: string): BookLocation | undefined {
    for (const series of library) {
      const index = series.books.findIndex(
        (_, at) => bookIdIn(series, at) === id,
      );
      if (index !== -1) {
        return { series, index };
      }
    }
    return undefined;
  }

  function bookWith(id: string): BookLocation {
    const found = locateBook(id);
    if (found === undefined) {
      throw failure("bookNotFound", "that book isn't in the library");
    }
    return found;
  }

  function placeOf(id: string) {
    for (const series of library) {
      const index = series.books.findIndex(
        (_, at) => bookIdIn(series, at) === id,
      );
      const book = series.books[index];
      if (book !== undefined) {
        return {
          id,
          title: book.title,
          ...kindAndNumbersOf(book),
          series: sampleSeriesId(series.number),
          seriesNumber: series.number,
          seriesTitle: titleOf(series),
          isInLibrary: true,
        };
      }
    }
    return null;
  }

  function fileTypeOf(id: string): string {
    const { series, index } = bookWith(id);
    const book = series.books[index];
    return book === undefined ? READ_FILE_TYPE : fileTypeOfBook(book);
  }

  function hide(fileType: string): void {
    if (!FILE_TYPES_NOT_READ_YET.includes(fileType)) {
      throw failure("fileTypeRead", `this version reads ${fileType} files`);
    }
    hiddenTypes.add(fileType);
  }

  function skippedTypes() {
    return SKIPPED_TYPES.map((skipped) => ({
      ...skipped,
      firstLocations: [...skipped.firstLocations],
    }));
  }

  function sampleBookOf(id: string): SampleBook {
    const { series, index } = bookWith(id);
    const book = series.books[index];
    if (book === undefined) {
      throw failure("bookNotFound", "that book isn't in the library");
    }
    return book;
  }

  function keepReading(id: string, reading: SampleReading | undefined): void {
    if (reading === undefined) {
      return;
    }
    if (reading.state === "read" || readingOf(id)?.state !== "started") {
      markVersion(id);
    }
    setReading(id, reading);
    events.emit("reading-saved", {
      book: id,
      series: sampleSeriesId(bookWith(id).series.number),
    });
  }

  function setReading(id: string, reading: SampleReading): void {
    const { series, index } = bookWith(id);
    const books = series.books.map((book, at) =>
      at === index ? { ...book, reading } : book,
    );
    library[library.indexOf(series)] = { ...series, books };
  }

  function readingOf(id: string): SampleReading | undefined {
    const { series, index } = bookWith(id);
    return series.books[index]?.reading;
  }

  function markVersion(id: string): void {
    const version = (markVersions.get(id) ?? 0) + 1;
    markVersions.set(id, version);
  }

  function markBook(id: string, mark: ReadMark): void {
    if (readingOf(id) !== undefined) {
      markVersion(id);
      setReading(id, MARKED[mark]);
    }
  }

  function markBooksUndoable(books: readonly string[], mark: ReadMark) {
    const before = [...new Set(books)].flatMap((id) => {
      const reading = readingOf(id);
      return reading === undefined || reading.state === MARKED[mark].state
        ? []
        : [{ id, reading }];
    });
    if (before.length === 0) {
      return null;
    }
    const changed = before.map(({ id, reading }) => {
      markBook(id, mark);
      return { id, reading, version: markVersions.get(id) };
    });
    events.emit("library-changed", null);
    return keepUndo(() => {
      const asLeft = changed.filter(
        ({ id, version }) => markVersions.get(id) === version,
      );
      if (asLeft.length === 0) {
        return "unavailable";
      }
      for (const { id, reading } of asLeft) {
        markVersion(id);
        setReading(id, reading);
      }
      events.emit("library-changed", null);
      return "restored";
    });
  }

  function booksOfTarget(target: RemovalTarget): BookOfSeries[] {
    if (target.kind === "book") {
      const found = locateBook(target.id);
      return found === undefined ? [] : [{ ...found, id: target.id }];
    }
    const series = library.find(
      (candidate) => sampleSeriesId(candidate.number) === target.id,
    );
    return (
      series?.books.map((_, index) => ({
        series,
        index,
        id: bookIdIn(series, index),
      })) ?? []
    );
  }

  function distinctBooksOf(
    targets: readonly RemovalTarget[],
  ): Map<string, BookOfSeries> {
    return new Map(
      targets.flatMap(booksOfTarget).map((found) => [found.id, found]),
    );
  }

  function putSeries(series: SampleSeries): void {
    const at = library.findIndex(({ number }) => number === series.number);
    if (at !== -1) {
      library[at] = series;
    } else {
      library.push(series);
    }
  }

  function dropBooks(doomed: ReadonlySet<string>, from: SampleSeries): void {
    const books = from.books.flatMap((book, index) =>
      doomed.has(bookIdIn(from, index))
        ? []
        : [{ ...book, slot: slotOf(from, index) }],
    );
    if (books.length > 0) {
      putSeries({ ...from, books });
    } else {
      library.splice(library.indexOf(from), 1);
    }
  }

  function restoreRemovedBooks(): { series: number; books: number } {
    let restoredSeries = 0;
    const restored = [...removedBooks.values()];
    for (const { series, book, slot } of restored) {
      const present = library.find(({ number }) => number === series.number);
      restoredSeries += present === undefined ? 1 : 0;
      const current = present ?? { ...series, books: [] };
      const filed = current.books.map((other, index) => ({
        ...other,
        slot: slotOf(current, index),
      }));
      putSeries({
        ...current,
        books: [...filed, { ...book, slot }].toSorted(
          (one, other) => one.slot - other.slot,
        ),
      });
    }
    removedBooks.clear();
    if (restored.length > 0) {
      events.emit("folder-count-visibility-changed", null);
    }
    return { series: restoredSeries, books: restored.length };
  }

  function wireBook(series: SampleSeries, index: number) {
    const book = series.books[index];
    if (book === undefined) {
      throw failure("bookNotFound", "that book isn't in the library");
    }
    const id = bookIdIn(series, index);
    const kept = bookmarks.pages(id);
    return {
      id,
      position: index + 1,
      title: book.title,
      ownTitle: ownTitleOf(book),
      cover: foundCoverOf(series, book, index),
      addedAtMs: addedAt(series) - (series.books.length - index) * DAY_MS,
      reading: wireReading(book.reading),
      pageCount: book.pageCount,
      isBookmarked: kept.length > 0,
      isFirstPageBookmarked: kept.includes(0),
      isNew: book.isNew,
      file: wireFileState(series, book),
      ...bookNumberingOf(book),
    };
  }

  function chapterHit(
    series: SampleSeries,
    book: SampleBook,
    index: number,
    title: string,
  ) {
    return {
      series: sampleSeriesId(series.number),
      seriesNumber: series.number,
      seriesTitle: titleOf(series),
      book: bookIdIn(series, index),
      position: index + 1,
      title,
      matchedIn:
        title === book.ownTitle
          ? ("comicInfo" as const)
          : ("fileName" as const),
      volume: bookNumberingOf(book).volume,
      file: wireFileState(series, book),
      cover: shownCoverOf(series) ?? coverOf(series),
      isAdult: isAdult(series),
    };
  }

  function kindAndNumbersOf(book: SampleBook) {
    const { kind, numbers } = bookNumberingOf(book);
    return { kind, numbers };
  }

  function neighbour(series: SampleSeries, index: number) {
    const book = series.books[index];
    return book === undefined
      ? null
      : {
          id: bookIdIn(series, index),
          title: book.title,
          ownTitle: ownTitleOf(book),
          cover: foundCoverOf(series, book, index),
          reading: wireReading(book.reading),
          ...kindAndNumbersOf(book),
          pageCount: book.pageCount,
        };
  }

  function secondsLeftIn(series: SampleSeries): number {
    return Math.round(pagesLeftIn(series) * SAMPLE_SECONDS_PER_PAGE);
  }

  function upNextOf(series: SampleSeries) {
    const index = series.books.findIndex((book) => !isRead(book));
    return index === -1 ? null : wireBook(series, index);
  }

  function historyEntryOf(
    series: SampleSeries,
    index: number,
    seriesTitle: string,
    readTo: ReadTo,
  ) {
    const book = series.books[index];
    return book === undefined
      ? []
      : [
          {
            book: bookIdIn(series, index),
            bookTitle: book.title,
            ...kindAndNumbersOf(book),
            series: sampleSeriesId(series.number),
            seriesNumber: series.number,
            seriesTitle,
            position: index + 1,
            cover: bookCoverOf(series, slotOf(series, index), book.art),
            startedAtMs: addedAt(series),
            utcOffsetMinutes: 0,
            readSeconds: SESSION_SECONDS,
            readTo,
            reading: wireReading(book.reading),
            day: {
              day: Math.floor(addedAt(series) / DAY_MS),
              readSeconds: SESSION_SECONDS,
            },
          },
        ];
  }

  function historyEntries() {
    return shownLibrary().flatMap((series) =>
      series.books.flatMap((book, index) =>
        book.reading.state === "started"
          ? historyEntryOf(series, index, titleOf(series), {
              state: "page",
              page: book.reading.page,
              pageCount: book.pageCount,
            })
          : [],
      ),
    );
  }

  const hiddenFromHistory = new Map<string, number>();
  let historyClearedAt: number | null = null;

  function hoursAgoRead(rank: number): number {
    const last = HOURS_AGO_READ.length - 1;
    return (
      HOURS_AGO_READ[rank] ?? (HOURS_AGO_READ[last] ?? 0) + (rank - last) * 24
    );
  }

  function lastFinished(series: SampleSeries) {
    const index = series.books.findLastIndex((book) => isRead(book));
    return historyEntryOf(series, index, series.title, { state: "end" });
  }

  function designedHistory({ series: number, book, isFinished }: HistoryPlace) {
    const series = shownLibrary().find((one) => one.number === number);
    const reading = series?.books[book]?.reading;
    if (series === undefined) {
      return [];
    }
    return historyEntryOf(
      series,
      book,
      titleOf(series),
      isFinished || reading?.state !== "started"
        ? { state: "end" }
        : {
            state: "page",
            page: reading.page,
            pageCount: series.books[book]?.pageCount ?? 0,
          },
    );
  }

  function booksRead({
    matching,
    names,
  }: Extract<HistoryOf, { kind: "books" }>) {
    const now = Date.now();
    const typed = matching.trim().toLocaleLowerCase();
    const started = new Set(historyEntries().map(({ series }) => series));
    const read =
      content.history === null
        ? [
            ...historyEntries(),
            ...shownLibrary()
              .filter((series) => !started.has(sampleSeriesId(series.number)))
              .flatMap(lastFinished),
          ].map((entry) => ({ entry, at: undefined as HistoryPlace["at"] }))
        : content.history.flatMap((place) =>
            designedHistory(place).map((entry) => ({ entry, at: place.at })),
          );
    return read
      .map(({ entry, at }, rank) => {
        const startedAtMs =
          at === undefined
            ? now - hoursAgoRead(rank) * HOUR_MS
            : Math.min(now, placedAt(now, at));
        const utcOffsetMinutes = -new Date(startedAtMs).getTimezoneOffset();
        return {
          ...entry,
          startedAtMs,
          utcOffsetMinutes,
          day: {
            day: Math.floor(
              (startedAtMs + utcOffsetMinutes * MINUTE_MS) / DAY_MS,
            ),
            readSeconds: SESSION_SECONDS,
          },
        };
      })
      .filter(
        (entry) =>
          entry.startedAtMs > (historyClearedAt ?? -1) &&
          entry.startedAtMs > (hiddenFromHistory.get(entry.book) ?? -1) &&
          (typed === "" ||
            entry.seriesTitle.toLocaleLowerCase().includes(typed) ||
            entry.bookTitle.toLocaleLowerCase().includes(typed) ||
            (names !== undefined &&
              names !== null &&
              bookWords({ ...entry, title: entry.bookTitle })
                .toLocaleLowerCase()
                .includes(typed))),
      );
  }

  async function libraryReady(): Promise<void> {
    if (scenario.library === "loading") {
      await NEVER;
    }
    await libraryCounted();
  }

  function libraryCounted(): Promise<void> {
    return scenario.library === "failed"
      ? Promise.reject(failure("internal", "the library couldn't be read"))
      : Promise.resolve();
  }

  function booksOf(series: SampleSeries): readonly SampleBook[] {
    return scenario.series === "empty" ? [] : series.books;
  }

  async function seriesReady(): Promise<void> {
    if (scenario.series === "loading") {
      await NEVER;
    }
    if (scenario.series === "failed") {
      throw failure("internal", "the series couldn't be read");
    }
  }

  const backend: FakeBackend = {
    appInfo: () => ({
      version: updates.version,
      platform: scenario.platform,
      sourceCode: "repo.example.org/omnileaf",
      isDevelopmentBuild: scenario.build === "development",
      windowBackdrop: scenario.backdrop,
      checksForUpdates: updates.checks,
    }),
    playTouchFeedback: () => undefined,
    whatsNew: updates.whatsNew,
    whatsNewNotice: updates.whatsNewNotice,
    libraryProblem: () => null,
    homeArrival: () => null,
    addLibraryFolder: (kept, linkedBefore) => {
      const isFolderLinked = sampleBackups.linkFolder(linkedBefore);
      const restored = restoreRemovedBooks();
      const skipped =
        scenario.skipped === "types"
          ? {
              name: content.libraryFolder.name,
              series: 0,
              books: 0,
              unreadableBooks: 0,
              unsupportedBooks: SKIPPED_FILES,
              unreadableFolders: 0,
              skippedTypes: skippedTypes(),
            }
          : null;
      if (isFolderLinked || restored.books > 0) {
        events.emit("library-changed", null);
      }
      if (restored.books === 0) {
        return skipped === null
          ? null
          : scans.add(kept, () => Promise.resolve(skipped));
      }
      return scans.add(kept, () =>
        Promise.resolve({
          name: content.libraryFolder.name,
          unreadableBooks: 0,
          unsupportedBooks: 0,
          unreadableFolders: 0,
          ...skipped,
          ...restored,
        }),
      );
    },
    linkLibraryFolder: () => {
      throw failure(
        "folderUnreadable",
        "the sample library links no folders of its own",
      );
    },
    addOpenedBookFolder: () => {
      throw failure(
        "bookNotFound",
        "the sample library opens no books from outside it",
      );
    },
    matchSystemBars: () => null,
    matchAndroidAppearance: () => null,
    rememberedTheme: () => null,
    followBackHistory: () => null,
    watchBackSwipes: () => null,
    allowBackSwipe: () => null,
    watchSystemContrast: (onChange) => {
      const reported = SYSTEM_CONTRASTS[scenario.systemContrast];
      if (scenario.platform === "android" && reported !== undefined) {
        void onChange.send(reported);
      }
      return null;
    },
    systemAppLanguage: () => ({ offered: false, tag: null }),
    savedRoute: () => null,
    openingPageShown: () => null,
    watchSystemBoldText: () => null,
    watchSystemReducedMotion: () => null,
    watchSystemReducedTransparency: (onChange) => {
      if (scenario.platform === "ios" && scenario.reducesTransparency) {
        void onChange.send(true);
      }
      return null;
    },
    watchSystemFontScale: () => null,
    systemClock: () => SYSTEM_CLOCKS[scenario.clock],
    appLock: () => {
      if (scenario.platform !== "android") {
        throw failure("appLockUnavailable", "the app lock isn't offered here");
      }
      return appLock;
    },
    appLockCovering: () => false,
    turnAppLockOn: () => {
      appLock = { ...appLock, isOn: true };
      return "turnedOn";
    },
    rememberAppLockWords: () => null,
    turnAppLockOff: () => {
      appLock = { ...appLock, isOn: false };
      return null;
    },
    chooseLockAfter: (lockAfter) => {
      appLock = { ...appLock, lockAfter };
      return null;
    },
    updateStatus: updates.checks ? updates.status : refuseUpdateCheck,
    checkForUpdates: updates.checks ? updates.checked : refuseUpdateCheck,
    checkForUpdatesIfDue: updates.checks
      ? () => ({ outcome: null, status: updates.status() })
      : refuseUpdateCheck,
    setAutomaticUpdateCheck: updates.checks
      ? updates.setAutomatic
      : refuseUpdateCheck,
    snoozeUpdate: updates.checks
      ? () => updates.settle("snoozed")
      : refuseUpdateCheck,
    skipUpdate: updates.checks
      ? () => updates.settle("skipped")
      : refuseUpdateCheck,
    openReleasePage: updates.checks ? () => null : refuseUpdateCheck,
    updateNotices: updates.checks ? updates.notices : refuseUpdateCheck,
    turnUpdateNoticesOn: updates.checks
      ? updates.turnNoticesOn
      : refuseUpdateCheck,
    turnUpdateNoticesOff: updates.checks
      ? updates.turnNoticesOff
      : refuseUpdateCheck,
    notificationAccess: updates.access,
    askForNotifications: updates.allow,
    rememberBackupNoticeWords: () => null,
    rememberUpdateNoticeWords: updates.checks ? () => null : refuseUpdateCheck,
    wallpaperColours: () =>
      scenario.wallpaper === "swatch" ? SAMPLE_WALLPAPER : null,
    accentColours: () => null,
    captureVolumeKeys: () => null,
    releaseVolumeKeys: () => null,
    libraryFolders: () => ({
      folders: [
        {
          id: HOME_FOLDER_ID,
          kind: "home",
          name: content.backups?.homeName ?? "Omnileaf",
          location: homeLocation,
          isAvailable: true,
        },
        ...(library.length === 0
          ? []
          : [
              ...linkedFolders
                .filter(({ location }) => !isCountingFolder(location))
                .map(({ id, name, location }) => ({
                  id,
                  kind: "linked" as const,
                  name,
                  location,
                  isAvailable: true,
                })),
              ...(scenario.missing === "none"
                ? []
                : [missingFolderOf(scenario.missing)]),
              ...(LISTS_THE_EMPTY_FOLDER.has(scenario.folders)
                ? [troubledFolder()]
                : []),
            ]),
      ],
      next: null,
    }),
    automaticBackups: () => sampleBackups.status(automaticBackups),
    changeAutomaticBackups: (settings) => {
      automaticBackups = applyBackupSettings(automaticBackups, settings);
      return sampleBackups.status(automaticBackups);
    },
    ...backupCommands,
    ...trackedBackups,
    ...backupWork.commands,
    checkStorage: () => {
      const freeBytes =
        SAMPLE_STORAGE.freeBytes[scenario.space] +
        SAMPLE_STORAGE.cachedPagesBytes -
        storage.cachedPagesBytes +
        SAMPLE_STORAGE.coversBytes -
        storage.coversBytes;
      return {
        omnileafBytes:
          storage.cachedPagesBytes +
          storage.coversBytes +
          SAMPLE_STORAGE.databaseBytes,
        cachedPagesBytes: storage.cachedPagesBytes,
        coversBytes: storage.coversBytes,
        freeBytes,
        totalBytes: SAMPLE_STORAGE.totalBytes,
        isLow: freeBytes < LOW_SPACE_BYTES,
      };
    },
    clearCachedPages: () => {
      storage.cachedPagesBytes = 0;
      return null;
    },
    clearCovers: () => {
      storage.coversBytes = 0;
      return null;
    },
    waitingLibraryFolders: () => [],
    missingLibraryFolders: () => [
      ...(scenario.missing === "none" || missingFolder.isFound
        ? []
        : [missingFolderEntry(scenario.missing)]),
      ...(FOLDERS_FOUND_EMPTY.has(scenario.folders) &&
      troubledScans !== undefined
        ? [emptiedFolderEntry()]
        : []),
      ...(scenario.folders === "unreadable" ? [unreadableFolderEntry()] : []),
    ],
    seriesMissingFolder: (id) => missingFolderHolding(locateSeries(id)),
    bookMissingFolder: (id) => {
      const located = locateBook(id);
      return missingFolderHolding(
        located?.series,
        located?.series.books[located.index],
      );
    },
    libraryHiddenSeriesCount: hiddenSeries,
    showMissingLibraryFolder: (id, isShown) => {
      if (id === content.troubledFolders.empty.id) {
        emptiedFolder.isShownAnyway = isShown;
      } else {
        missingFolder.isShownAnyway = isShown;
      }
      events.emit("library-changed", null);
      return null;
    },
    showSeriesInFolder: () => null,
    showLibraryFolderInFileManager: () => null,
    showBookInFolder: () => null,
    signInToLibraryFolder: () => {
      if (scenario.signIn === "signedIn") {
        missingFolder.isFound = true;
        events.emit("library-changed", null);
      }
      return scenario.signIn;
    },
    relocateLibraryFolder: (id) => {
      if (id === content.troubledFolders.empty.id) {
        return {
          id,
          name: content.troubledFolders.empty.name,
          outcome: { kind: "foundEmpty" },
        };
      }
      const name =
        scenario.missing === "none"
          ? ""
          : MISSING_FOLDERS[scenario.missing].name;
      const isShareChosenAgain = scenario.missing === "share";
      if (isShareChosenAgain && scenario.signIn === "cancelled") {
        return null;
      }
      if (isShareChosenAgain && scenario.signIn === "failed") {
        return { id, name, outcome: { kind: "unreachable" } };
      }
      missingFolder.isFound = true;
      events.emit("library-changed", null);
      return {
        id,
        name,
        outcome: {
          kind: "rescanned",
          added: 0,
          updated: 0,
          moved: 0,
          removed: 0,
          unreadableBooks: 0,
          unsupportedBooks: 0,
          unreadableFolders: 0,
        },
      };
    },
    ...FROM_ITS_LISTS,
    librarySeries: async (after, chosen) => {
      await libraryReady();
      const page = pageOf(sorted(chosen), after);
      return { series: page.items.map(wireSeries), next: page.next };
    },
    librarySeriesCount: async (filter) => {
      await libraryCounted();
      return library.filter((series) => passes(series, filter, facts)).length;
    },
    libraryCategories: async () => {
      await libraryCounted();
      return library.length === 0 ? [] : everyCategory();
    },
    seriesLabels: async (series) => {
      await libraryReady();
      const chosen = [...new Set(series)].map(seriesWith);
      const single = chosen.length === 1 ? chosen[0] : undefined;
      const holding = (holds: (one: SampleSeries) => boolean) =>
        chosen.filter(holds).length;
      const libraryTags = [...new Set(shownLibrary().flatMap(tagsOf))];
      const tags = (single === undefined ? libraryTags : tagsOf(single))
        .map((tag) => ({
          tag,
          holding: holding((one) => tagsOf(one).includes(tag)),
        }))
        .filter((held) => held.holding > 0);
      return {
        keepsLabels: true,
        categories: everyCategory().map((category) => ({
          category,
          holding: holding(categoryHolds(category.id)),
        })),
        tags,
        tagSources:
          single === undefined
            ? null
            : {
                metadata: metadataTagVersion(single),
                personal: Object.fromEntries(
                  [
                    ...(tagChanges.get(single.number)?.added.keys() ?? []),
                  ].flatMap((name) => {
                    const observation = personalTagObservation(
                      single.number,
                      name,
                    );
                    return observation === undefined ? [] : [observation];
                  }),
                ),
              },
        suggestedTags: libraryTags
          .filter((tag) => !tags.some((held) => held.tag === tag))
          .slice(0, SUGGESTED_TAGS),
      };
    },
    keepsDetailEdits: async () => {
      await libraryReady();
      return true;
    },
    seriesDetails: async (id) => {
      await seriesReady();
      const series = seriesWith(id);
      const edits = detailEdits.get(series.number);
      const fromFile =
        fileDetails?.series === series.number ? fileDetails : undefined;
      return {
        title: {
          fromFile: fromFile?.title ?? series.title,
          source: fromFile === undefined ? "folderName" : "files",
          edited: edits?.title ?? null,
        },
        people: {
          fromFile: [...series.creators],
          edited: edits?.people ?? null,
        },
        tags: { fromFile: [...series.tags], edited: edits?.tags ?? null },
        summary: {
          fromFile: fromFile?.summary ?? series.summary ?? null,
          edited: edits?.summary ?? null,
        },
        year: { fromFile: yearOf(series), source: "files" },
        language: languageNamed(series),
        isMarkedAdult: edits?.isMarkedAdult ?? false,
        isRatedAdult: content.adultSeries.has(series.number),
        hasChosenCover: chosenCovers.has(series.number),
      };
    },
    changeSeriesCover: async (id, choice) => {
      await seriesReady();
      const series = seriesWith(id);
      const undoCover = writeCover(
        series.number,
        pickedCoverOf(series, choice),
      );
      if (choice.kind === "picture") {
        heldPicture = undefined;
      }
      if (undoCover === undefined) {
        return null;
      }
      events.emit("library-changed", null);
      return keepUndo(() => {
        if (!undoCover()) {
          return "unavailable";
        }
        events.emit("library-changed", null);
        return "restored";
      });
    },
    coverPages: (id) => {
      const { series, index } = bookWith(id);
      const book = series.books[index];
      if (
        book === undefined ||
        book.file === "missing" ||
        !isConnected(series) ||
        isBookAway(series, book)
      ) {
        return { kind: "outOfReach" };
      }
      const slot = slotOf(series, index);
      return {
        kind: "listed",
        pages: Array.from({ length: book.pageCount }, (_, page) => {
          const path = `pages/${String(series.number)}-${String(series.art)}-${String(slot)}-${String(page + 1)}`;
          return { path, thumbnail: `thumbnails/${path}` };
        }),
      };
    },
    pickCoverPicture: () => {
      pickedPictures += 1;
      heldPicture = `pages/0-3-1-${String(pickedPictures)}`;
      return {
        kind: "picked",
        picture: { path: heldPicture, ...SAMPLE_PICTURE_SIZE },
      };
    },
    forgetCoverPicture: (picture) => {
      if (picture === heldPicture) {
        heldPicture = undefined;
      }
    },
    editSeriesDetails: async (id, edits) => {
      await seriesReady();
      writeDetails(
        seriesWith(id).number,
        cleanedDetails(edits),
        Object.values(DETAIL_KEYS),
      );
      events.emit("library-changed", null);
      return null;
    },
    beginDetailEdit: (id) => {
      if (lastDetailEditorId >= MAX_DETAIL_EDIT_NUMBER) {
        throw failure(
          "detailSubmissionUnavailable",
          "that details submission is no longer available",
        );
      }
      const oldest = detailEditors.keys().next().value;
      if (detailEditors.size >= DETAIL_EDITOR_LIMIT && oldest !== undefined) {
        detailEditors.delete(oldest);
      }
      lastDetailEditorId += 1;
      detailEditors.set(lastDetailEditorId, { series: id });
      return lastDetailEditorId;
    },
    editSeriesDetailsUndoable: async (id, submission: DetailSubmission) => {
      await seriesReady();
      const { editor, revision, edits, fields, cover } = submission;
      const session = detailEditors.get(editor);
      const latest = session?.latest;
      const contents = detailSubmissionContents(submission);
      if (
        session?.series !== id ||
        !Number.isInteger(revision) ||
        revision < 1 ||
        revision > MAX_DETAIL_EDIT_NUMBER ||
        (latest !== undefined &&
          (revision < latest.revision ||
            (revision === latest.revision && contents !== latest.contents)))
      ) {
        throw failure(
          "detailSubmissionUnavailable",
          "that details submission is no longer available",
        );
      }
      if (latest !== undefined && revision === latest.revision) {
        return latest.receipt;
      }
      const series = seriesWith(id);
      if (booksOf(series).length === 0) {
        throw failure("seriesNotFound", "that series isn't in the library");
      }
      const picked = cover == null ? undefined : pickedCoverOf(series, cover);
      const before = detailEdits.get(series.number) ?? NO_DETAIL_EDITS;
      const undoCover =
        cover == null ? undefined : writeCover(series.number, picked);
      if (cover?.kind === "picture") {
        heldPicture = undefined;
      }
      const changed = writeDetails(
        series.number,
        cleanedDetails(edits),
        fields.map((field) => DETAIL_KEYS[field]),
      );
      if (changed.size === 0 && undoCover === undefined) {
        session.latest = { revision, contents, receipt: null };
        return null;
      }
      const receipt = keepUndo(() => {
        const present = locateSeries(id);
        const versions = detailVersions.get(series.number);
        if (
          present === undefined ||
          booksOf(present).length === 0 ||
          [...changed].some(([key, version]) => versions?.get(key) !== version)
        ) {
          return "unavailable";
        }
        if (undoCover !== undefined && !undoCover()) {
          return "unavailable";
        }
        writeDetails(series.number, before, changed.keys());
        events.emit("library-changed", null);
        return "restored";
      });
      session.latest = { revision, contents, receipt };
      events.emit("library-changed", null);
      return receipt;
    },
    labelSeries: async (series, changes) => {
      await libraryReady();
      const selected = [...new Set(series)];
      const sources = changes.tagSources;
      if (sources != null && selected.length !== 1) {
        throw failure("internal", "tag sources need one series");
      }
      const chosen = selected.map(seriesWith);
      const numbers = chosen.map(({ number }) => number);
      const [single] = chosen;
      const removed = new Set(
        changes.tagsRemoved.map(labelKey).filter(Boolean),
      );
      if (
        single !== undefined &&
        sources != null &&
        removed.size > 0 &&
        tagsChangedSince(single, sources, removed)
      ) {
        throw failure(
          "tagsChanged",
          "the series' tags changed since they were read",
        );
      }
      if (single !== undefined && sources != null) {
        const tags = metadataTagsOf(single);
        const retained = tags.filter((tag) => !removed.has(labelKey(tag)));
        if (retained.length !== tags.length) {
          const cleaned = cleanDetailTags(retained);
          if (cleaned.length < new Set(retained).size) {
            throw failure(
              "internal",
              "the remaining file tags cannot be distinguished",
            );
          }
          writeDetails(
            single.number,
            {
              ...(detailEdits.get(single.number) ?? NO_DETAIL_EDITS),
              tags: cleaned,
            },
            ["tags"],
          );
        }
      }
      for (const category of changes.categoriesRemoved) {
        const { added, removed } = categoryChangesOf(category);
        for (const number of numbers) {
          removed.add(number);
          added.delete(number);
        }
      }
      const created = changes.categoriesCreated.map((name) => {
        const category = {
          id: `created-${String(categoriesCreated.length)}`,
          name,
        };
        categoriesCreated.push(category);
        return category.id;
      });
      for (const category of [...changes.categoriesAdded, ...created]) {
        const { added, removed } = categoryChangesOf(category);
        for (const number of numbers) {
          added.add(number);
          removed.delete(number);
        }
      }
      const addedTags = changes.tagsAdded
        .map((tag) => tag.trim())
        .filter(Boolean);
      const personalNames = new Map<string, string>();
      if (addedTags.length > 0) {
        for (const { added } of tagChanges.values()) {
          for (const [name, tag] of added) {
            personalNames.set(name, tag);
          }
        }
      }
      for (const number of numbers) {
        for (const name of removed) {
          if (personalTagObservation(number, name) !== undefined) {
            setPersonalTag(number, name, false);
          }
        }
      }
      for (const tag of addedTags) {
        const name = labelKey(tag);
        const display = personalNames.get(name) ?? tag;
        personalNames.set(name, display);
        for (const number of numbers) {
          setPersonalTag(number, display, true);
        }
      }
      events.emit("library-changed", null);
      return null;
    },
    renameLibraryCategory: async (category, to) => {
      await libraryReady();
      return renameCategory(category, to);
    },
    renameLibraryCategoryUndoable: async (category, to) => {
      await libraryReady();
      const before = everyCategory().find(({ id }) => id === category);
      if (before === undefined) {
        return { kind: "gone" };
      }
      const renamed = renameCategory(category, to);
      const version = categoryNameVersions.get(category);
      return renamed.kind === "renamed"
        ? {
            kind: "renamed",
            undo: keepUndo(() => {
              if (categoryNameVersions.get(category) !== version) {
                return "unavailable";
              }
              const restored = renameCategory(category, before.name);
              return restored.kind === "renamed" ? "restored" : "nameTaken";
            }),
          }
        : renamed;
    },
    removeLibraryCategory: async (category) => {
      await libraryReady();
      changeCategoryName(category);
      categoriesDeleted.add(category);
      categoryChanges.delete(category);
      events.emit("library-changed", null);
      return null;
    },
    libraryTabs: () => [...libraryTabs],
    setLibraryTabs: (tabs) => {
      libraryTabs = tabs;
      return null;
    },
    libraryTags: async () => {
      await libraryReady();
      const counts = new Map<string, number>();
      for (const series of shownLibrary()) {
        for (const tag of tagsOf(series)) {
          counts.set(tag, (counts.get(tag) ?? 0) + 1);
        }
      }
      return [...counts].map(([name, seriesCount]) => ({ name, seriesCount }));
    },
    renameLibraryTag: async (tag, to) => {
      await libraryReady();
      moveTag(tag, to);
      return null;
    },
    renameLibraryTagUndoable: async (tag, to) => {
      await libraryReady();
      const carrying = holdersOf(tag);
      if (carrying.length === 0 || tag === to) {
        return null;
      }
      if (labelKey(tag) === labelKey(to) || holdersOf(to).length === 0) {
        moveTag(tag, to);
        const renamed = tagNameVersions.get(to);
        return keepUndo(() => {
          if (tagNameVersions.get(to) !== renamed) {
            return "unavailable";
          }
          if (holdersOf(tag).length > 0) {
            return "nameTaken";
          }
          moveTag(to, tag);
          return "restored";
        });
      }

      changeTagName(tag);
      const targetVersion = tagNameVersions.get(to);
      const sourceName = labelKey(tag);
      const sourceIdentity = personalTagIds.get(sourceName);
      const merged = carrying.map((series) => ({
        number: series.number,
        original: setManagedTag(series.number, tag, false),
        added: tagsOf(series).includes(to)
          ? undefined
          : setManagedTag(series.number, to, true),
      }));
      personalTagIds.delete(sourceName);
      events.emit("library-changed", null);
      return keepUndo(() => {
        if (
          tagNameVersions.get(to) !== targetVersion ||
          merged.some(({ number, original, added }) => {
            const { versions } = tagChangesOf(number);
            return (
              versions.get(labelKey(tag)) !== original ||
              (added !== undefined && versions.get(labelKey(to)) !== added)
            );
          })
        ) {
          return "unavailable";
        }
        if (holdersOf(tag).length > 0) {
          return "nameTaken";
        }
        changeTagName(tag);
        if (sourceIdentity !== undefined) {
          personalTagIds.set(sourceName, sourceIdentity);
        }
        for (const { number, added } of merged) {
          setManagedTag(number, tag, true);
          if (added !== undefined) {
            setManagedTag(number, to, false);
          }
        }
        events.emit("library-changed", null);
        return "restored";
      });
    },
    removeLibraryTag: async (tag) => {
      await libraryReady();
      const carrying = holdersOf(tag);
      if (carrying.length === 0) {
        return null;
      }
      changeTagName(tag);
      for (const series of carrying) {
        setManagedTag(series.number, tag, false);
      }
      personalTagIds.delete(labelKey(tag));
      events.emit("library-changed", null);
      return carrying.map((series) => sampleSeriesId(series.number));
    },
    libraryFilterChoices: async () => {
      await libraryReady();
      const spellings = new Map<string, Set<string>>();
      for (const series of shownLibrary()) {
        const personal = tagChanges.get(series.number)?.added.values() ?? [];
        for (const tag of [...visibleMetadataTagsOf(series), ...personal]) {
          const name = labelKey(tag);
          const group = spellings.get(name) ?? new Set<string>();
          group.add(tag);
          spellings.set(name, group);
        }
      }
      const tags: string[] = [];
      const aliases = new Map<string, string>();
      for (const group of spellings.values()) {
        const [preferred, ...others] = [...group].toSorted(compareTagSpellings);
        if (preferred !== undefined) {
          tags.push(preferred);
          for (const alias of others) {
            aliases.set(alias, preferred);
          }
        }
      }
      return {
        formats: FORMATS.filter((format) =>
          shownLibrary().some((series) => formatOf(series) === format),
        ),
        languages: [
          ...new Set(
            shownLibrary()
              .toSorted((one, other) => one.number - other.number)
              .flatMap((series) => languageOf(series) ?? []),
          ),
        ],
        tags,
        ...(aliases.size > 0
          ? { tagAliases: Object.fromEntries(aliases) }
          : {}),
        ratesAdult: !hidesAdult() && library.length > 0,
        keepsBookmarks: library.length > 0,
        smart: library.some(hasDownloads)
          ? ["quickReads", "forgotten", "duplicates", "readyToCleanUp"]
          : library.length > 0
            ? ["quickReads", "forgotten", "duplicates"]
            : [],
      };
    },
    categorySeries: async (category, after, chosen) => {
      await libraryReady();
      const page = pageOf(
        sorted(chosen).filter(categoryHolds(category)),
        after,
      );
      return { series: page.items.map(wireSeries), next: page.next };
    },
    categorySeriesCount: async (category, filter) => {
      await libraryCounted();
      const holds = categoryHolds(category);
      return library.filter(
        (series) => passes(series, filter, facts) && holds(series),
      ).length;
    },
    categorylessSeries: async (after, chosen) => {
      await libraryReady();
      const page = pageOf(sorted(chosen).filter(inNoCategory()), after);
      return { series: page.items.map(wireSeries), next: page.next };
    },
    categorylessSeriesCount: async (filter) => {
      await libraryCounted();
      const isInNone = inNoCategory();
      return library.filter(
        (series) => passes(series, filter, facts) && isInNone(series),
      ).length;
    },
    folderSeries: async (folder, after, chosen) => {
      await libraryReady();
      const page = pageOf(
        sorted(chosen).filter((series) => holdsInFolder(folder, series)),
        after,
      );
      return { series: page.items.map(wireSeries), next: page.next };
    },
    folderSeriesCount: async (folder, filter) => {
      await libraryCounted();
      const declared = linkedFolders.find(
        ({ id }) => id === folder,
      )?.seriesCount;
      return (
        declared ??
        library.filter(
          (series) =>
            holdsInFolder(folder, series) && passes(series, filter, facts),
        ).length
      );
    },
    folderGroups: async (after) => {
      await libraryReady();
      const groups = (
        hasOwnFolders
          ? linkedFolders.map(({ id, name }) => ({
              id,
              folder: id,
              folderName: name,
              path: [],
            }))
          : FOLDER_GROUPS.map(({ id, path }) => ({
              id,
              folder: LIBRARY_FOLDER_ID,
              folderName: content.libraryFolder.name,
              path: [...path],
            }))
      )
        .map((group) => ({
          ...group,
          seriesCount: seriesInGroup(group.id).length,
        }))
        .filter(({ seriesCount }) => seriesCount > 0);
      const page = pageOf(groups, after);
      return { groups: page.items, next: page.next };
    },
    folderGroupSeries: async (group, after, chosen) => {
      await libraryReady();
      const inGroup = new Set(seriesInGroup(group));
      const page = pageOf(
        sorted(chosen).filter((series) => inGroup.has(series)),
        after,
      );
      return { series: page.items.map(wireSeries), next: page.next };
    },
    folderGroupSeriesCount: async (group, filter) => {
      await libraryCounted();
      return seriesInGroup(group).filter((series) =>
        passes(series, filter, facts),
      ).length;
    },
    libraryWriters: async (after) => {
      await libraryReady();
      const page = pageOf(writerNames(), after);
      return {
        writers: page.items.map((name) => ({
          name,
          seriesCount: seriesWrittenBy(name).length,
        })),
        next: page.next,
      };
    },
    writerSeries: async (writer, after, chosen) => {
      await libraryReady();
      const written = new Set(seriesWrittenBy(writer));
      const page = pageOf(
        sorted(chosen).filter((series) => written.has(series)),
        after,
      );
      return { series: page.items.map(wireSeries), next: page.next };
    },
    writerSeriesCount: async (writer, filter) => {
      await libraryCounted();
      return seriesWrittenBy(writer).filter((series) =>
        passes(series, filter, facts),
      ).length;
    },
    writerSeriesCounts: async (writers, filter) => {
      await libraryCounted();
      return writers.map(
        (writer) =>
          seriesWrittenBy(writer).filter((series) =>
            passes(series, filter, facts),
          ).length,
      );
    },
    folderSeriesCounts: async (folders, filter) => {
      await libraryCounted();
      return folders.map(
        (folder) =>
          library.filter(
            (series) =>
              holdsInFolder(folder, series) && passes(series, filter, facts),
          ).length,
      );
    },
    writerlessSeries: async (after, chosen) => {
      await libraryReady();
      const unnamed = new Set(seriesNamingNoWriter());
      const page = pageOf(
        sorted(chosen).filter((series) => unnamed.has(series)),
        after,
      );
      return { series: page.items.map(wireSeries), next: page.next };
    },
    writerlessSeriesCount: async (filter) => {
      await libraryCounted();
      return seriesNamingNoWriter().filter((series) =>
        passes(series, filter, facts),
      ).length;
    },
    librarySearch: async (after, search, detail) => {
      await libraryReady();
      const text = search.text.trim().toLocaleLowerCase();
      const finds = detail === "reasons" ? namesMatching : isNamedBy;
      const found = sorted({
        ...listing,
        filter: { ...search.filter, formats: [] },
      }).filter(
        (series) =>
          holdsFormats(search.filter.formats, series) && finds(series, text),
      );
      const page = pageOf(found, after);
      return {
        series: page.items.map((series) => ({
          series: wireSeries(series),
          matched:
            detail === "reasons" ? (fieldsMatching(series, text) ?? []) : [],
          place: detail === "reasons" ? readingPlaceOf(series) : null,
        })),
        next: page.next,
      };
    },
    librarySpellingSuggestion: async (search, listedTitles) => {
      await libraryReady();
      const typed = search.text
        .trim()
        .toLocaleLowerCase()
        .split(/\s+/u)
        .join(" ");
      if (isTooShortToSuggest(typed)) {
        return null;
      }
      const listed = shownLibrary().filter(hasBooksToFind);
      const filtered = listed.filter((series) =>
        passesTextSearch(series, search.filter),
      );
      const holdsChapter = (series: SampleSeries, words: string) =>
        booksOf(series).some(
          (book) => titleHolding(book, phrasesOf(words) ?? []) !== undefined,
        );
      if (
        listed.some(
          (series) =>
            namesMatching(series, typed) || holdsChapter(series, typed),
        )
      ) {
        return null;
      }
      const seriesWords = closestTitle(
        typed,
        listed.map((series) => ({ title: titleOf(series), chapterOf: null })),
      );
      if (
        seriesWords !== null &&
        filtered.some((series) => namesMatching(series, seriesWords.text))
      ) {
        return seriesWords;
      }
      if (listedTitles === "series") {
        return null;
      }
      const chapterWords = closestTitle(
        typed,
        listed.flatMap((series) =>
          booksOf(series)
            .flatMap(titlesOf)
            .map((title) => ({
              title,
              chapterOf: screenshotMode ? null : titleOf(series),
            })),
        ),
      );
      return chapterWords !== null &&
        filtered.some((series) => holdsChapter(series, chapterWords.text))
        ? chapterWords
        : null;
    },
    librarySearchChapters: async (search, after) => {
      await libraryReady();
      const phrases = phrasesOf(search.text.toLocaleLowerCase());
      if (phrases === null) {
        return { hits: [], next: null, count: 0 };
      }
      const found = shownLibrary()
        .filter((series) => passesTextSearch(series, search.filter))
        .flatMap((series) =>
          booksOf(series).flatMap((book, index) => {
            const title = titleHolding(book, phrases);
            return title === undefined
              ? []
              : [chapterHit(series, book, index, title)];
          }),
        );
      const page = pageOf(found, after, CHAPTERS_PER_PAGE);
      return { hits: page.items, next: page.next, count: found.length };
    },
    librarySearchCount: async (search) => {
      await libraryReady();
      const text = search.text.trim().toLocaleLowerCase();
      return library.filter(
        (series) =>
          passesTextSearch(series, search.filter) &&
          namesMatching(series, text),
      ).length;
    },
    seriesOverview: async (id) => {
      await seriesReady();
      const series = seriesWith(id);
      const edits = detailEdits.get(series.number);
      const readNumberings = booksOf(series).map((book) => ({
        numbering: bookNumberingOf(book),
        isRead: isRead(book),
      }));
      const numberings = readNumberings.map(({ numbering }) => numbering);
      const numbering = numberingSummary(numberings);
      return {
        id,
        localNumber: series.number,
        title: titleOf(series),
        year: yearOf(series),
        detailSources: {
          title: edits?.title == null ? "folderName" : "edited",
          year: "files",
          creators:
            edits?.people == null
              ? series.creators.length === 0
                ? null
                : "files"
              : "edited",
          volumes: numbering.volumes.ranges.length === 0 ? null : "fileName",
          chapters:
            numbering.looseChapters.ranges.length === 0 ? null : "fileName",
          format: "files",
        },
        sections: sectionsOf(readNumberings),
        volumesRead: volumesReadOf(readNumberings),
        missingVolumes: missingVolumes(numberings),
        numbering,
        lastVolume: lastVolume(numberings),
        bookCount: booksOf(series).length,
        readCount: booksOf(series).filter(isRead).length,
        bookmarkCount: booksOf(series).filter((book) => book.isBookmarked)
          .length,
        connection: connectionOf(series),
        hasChosenCover: chosenCovers.has(series.number),
        cover: shownCoverOf(series),
        folder: folderOf(series)?.name ?? content.libraryFolder.name,
        folderPath: [series.title],
        upNext: booksOf(series).length === 0 ? null : upNextOf(series),
        format: series.format,
        creators: peopleOf(series).map((creator) => ({
          ...creator,
          seriesCount: seriesBy(creator.name).length,
        })),
        summary: edits?.summary ?? series.summary ?? null,
        tags: [...tagsOf(series)],
        secondsLeft: secondsLeftIn(series),
        related: series.related
          .filter(
            ({ number }) => !isHiddenAdult(seriesWith(sampleSeriesId(number))),
          )
          .map(({ number, reason }) => {
            const other = seriesWith(sampleSeriesId(number));
            return {
              id: sampleSeriesId(number),
              localNumber: number,
              title: titleOf(other),
              cover: shownCoverOf(other) ?? coverOf(other),
              bookCount: other.books.length,
              readCount: other.books.filter(isRead).length,
              reason,
              isAdult: isAdult(other),
            };
          }),
      };
    },
    seriesBooks: async (id, chosen, after) => {
      await seriesReady();
      const series = locateSeries(id);
      if (series === undefined) {
        return { books: [], next: null };
      }
      const books = booksOf(series)
        .map((_, index) => wireBook(series, index))
        .filter(
          (book) =>
            isShownBy(chosen.shown, book) &&
            isListedIn(chosen.section, book) &&
            isFiledInVolume(chosen.volume, book),
        );
      const ordered =
        chosen.direction === "ascending" ? books : books.toReversed();
      const page = pageOf(ordered, after);
      return { books: page.items, next: page.next };
    },
    seriesVolume: async (id, volume) => {
      await seriesReady();
      const series = seriesWith(id);
      const chapters = booksOf(series)
        .map((_, index) => wireBook(series, index))
        .filter((book) => isFiledInVolume(volume, book));
      const [first] = chapters;
      if (first === undefined) {
        return null;
      }
      return {
        volume,
        folder: `Volume ${String(volume).padStart(2, "0")}`,
        cover: first.cover,
        bookCount: chapters.length,
        readCount: chapters.filter((book) => book.reading.state === "read")
          .length,
        pageCount: pageCountOf(chapters),
        firstPosition: first.position,
        upNext:
          chapters.find((book) => book.reading.state === "started") ??
          chapters.find((book) => book.reading.state !== "read") ??
          null,
      };
    },
    seriesChapterVolumes: async (id) => {
      await seriesReady();
      const series = seriesWith(id);
      return chapterVolumesOf(
        booksOf(series).map((_, index) => wireBook(series, index)),
      );
    },
    creatorSeries: (creator) =>
      seriesBy(creator).map((series) => ({
        id: sampleSeriesId(series.number),
        localNumber: series.number,
        title: titleOf(series),
        cover: shownCoverOf(series) ?? coverOf(series),
        roles:
          peopleOf(series).find(({ name }) => name === creator)?.roles ?? [],
      })),
    fileToOpen: () => null,
    queueDocumentToOpen: () => {
      throw failure(
        "bookUnreadable",
        "the sample library opens no documents from outside it",
      );
    },
    inspectDrop: (paths) => {
      const names = paths.map((path) => path.split(/[\\/]/u).at(-1) ?? path);
      const usable = names.filter(
        (name) => /\.(?:cbz|cb7)$/iu.test(name) || !name.includes("."),
      );
      return {
        first: usable[0] ?? null,
        more: Math.max(usable.length - 1, 0),
        totalKilobytes:
          names.filter((name) => /\.(?:cbz|cb7)$/iu.test(name)).length *
          SAMPLE_BOOK_KILOBYTES,
        refused: names
          .filter((name) => !usable.includes(name))
          .map((name) => ({
            name,
            reason: /\.(?:cbr|cbt)$/iu.test(name)
              ? ("typeNotReadYet" as const)
              : ("notAComic" as const),
          })),
      };
    },
    dropFiles: (_paths, mode) =>
      mode === "readNow"
        ? { kind: "reading", book: sampleBookId(1, 1), isInLibrary: false }
        : mode === "add"
          ? { kind: "added", folders: [] }
          : { kind: "copied", files: countUnlessHidingAdult(1) },
    markBooks: (books, mark) => {
      for (const id of books) {
        markBook(id, mark);
      }
      events.emit("library-changed", null);
      return null;
    },
    markBooksUndoable,
    undoLibraryChange: (id) => {
      const entry = undo.get(id);
      if (entry === undefined) {
        return "unavailable";
      }
      const restored =
        entry.kind === "change"
          ? entry.restore()
          : undoAddition(entry.restore).length > 0
            ? "restored"
            : "unavailable";
      if (restored === "restored") {
        undo.set(id, { kind: "change", restore: () => "restored" });
      } else if (restored === "unavailable") {
        undo.delete(id);
      }
      return restored;
    },
    dismissLibraryUndo: (id) => {
      undo.delete(id);
      return null;
    },
    markSeriesRead: (series) =>
      markBooksUndoable(
        series.flatMap((id) => {
          const chosen = seriesWith(id);
          return chosen.books.map((_, index) => bookIdIn(chosen, index));
        }),
        "read",
      ),
    orientScreen: () => null,
    screenOrientationSupported: () => false,
    changeFullScreen: (change) => {
      isFullScreen = change === "toggle" ? !isFullScreen : false;
      return isFullScreen;
    },
    readyBook: () => true,
    listBookFolder: () => null,
    dropReadyBook: () => undefined,
    openBook: (id) => {
      const { series, index } = bookWith(id);
      const book = series.books[index];
      if (
        !isConnected(series) ||
        (book !== undefined && isBookAway(series, book))
      ) {
        throw failure("bookNotConnected", "the book's folder isn't there");
      }
      if (book === undefined || book.file === "missing") {
        throw failure("bookUnreadable", "the book's file is missing");
      }
      if (book.file === "unsupported") {
        throw failure(
          "bookTypeUnsupported",
          "the book's file is of a type this version can't read yet",
        );
      }
      if (scenario.reader === "open-fails") {
        throw failure("bookUnreadable", "the book's file couldn't be read");
      }
      const slot = slotOf(series, index);
      const startPage =
        book.reading.state === "started" ? book.reading.page - 1 : 0;
      const isDamaged = book.file === "damaged";
      const readablePages = isDamaged
        ? book.pageCount - DAMAGED_PAGES_LOST
        : book.pageCount;
      const pages = Array.from({ length: readablePages }, (_, page) => {
        const kind = series.isStrip
          ? "strips"
          : scenario.reader === "spreads"
            ? "spreads"
            : "pages";
        const named = `${String(series.number)}-${String(series.art)}-${String(slot)}-${String(page + 1)}`;
        const fault = page === startPage ? scenario.reader : "fine";
        const path =
          fault === "page-held"
            ? `${kind}/${HELD_PAGE_PREFIX}${named}`
            : fault === "page-fails"
              ? `${kind}/${FAILING_PAGE_PREFIX}${named}`
              : `${kind}/${named}`;
        return {
          path,
          thumbnail: `thumbnails/${kind}/${named}`,
          size: series.isStrip
            ? { width: STRIP_WIDTH, height: STRIP_HEIGHT }
            : {
                width: kind === "spreads" ? 2 * PAGE_WIDTH : PAGE_WIDTH,
                height: PAGE_HEIGHT,
              },
        };
      });
      panelPreview = undefined;
      panelPreviewId++;
      openPanelBook = id;
      openingGeneration++;
      openPageSizes = new Map(pages.map(({ path, size }) => [path, size]));
      return {
        id,
        generation: openingGeneration,
        title: book.title,
        series: sampleSeriesId(series.number),
        seriesNumber: series.number,
        seriesTitle: titleOf(series),
        pages,
        startPage,
        reading: wireReading(book.reading),
        ...kindAndNumbersOf(book),
        position: index + 1,
        previous: neighbour(series, index - 1),
        next: neighbour(series, index + 1),
        readingDirection: series.readingDirection,
        damage: isDamaged
          ? { promisedPages: book.pageCount, cause: "archiveEndsEarly" }
          : null,
        bookmarkedPages: bookmarks.pages(id),
        secondsPerPage: SAMPLE_LEARNED_SECONDS_PER_PAGE,
        isInLibrary: true,
      };
    },
    pagePanels: ({ path, direction }) => {
      const size = openPageSizes.get(path);
      if (size === undefined) {
        return null;
      }
      return scenario.reader === "panels"
        ? { kind: "panels", size, panels: panelsRead(direction) }
        : { kind: "wholePage", size };
    },
    pageCameTooLate: () => false,
    panelExportCapabilities: () => ({ save: true, share: sharesPanels }),
    previewPanelExport: async (request) => {
      panelPreview = undefined;
      const id = ++panelPreviewId;
      const isCurrent = () =>
        !screenshotMode &&
        request.generation === openingGeneration &&
        panelPreviewId === id;
      const size = openPageSizes.get(request.path);
      if (!isCurrent() || size === undefined) {
        return { kind: "expired" };
      }
      const pngBase64 = await samplePanelPng(request, size);
      if (pngBase64 === null || !isCurrent()) {
        return { kind: "expired" };
      }
      const token = `sample-panel-${String(id)}`;
      panelPreview = {
        token,
        pngBase64,
        expires: Date.now() + PANEL_PREVIEW_LIFETIME_MS,
      };
      return { kind: "ready", token, pngBase64 };
    },
    discardPanelExport: (token) => {
      if (panelPreview?.token === token) {
        panelPreview = undefined;
      }
    },
    savePanelExport: (token) => {
      if (!currentPanel(token) || panelPreview === undefined) {
        return "expired";
      }
      const link = document.createElement("a");
      link.href = `data:image/png;base64,${panelPreview.pngBase64}`;
      link.download = "Omnileaf panel.png";
      link.click();
      panelPreview = undefined;
      return "saved";
    },
    sharePanelExport: (token) => {
      if (!sharesPanels) {
        return "unavailable";
      }
      if (!currentPanel(token)) {
        return "expired";
      }
      panelPreview = undefined;
      return "shared";
    },
    bookPlace: placeOf,
    bookFile: (id) => {
      const place = placeOf(id);
      if (place === null) {
        return null;
      }
      const fileType = fileTypeOf(id);
      return { name: `${place.title}.${fileType}`, fileType };
    },
    hideFilesLike: (id) => {
      const fileType = fileTypeOf(id);
      hide(fileType);
      return fileType;
    },
    hideFileType: (fileType) => {
      hide(fileType);
      return null;
    },
    showFileType: (fileType) => {
      hiddenTypes.delete(fileType);
      return null;
    },
    hiddenFileTypes: () => [...hiddenTypes].toSorted(),
    bookmarkPages: (id, pages, isBookmarked) => {
      bookmarks.setPages(id, pages, isBookmarked);
      if (pages.length > 0) {
        events.emit("library-changed", null);
      }
      return null;
    },
    clearBookmarks: (ids) => {
      const cleared = bookmarks.gather(ids);
      for (const { book, pages } of cleared) {
        bookmarks.setPages(book, pages, false);
      }
      if (cleared.length > 0) {
        events.emit("library-changed", null);
      }
      return cleared;
    },
    bookmarkNote: (book, page) => {
      validateBookmarkPage(page);
      if (screenshotMode) {
        throw failure(
          "bookmarkNotesUnavailable",
          "bookmark notes are hidden in Screenshot mode",
        );
      }
      return bookmarks.note(book, page);
    },
    setBookmarkNote: (book, page, text) => {
      validateBookmarkPage(page);
      if (screenshotMode) {
        throw failure(
          "bookmarkNotesUnavailable",
          "bookmark notes are hidden in Screenshot mode",
        );
      }
      if (bookmarks.setNote(book, page, text)) {
        events.emit("library-changed", null);
      }
      return null;
    },
    addBookmarksUndoable: (targets) => {
      const { added, restore } = bookmarks.add(targets);
      if (restore === null) {
        return { added, undo: null };
      }
      events.emit("library-changed", null);
      return {
        added,
        undo: keepReceipt({ kind: "bookmarkAddition", restore }),
      };
    },
    undoBookmarkAddition: (id) => {
      const entry = undo.get(id);
      if (entry?.kind !== "bookmarkAddition") {
        return { removed: [] };
      }
      undo.delete(id);
      return { removed: undoAddition(entry.restore) };
    },
    removeBookmarksUndoable: (book, pages) => {
      const { cleared, restore } = bookmarks.remove([{ book, pages }]);
      return { cleared, undo: keepBookmarkUndo(restore) };
    },
    clearBookmarksUndoable: (ids) => {
      const { cleared, restore } = bookmarks.remove(bookmarks.gather(ids));
      return { cleared, undo: keepBookmarkUndo(restore) };
    },
    croppedPagePaths: (paths) => paths,
    readingRestored: (id, page, _utcOffset, arrival) => {
      const book = sampleBookOf(id);
      keepReading(id, progress.restored(id, page, arrival, book));
      return null;
    },
    pageShown: (id, page) => {
      keepReading(id, progress.shown(id, page, sampleBookOf(id).pageCount));
      return null;
    },
    turnedPastEnd: (id) => {
      keepReading(id, progress.turnedPastEnd(id, sampleBookOf(id).pageCount));
      return null;
    },
    closeBook: (id, generation) => {
      if (
        generation !== 0 &&
        (openPanelBook !== id || openingGeneration !== generation)
      ) {
        return null;
      }
      if (openPanelBook === id) {
        panelPreview = undefined;
        panelPreviewId++;
        openPanelBook = undefined;
        openPageSizes.clear();
      }
      progress.closed(id);
      return null;
    },
    readingHistory: async (after, of) => {
      await libraryReady();
      const page = pageOf(
        of.kind === "books" ? booksRead(of) : historyEntries(),
        after,
      );
      return { entries: page.items, next: page.next };
    },
    removeFromHistory: (book) => {
      const mark = hiddenFromHistory.get(book) ?? null;
      hiddenFromHistory.set(book, Date.now());
      return mark;
    },
    restoreToHistory: (book, mark) => {
      if (mark === null) {
        hiddenFromHistory.delete(book);
      } else {
        hiddenFromHistory.set(book, mark);
      }
      return null;
    },
    clearHistory: () => {
      const mark = historyClearedAt;
      historyClearedAt = Date.now();
      return mark;
    },
    restoreHistory: (mark) => {
      historyClearedAt = mark;
      return null;
    },
    readingWeek: () => ({
      readSeconds: historyEntries().length * SESSION_SECONDS,
      booksOpened: historyEntries().length,
      booksFinished: 0,
      daysInARow: 1,
    }),
    readingTimeBetween: () => historyEntries().length * SESSION_SECONDS,
    bookReadTime: () => SESSION_SECONDS,
    readingSummary: (id) => {
      const { series, index } = bookWith(id);
      const book = series.books[index];
      if (
        book === undefined ||
        book.reading.state === "notStarted" ||
        isHiddenAdult(series)
      ) {
        return null;
      }
      return {
        readSeconds: Math.round(
          book.pageCount * SAMPLE_SUMMARY_SECONDS_PER_PAGE,
        ),
        pageCount: book.pageCount,
        secondsPerPage: Math.ceil(SAMPLE_SUMMARY_SECONDS_PER_PAGE),
      };
    },
    bookSessions: (id) =>
      isHiddenAdult(bookWith(id).series)
        ? null
        : {
            sessions: 1,
            readSeconds: SESSION_SECONDS,
            firstDay: Math.floor(NEWEST_ADDED_MS / DAY_MS),
            lastDay: Math.floor(NEWEST_ADDED_MS / DAY_MS),
          },
    historySeries: () =>
      shownLibrary()
        .filter((series) => series.books.some(isStarted))
        .map((series) => ({
          id: sampleSeriesId(series.number),
          title: titleOf(series),
        })),
    libraryListing: () => listing,
    setLibraryListing: (chosen) => {
      listing = chosen;
      return null;
    },
    libraryAdultContent: () => adultContent,
    setLibraryAdultContent: (chosen) => {
      const changed =
        chosen.treatment !== adultContent.treatment ||
        chosen.countsAgeRatings !== adultContent.countsAgeRatings;
      const hidBefore = hidesAdult();
      adultContent = chosen;
      events.emit("folder-count-visibility-changed", null);
      if (changed) {
        events.emit("library-changed", null);
      }
      if (hidesAdult() !== hidBefore) {
        void scans.retell().then(() => {
          events.emit("folder-scans-replaced", scans.list());
        });
      }
      return null;
    },
    libraryView: () => view,
    setLibraryView: (chosen) => {
      view = chosen;
      return null;
    },
    removeLibraryFolder: () => null,
    cancelLibraryFolderImport: (scan) => scans.cancelImport(scan),
    previewRemoval: (targets) => {
      const books = distinctBooksOf(targets).size;
      return {
        books,
        files: books,
        folders: books > 0 ? SAMPLE_FOLDERS_HOLDING_BOOKS : 0,
      };
    },
    removeFromLibrary: (targets, deleteFiles) => {
      const doomed = distinctBooksOf(targets);
      const heldSeries = new Set(
        targets.flatMap((target) =>
          target.kind === "series" && booksOfTarget(target).length > 0
            ? [target.id]
            : [],
        ),
      );
      const files = [...doomed.values()].flatMap(
        ({ id, series, index }, at) => {
          const book = series.books[index];
          return deleteFiles && book !== undefined
            ? [
                {
                  book: id,
                  name: `${book.title}.${fileTypeOfBook(book)}`,
                  outcome: outcomeOfFile(scenario, book, at),
                },
              ]
            : [];
        },
      );
      for (const { id, series, index } of doomed.values()) {
        const book = series.books[index];
        if (book !== undefined) {
          removedBooks.set(id, { series, book, slot: slotOf(series, index) });
        }
      }
      const ids = new Set(doomed.keys());
      const affected = new Set(
        [...doomed.values()].map(({ series }) => series),
      );
      for (const series of affected) {
        dropBooks(ids, series);
      }
      if (doomed.size > 0) {
        events.emit("library-changed", null);
        events.emit("folder-count-visibility-changed", null);
      }
      return {
        removedSeries: heldSeries.size,
        removedBooks: doomed.size,
        files,
      };
    },
    libraryFolderBookCount: (id) =>
      linkedFolders.find((folder) => folder.id === id)?.books ??
      bookCount(library),
    libraryFolderVisibleBookCount: (id) =>
      linkedFolders.find((folder) => folder.id === id)?.books ??
      bookCount(
        library.filter((series) => {
          const folder = isEmptied(series)
            ? content.troubledFolders.empty.id
            : scenario.missing !== "none" && missingSeries.has(series.number)
              ? MISSING_FOLDER_ID
              : (folderOf(series)?.id ?? LIBRARY_FOLDER_ID);
          return folder === id && !isHiddenAdult(series);
        }),
      ),
    rescanLibraryFolder: (id, kept) =>
      scenario.homeRead === "counting" && id === HOME_FOLDER_ID
        ? scans.rescan(id, kept, async (report) => {
            await report({
              stage: "finding",
              found: content.troubledFolders.counting.found,
            });
            return NEVER;
          })
        : scans.rescan(id, kept, () =>
            Promise.resolve({
              id,
              name:
                id === MISSING_FOLDER_ID && scenario.missing !== "none"
                  ? MISSING_FOLDERS[scenario.missing].name
                  : content.libraryFolder.name,
              outcome: {
                kind: "rescanned",
                ...(scenario.rescan === "changes"
                  ? RESCAN_CHANGES
                  : { added: 0, updated: 0, moved: 0, removed: 0 }),
                unreadableBooks: 0,
                unsupportedBooks:
                  scenario.skipped === "types" ? SKIPPED_FILES : 0,
                unreadableFolders: 0,
              },
              ...(scenario.skipped === "types"
                ? { skippedTypes: skippedTypes() }
                : {}),
            }),
          ),
    rescanLibraryFolders: () => [],
    libraryFolderScans:
      troubledScans === undefined
        ? scans.list
        : async () => {
            await troubledScans;
            return scans.list();
          },
    forgetFolderScans: scans.forget,
    removeBooksOfEmptiedFolder: () => ({ kind: "kept" }),
    foundLibrary: () =>
      scenario.home === "library"
        ? {
            series: countUnlessHidingAdult(library.length),
            books: countUnlessHidingAdult(bookCount(library)),
            lastBackupAtMs: LAST_BACKUP_MS,
          }
        : null,
    chooseHomeFolder: () => {
      if (scenario.platform !== "android") {
        return null;
      }
      switch (scenario.homePick) {
        case "cancel":
          return null;
        case "unreadable":
          throw failure(
            "folderUnreadable",
            "the sample library can't list the folder picked",
          );
        case "current":
        case "empty":
          return {
            location: pickedHome,
            choice: { kind: scenario.homePick },
          };
        default:
          return assertNever(scenario.homePick);
      }
    },
    useFoundLibrary: () => null,
    moveHomeFolder: () => {
      if (scenario.platform !== "android") {
        return { kind: "restarting" };
      }
      homeLocation = pickedHome;
      return { kind: "moved", folder: HOME_FOLDER_ID };
    },
    firstLaunchFinished: () => hasFinishedFirstLaunch,
    finishFirstLaunch: () => {
      hasFinishedFirstLaunch = true;
      return null;
    },
    setAppLanguage: () => null,
    setScheduledRescans: () => undefined,
    setBookOpen: () => undefined,
    setLearnsReadingSpeed: () => undefined,
    setScreenshotMode: (on) => {
      if (screenshotMode !== on) {
        const hidBefore = hidesAdult();
        screenshotMode = on;
        if (on) {
          panelPreview = undefined;
          panelPreviewId++;
        }
        events.emit("library-changed", null);
        if (hidesAdult() !== hidBefore) {
          void scans.retell().then(() => {
            events.emit("folder-scans-replaced", scans.list());
          });
        }
      }
      return undefined;
    },
    getScreenshotMode: () => screenshotMode,
    standInNumbers: (asked) => {
      numberTheLibrary();
      return asked.map(({ kind, names }) => {
        sampleStandIns.number(kind, names);
        return { kind, numbers: sampleStandIns.numbersOf(kind, names) };
      });
    },
    copyVersionDetails: () => null,
    openProjectLink: () => null,
    problemReport: () => ({
      code: SAMPLE_REPORT_CODE,
      version: "0.1.0",
      device: scenario.platform === "android" ? SAMPLE_PHONE : null,
      system: SAMPLE_SYSTEMS[scenario.platform],
      log: [
        ...(content.reportLog ??
          sampleLog(
            numberOf("folder", content.libraryFolder.name),
            numberOf("series", sampleSeriesId(LOGGED_SERIES)),
          )),
      ],
    }),
    shownProblemReport: () => null,
    copyProblemReport: () => null,
    sendProblemReport: () => ({
      code: SAMPLE_REPORT_CODE,
      statusKey: SAMPLE_STATUS_KEY,
    }),
    problemReportStatuses: (reports) =>
      reports.map(({ code }) => ({ code, review: { kind: "received" } })),
    copyProblemReportCode: () => null,
    openProblemReportIssue: () => null,
    captureProblemReportScreenshot: async (id) => {
      if (!capturesStandIn) {
        throw new CommandFailure({
          code: "internal",
          message: "report screenshots need the Android app",
        });
      }
      if (!screenshotMode) {
        throw new CommandFailure({
          code: "internal",
          message: "report screenshot is unavailable",
        });
      }
      if (!REPORT_FRAME_ID.test(id)) {
        throw new CommandFailure({
          code: "internal",
          message: "invalid report screenshot frame",
        });
      }
      const png = await standInScreenshot();
      keptScreenshots.push(id);
      keptScreenshots.splice(0, keptScreenshots.length - KEPT_SCREENSHOTS);
      return png;
    },
    discardProblemReportScreenshot: (id) => {
      const kept = keptScreenshots.indexOf(id);
      if (kept !== -1) {
        keptScreenshots.splice(kept, 1);
      }
      return null;
    },
    saveProblemReportWithScreenshot: (_at, id) => {
      if (!capturesStandIn) {
        throw new CommandFailure({
          code: "reportNotSaved",
          message: "no saved screenshot is available",
        });
      }
      if (!keptScreenshots.includes(id)) {
        throw new CommandFailure({
          code: "reportNotSaved",
          message: "the report screenshot is no longer available",
        });
      }
      return {
        place: { kind: "folder", folder: SAMPLE_DOWNLOADS.android },
        file: `${SAVED_REPORT}.zip`,
      };
    },
    saveProblemReport: () => ({
      place:
        scenario.platform === "ios"
          ? { kind: "appFiles" }
          : { kind: "folder", folder: SAMPLE_DOWNLOADS[scenario.platform] },
      file: `${SAVED_REPORT}.txt`,
    }),
    showSavedProblemReport: () => null,
    offerSavedCrashReport: () => null,
    offerInterfaceErrorReport: (error) => ({
      details: error.message,
      origin: "interface",
    }),
    sendCrashReport: () => null,
    copyCrashReport: () => null,
    declineCrashReport: () => null,
    showTrayMenu: () => null,
    showIconActions: () => null,
    watchIconActions: () => null,
    watchOpenWith: () => null,
    openSystemSettings: () => null,
    openColourSettings: () => null,
    openAccessibilitySettings: () => null,
    screenReaderIsRunning: () => false,
    comicFilesDefaultViewer: () => "somethingElse",
    makeOmnileafTheComicViewer: () => null,
    panicInCore: () => null,
    crashAndQuit: () => null,
  };
  return backend;
}
