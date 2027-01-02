import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import type {
  BackupWork,
  CrashReportOffer,
  LibraryProblem,
  Platform,
} from "../../src/lib/ipc/bindings.ts";
import javascript from "../../src/lib/licences/javascript.json" with { type: "json" };
import { licensedPackages } from "../../src/lib/licences/licences.ts";
import rust from "../../src/lib/licences/rust.json" with { type: "json" };
import {
  isHeldSampleArt,
  sampleArt,
} from "../../src/lib/sample-library/sample-art.ts";
import {
  sampleBackend,
  scenarioFrom,
} from "../../src/lib/sample-library/sample-backend.ts";
import {
  LONG_TITLE,
  sampleBookId,
  sampleLibrary,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { TROUBLED_FOLDERS } from "../../src/lib/sample-library/sample-states.ts";
import { searchQuery } from "../../src/lib/search/search-route.ts";
import {
  CommandFailure,
  commandsAsked,
  type FakeBackend,
  fakeProtocolPath,
  fakeProtocolRoute,
} from "./fake-backend.ts";
import {
  androidArtworkInPlace,
  expect,
  fakeAppInfo,
  framesOrAMomentPassed,
  framesPassed,
  EXPANDED_MIN_WIDTH,
  LARGE_MIN_WIDTH,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  settle,
  viewportOf,
} from "./fixtures.ts";
import { goToStep } from "./first-launch-steps.ts";
import { pickIpadRow } from "./ipad-series-rows.ts";
import { arriveToCapture, takeReportPicture } from "./report-picture.ts";
import { LONG_FOLDER_NAME, longFoldersOn } from "./long-folders.ts";
import {
  cropDialog,
  croppingBackend,
  openCrop,
  openReview,
  reviewDialog,
} from "./panel-export.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  NOT_STARTED,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";
import { sampleSeries, type WireSeries } from "./series-catalog.ts";
import { SMALL_TARGETS_BY_DESIGN } from "./target-sizes.ts";
import { foundByTitle } from "./found-series.ts";

type Shown = (page: Page, platform: Platform) => Locator | undefined;

export interface Screen {
  readonly name: string;
  readonly backend: (platform: Platform) => FakeBackend;
  readonly prepare?: (page: Page) => Promise<void>;
  readonly open: (page: Page, platform: Platform) => Promise<void>;
  readonly shows: readonly Shown[];
  readonly excusedIcons?: (platform: Platform) => string | undefined;
  /** A screen only an Android phone shows, which every other platform and width sends away. */
  readonly isAndroidPhoneOnly?: boolean;
}

type WireEntry = Awaited<
  ReturnType<FakeBackend["readingHistory"]>
>["entries"][number];

const UNBROKEN_SERIES_TITLE =
  "Sample_Series_Scanned_From_The_Collectors_Edition_Box_Set_Volumes_01_To_24";
const LONG_SERIES: readonly WireSeries[] = [
  LONG_TITLE,
  UNBROKEN_SERIES_TITLE,
].flatMap((title, index) =>
  sampleSeries(1, index + 1).map((series) => ({ ...series, title })),
);
const LONG_CREATOR =
  "Sample_Creator_Whose_Pen_Name_Runs_On_Without_A_Single_Space_Between";
const LONG_BOOK_TITLE = `${LONG_TITLE} Volume 02`;
const SAVED_PANIC: CrashReportOffer = {
  details:
    "Omnileaf 1.2.3 on Linux\nPanic: called `Option::unwrap()` on a `None` value at crates/omnileaf-core/src/library/folder_scan/series_grouping.rs:412:17\n",
  origin: "panic",
};
const READ_AT_MS = Date.UTC(2026, 9, 14, 21, 30);
const DAY_MS = 86_400_000;
const SESSION_SECONDS = 1_500;
const PAGES_READ = 14;
const ON_PAGE_14 = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;
const PAGE_COUNT = 192;

const PACKAGES = licensedPackages({ rust, javascript });
const LONGEST_PACKAGE_NAME = PACKAGES.reduce((longest, licensed) =>
  licensed.name.length > longest.name.length ? licensed : longest,
);

const UNKNOWN_ID = "0190a3e4-0000-8000-8000-00000000000f";
export const SAMPLE_SERIES = sampleSeriesId(4);
const SAMPLE_LONG_TITLED_SERIES = sampleSeriesId(19);
const SAMPLE_CREATOR = "Author A";
const SAMPLE_CHAPTER_WORD = "Arrival";
const SAMPLE_CHAPTER_TITLE = "Volume 1 · Arrival at the Harbour Gate";
const NEWEST_KEPT_REPORT = "R-2QX9";
const KEPT_REPORTS = JSON.stringify([
  { code: NEWEST_KEPT_REPORT, madeAtMs: Date.UTC(2026, 9, 15, 18, 5) },
  { code: "R-7F3K", madeAtMs: Date.UTC(2026, 9, 14, 9, 30) },
]);
const SAMPLE_LIBRARY = sampleLibrary("present");
const REGEXP_SYNTAX = /[.*+?^${}()|[\]\\]/g;
const PLACEHOLDER = /\{\w+\}/;

const QUIET_POLL_MS = 10;
const PHONE_LIBRARY_MORE: ReadonlySet<Platform> = new Set(["android", "ios"]);

export function sampleLibraryOn(
  platform: Platform,
  asked: Readonly<Record<string, string>> = {},
): FakeBackend {
  return {
    ...sampleBackend(
      scenarioFrom(new URLSearchParams({ ...asked, platform })),
      { emit: () => undefined },
    ),
    appInfo: () => fakeAppInfo(platform),
  };
}

export interface FreshSampleLibrary {
  readonly backend: FakeBackend;
  readonly startAfresh: () => void;
}

/** A sample library each test can start afresh, since a backend handed to `test.use` lives for the whole worker. */
export function freshSampleLibraryOn(
  platform: Platform,
  asked: Readonly<Record<string, string>> = {},
): FreshSampleLibrary {
  let current = sampleLibraryOn(platform, asked);
  const delegated = Object.fromEntries(
    Object.keys(current).map((name) => [
      name,
      (...args: unknown[]): unknown =>
        (Reflect.get(current, name) as (...asked: unknown[]) => unknown)(
          ...args,
        ),
    ]),
  );
  return {
    backend: delegated as unknown as FakeBackend,
    startAfresh: () => {
      current = sampleLibraryOn(platform, asked);
    },
  };
}

function sampleLibraryAsking(
  asked: Readonly<Record<string, string>>,
): (platform: Platform) => FakeBackend {
  return (platform) => sampleLibraryOn(platform, asked);
}

function sampleLibraryHidingTypes(platform: Platform): FakeBackend {
  return {
    ...sampleLibraryOn(platform),
    hiddenFileTypes: () => ["cbr", "rar"],
  };
}

const EMPTIED_HOME = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/data/Omnileaf",
  isAvailable: true,
} as const;
const EMPTIED_FOLDER = {
  id: "2",
  kind: "linked",
  name: "Old comics",
  location: "/media/Old comics",
  isAvailable: true,
} as const;

function emptiedFolderOn(platform: Platform): FakeBackend {
  return {
    ...onPlatform(platform).backend,
    libraryFolders: () => ({
      folders: [EMPTIED_HOME, EMPTIED_FOLDER],
      next: null,
    }),
    libraryFolderScans: emptiedFolderScan,
  };
}

function libraryWithEmptiedFolderOn(platform: Platform): FakeBackend {
  return {
    ...sampleLibraryOn(platform),
    missingLibraryFolders: () => [
      {
        folder: { ...EMPTIED_FOLDER, isAvailable: false },
        problem: { kind: "looksEmpty" },
        hiddenSeries: 1,
        isShownAnyway: false,
      },
    ],
    libraryHiddenSeriesCount: () => 1,
  };
}

/** The iPhone's warning triangle, whose count sits on the corner of its glass button as the designs draw it. */
const IPHONE_ATTENTION_ICON =
  '[data-title-bar] [aria-label^="Needs attention:"] > :is(svg, [data-icon])';

function emptiedFolderIconsOffTheirLine(
  platform: Platform,
): string | undefined {
  const excused = [
    alertIconOffItsLine(platform),
    platform === "ios" ? IPHONE_ATTENTION_ICON : undefined,
  ].filter((selector) => selector !== undefined);
  return excused.length > 0 ? excused.join(", ") : undefined;
}

/** The shared alert's icon sits 2px above its title's first line except on Android and Windows, a known offset fixed on its own. */
function alertIconOffItsLine(platform: Platform): string | undefined {
  return platform === "android" || platform === "windows"
    ? undefined
    : "[data-slot=alert] > :is(svg, [data-icon])";
}

function emptiedFolderScan(): Awaited<
  ReturnType<FakeBackend["libraryFolderScans"]>
> {
  return [
    {
      scan: 1,
      revision: 1,
      task: {
        kind: "rescanning",
        folder: EMPTIED_FOLDER.id,
        step: {
          kind: "finished",
          result: {
            id: EMPTIED_FOLDER.id,
            name: EMPTIED_FOLDER.name,
            outcome: { kind: "foundEmpty" },
          },
        },
      },
    },
  ];
}

function emptyLibraryOn(platform: Platform): FakeBackend {
  return onPlatform(platform).backend;
}

function troubledLibraryOn(
  problem: LibraryProblem,
): (platform: Platform) => FakeBackend {
  return (platform) => ({
    ...onPlatform(platform).backend,
    libraryProblem: () => problem,
  });
}

function unreadableFolderOn(platform: Platform): FakeBackend {
  return {
    ...onPlatform(platform).backend,
    addLibraryFolder: () => {
      throw new CommandFailure({
        code: "folderUnreadable",
        message: "the folder could not be read",
      });
    },
  };
}

function crashReportOn(platform: Platform): FakeBackend {
  return {
    ...sampleLibraryOn(platform),
    offerSavedCrashReport: () => SAVED_PANIC,
  };
}

function longNamedCreatorOn(platform: Platform): FakeBackend {
  return {
    ...sampleLibraryOn(platform),
    creatorSeries: () =>
      LONG_SERIES.map(({ id, localNumber, title }) => ({
        id,
        localNumber,
        title,
        cover: null,
        roles: ["writer", "penciller"],
      })),
  };
}

function longTitledBookOn(platform: Platform): FakeBackend {
  return {
    ...onPlatform(platform).backend,
    openBook: () => ({
      ...readerBook(NOT_STARTED),
      title: LONG_BOOK_TITLE,
      seriesTitle: UNBROKEN_SERIES_TITLE,
    }),
  };
}

function bookIdOf(position: number): string {
  return `0190a3e4-0000-8000-8001-${String(position).padStart(12, "0")}`;
}

function historyEntryOf(series: WireSeries, position: number): WireEntry {
  const startedAtMs = READ_AT_MS - position * DAY_MS;
  return {
    book: bookIdOf(position),
    bookTitle: `${series.title} Volume ${String(position)}`,
    kind: null,
    numbers: null,
    series: series.id,
    seriesNumber: series.localNumber,
    seriesTitle: series.title,
    position,
    cover: null,
    startedAtMs,
    utcOffsetMinutes: 0,
    readSeconds: SESSION_SECONDS,
    readTo: { state: "page", page: PAGES_READ, pageCount: PAGE_COUNT },
    reading: { state: "started", page: PAGES_READ },
    day: {
      day: Math.floor(startedAtMs / DAY_MS),
      readSeconds: SESSION_SECONDS,
    },
  };
}

function longNamesOn(platform: Platform): FakeBackend {
  const entries = LONG_SERIES.map((series, index) =>
    historyEntryOf(series, index + 1),
  );
  return {
    ...longFoldersOn(platform),
    librarySeries: () => ({ series: [...LONG_SERIES], next: null }),
    librarySeriesCount: () => LONG_SERIES.length,
    librarySearch: () => ({
      series: foundByTitle([...LONG_SERIES]),
      next: null,
    }),
    librarySearchCount: () => LONG_SERIES.length,
    readingHistory: () => ({ entries, next: null }),
    historySeries: () => LONG_SERIES.map(({ id, title }) => ({ id, title })),
  };
}

function firstLaunchOn(platform: Platform): FakeBackend {
  return { ...longFoldersOn(platform), firstLaunchFinished: () => false };
}

/** A spinner turns for as long as its folder counts, which no settle step can wait out, so these screens hold it still as reduced motion does. */
async function stillSpinners(page: Page): Promise<void> {
  await serveSampleArt(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
}

function twoFoldersCountingOn(platform: Platform): FakeBackend {
  return sampleLibraryOn(platform, { folders: "importing" });
}

function libraryFoundOn(platform: Platform): FakeBackend {
  return {
    ...firstLaunchOn(platform),
    foundLibrary: () => ({
      series: 212,
      books: 38,
      lastBackupAtMs: Date.UTC(2026, 9, 12, 9),
    }),
  };
}

export async function serveSampleArt(page: Page): Promise<void> {
  await page.route(fakeProtocolRoute("omni"), (route) => {
    const path = fakeProtocolPath(route.request().url(), "omni");
    if (isHeldSampleArt(path)) {
      return new Promise<void>(() => undefined);
    }
    const art = sampleArt(path);
    return art === undefined
      ? route.fulfill({ status: 404 })
      : route.fulfill({ contentType: "image/svg+xml", body: art });
  });
}

async function serveReaderPages(page: Page): Promise<void> {
  await servePages(page);
}

async function keepTwoReports(page: Page): Promise<void> {
  await page.addInitScript((kept) => {
    window.localStorage.setItem("omnileaf.yourReports", kept);
  }, KEPT_REPORTS);
}

async function isBackendQuiet(page: Page): Promise<boolean> {
  const before = await commandsAsked(page);
  await framesOrAMomentPassed(page);
  const after = await commandsAsked(page);
  return (
    before.unanswered === 0 &&
    after.unanswered === 0 &&
    before.asked === after.asked
  );
}

export async function settleOnceAnswered(page: Page): Promise<void> {
  await expect
    .poll(() => isBackendQuiet(page), {
      message: "the fake backend answers every command the screen asks",
      intervals: [QUIET_POLL_MS],
    })
    .toBe(true);
  await androidArtworkInPlace(page);
  await settle(page.locator("body"));
}

function literally(text: string): string {
  return text.replaceAll(REGEXP_SYNTAX, String.raw`\$&`);
}

function oneOf(...texts: readonly string[]): RegExp {
  return new RegExp(`^(${texts.map(literally).join("|")})$`);
}

function filledIn(message: string): RegExp {
  return new RegExp(
    `^${message.split(PLACEHOLDER).map(literally).join(".+")}$`,
  );
}

export function sampleTitleOf(number: number): string {
  const series = SAMPLE_LIBRARY.find((sample) => sample.number === number);
  if (series === undefined) {
    throw new Error(`the sample library has no series ${String(number)}`);
  }
  return series.title;
}

function heading(name: string | RegExp): (page: Page) => Locator {
  return (page) => page.getByRole("heading", { level: 1, name, exact: true });
}

function editDetailsHeading(page: Page, platform: Platform): Locator {
  const isIpad = isOnIpad(page, platform);
  const place = isIpad
    ? page.getByRole("dialog", { name: english.series_edit_details })
    : page;
  return place.getByRole("heading", {
    level: isIpad ? 2 : 1,
    name: english.series_edit_details,
    exact: true,
  });
}

function text(shown: string): Shown {
  return (page) => page.getByRole("main").getByText(shown).first();
}

function pageSlider(page: Page): Locator {
  return page.getByRole("slider");
}

function firstResult(page: Page): Locator {
  return page.locator('[aria-label="Series found"] > li').first();
}

/** A word only a chapter title holds lists that title on Android and macOS, which list chapter titles, and finds nothing elsewhere. */
function chapterTitleOrNothing(page: Page, platform: Platform): Locator {
  const listsChapterTitles = platform === "macos" || platform === "android";
  return listsChapterTitles
    ? page.getByRole("link", {
        name: new RegExp(literally(SAMPLE_CHAPTER_TITLE)),
      })
    : page.getByRole("heading", {
        name: filledIn(english.search_nothing_matches),
      });
}

function opensReaderQuietly(page: Page, platform: Platform): boolean {
  const isPhoneSized = (page.viewportSize()?.width ?? 0) < MEDIUM_MIN_WIDTH;
  return platform === "android" || (isPhoneSized && platform === "ios");
}

function shownNotice(page: Page): Locator {
  return page.locator("[data-sonner-toast], [data-info-bar]");
}

function backOnPageToast(page: Page, platform: Platform): Locator | undefined {
  return opensReaderQuietly(page, platform)
    ? undefined
    : shownNotice(page).filter({ hasText: "Back on page 14" });
}

function warningToast(page: Page): Locator {
  return shownNotice(page).filter({
    hasText: english.library_folder_unreadable_title,
  });
}

function crashPrompt(page: Page): Locator {
  return page
    .getByRole("alertdialog")
    .getByText(english.crash_report_title_last_time)
    .first();
}

function goingTo(path: string): (page: Page) => Promise<void> {
  return async (page) => {
    await page.goto(path);
  };
}

/** A 2 by 3 grey PNG, standing in for the screen Android captures. */
const REPORT_SCREENSHOT_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAAAAACcgYFdAAAADUlEQVR4nGPo6GAAIwAOYQMxJdLiPwAAAABJRU5ErkJggg==";

async function openReportWithScreenshot(
  page: Page,
  platform: Platform,
): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "omnileaf.screenshotMode",
      JSON.stringify({ activity: { kind: "on" } }),
    );
  });
  await page.goto("/settings/about/report");
  if (platform === "android") {
    await page
      .getByRole("button", { name: english.report_screenshot_add })
      .click();
    await arriveToCapture(page, /\/$/u);
    await settleOnceAnswered(page);
    const check = await takeReportPicture(page);
    await check
      .getByRole("button", { name: english.report_screenshot_use })
      .click();
  }
}

/** Starts capturing a picture for a report, then walks to the screen the control is checked on; other platforms, which take no such picture, show the Library. */
async function capturingOn(
  page: Page,
  platform: Platform,
  steps: readonly string[],
): Promise<void> {
  if (platform !== "android") {
    await page.goto("/");
    return;
  }
  await page.goto("/settings/about/report");
  await page
    .getByRole("button", { name: english.report_screenshot_add })
    .click();
  await expect(
    page.getByRole("button", { name: english.report_capture }),
  ).toBeFocused();
  for (const step of steps) {
    await page.locator(step).first().click();
  }
}

function capturingScreen(
  name: string,
  steps: readonly string[],
  shown: Shown,
): Screen {
  return {
    name,
    backend: sampleLibraryOn,
    prepare: serveSampleArt,
    open: (page, platform) => capturingOn(page, platform, steps),
    shows: [shown],
  };
}

function sampleScreen(
  name: string,
  path: string,
  shows: readonly Shown[],
): Screen {
  return {
    name,
    backend: sampleLibraryOn,
    prepare: serveSampleArt,
    open: goingTo(path),
    shows,
  };
}

function screenOf(
  name: string,
  path: string,
  backend: (platform: Platform) => FakeBackend,
  shows: readonly Shown[],
): Screen {
  return { name, backend, open: goingTo(path), shows };
}

function readerScreen(
  name: string,
  backend: (platform: Platform) => FakeBackend,
  title: string,
): Screen {
  return {
    name,
    backend,
    prepare: serveReaderPages,
    open: goingTo(`/read/${BOOK_ID}`),
    shows: [pageSlider, heading(title)],
  };
}

function croppingScreen(
  name: string,
  openDialog: (page: Page) => Promise<Locator>,
  shown: (page: Page) => Locator,
): Screen {
  return {
    ...readerScreen(
      name,
      (platform) => croppingBackend(onPlatform(platform).backend),
      BOOK_TITLE,
    ),
    open: async (page) => {
      await page.goto(`/read/${BOOK_ID}`);
      await openDialog(page);
    },
    shows: [shown],
  };
}

/** Waits for the page to be drawn before it goes on, also where a platform has no such menu, so the page's first drawing takes none of the time its commands get. */
function withMenuOpen(
  name: string,
  path: string,
  pageShows: (page: Page) => Locator,
  opener: (page: Page, platform: Platform) => Locator | undefined,
  onceOpen: (page: Page, platform: Platform) => Promise<void> = async () => {},
  opens: "menu" | "dialog" = "menu",
): Screen {
  return {
    ...sampleScreen(name, path, []),
    open: async (page, platform) => {
      await page.goto(path);
      await pageShows(page).waitFor();
      await framesPassed(page);
      const button = opener(page, platform);
      if (button !== undefined) {
        await button.click();
        await onceOpen(page, platform);
      }
    },
    shows: [
      (page, platform) =>
        opener(page, platform) === undefined
          ? undefined
          : page.getByRole(opens),
    ],
  };
}

function libraryMoreButton(
  page: Page,
  platform: Platform,
): Locator | undefined {
  const showsCategoryMore =
    platform !== "macos" &&
    (page.viewportSize()?.width ?? 0) >= MEDIUM_MIN_WIDTH;
  const name = PHONE_LIBRARY_MORE.has(platform)
    ? english.library_more
    : showsCategoryMore
      ? english.library_more_categories
      : undefined;
  return name === undefined
    ? undefined
    : page.getByRole("button", { name, exact: true });
}

function seriesMoreButton(page: Page, platform: Platform): Locator | undefined {
  return platform === "android" || platform === "ios"
    ? page.getByRole("button", {
        name: english.series_book_more.replace("{title}", sampleTitleOf(4)),
        exact: true,
      })
    : undefined;
}

/** The iOS design draws menu rows 40px tall, under the 44px the target check asks for, so only those rows leave the target check. */
async function allowIosMenuRows(page: Page, platform: Platform): Promise<void> {
  if (platform === "ios") {
    await page.getByRole("menu").evaluate((menu, marker) => {
      menu.setAttribute(marker, "");
    }, SMALL_TARGETS_BY_DESIGN);
  }
}

function historyEntryMoreButton(
  page: Page,
  platform: Platform,
): Locator | undefined {
  const opensASheet =
    platform !== "android" &&
    (page.viewportSize()?.width ?? 0) < LARGE_MIN_WIDTH;
  return opensASheet
    ? undefined
    : page
        .getByRole("main")
        .getByRole("button", { name: filledIn(english.history_more) })
        .first();
}

function seriesSortButton(page: Page, platform: Platform): Locator | undefined {
  return platform === "android"
    ? undefined
    : page
        .getByRole("main")
        .getByRole("button", { name: filledIn(english.series_sort) })
        .first();
}

function seriesSortAndFilterButton(
  page: Page,
  platform: Platform,
): Locator | undefined {
  return platform === "android"
    ? page
        .getByRole("main")
        .getByRole("button", { name: english.library_filter_and_sort })
    : undefined;
}

function isNarrow(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) < EXPANDED_MIN_WIDTH;
}

function isOnIpad(page: Page, platform: Platform): boolean {
  return platform === "ios" && viewportOf(page).width >= MEDIUM_MIN_WIDTH;
}

/** Picks the sample series' first book: a row from its menu in a narrow desktop window, a row of a table in a wider one on Windows and Linux, a row from its menu on an iPad, and a cover elsewhere. */
async function pickFirstBook(page: Page, platform: Platform): Promise<void> {
  const main = page.getByRole("main");
  if (isOnIpad(page, platform)) {
    await pickIpadRow(page, "Volume 1");
    return;
  }
  if (isNarrow(page) && platform !== "android" && platform !== "ios") {
    await main
      .getByRole("list", { name: english.series_books_list })
      .getByRole("button")
      .first()
      .click();
    await page
      .getByRole("menuitem", { name: english.series_select, exact: true })
      .or(
        page.getByRole("button", { name: english.series_select, exact: true }),
      )
      .click();
    return;
  }
  if (platform === "windows" || platform === "linux") {
    await main
      .getByRole("checkbox", { name: english.series_select_all })
      .scrollIntoViewIfNeeded();
    await main.getByRole("row").nth(1).getByRole("checkbox").press("Space");
    return;
  }
  const covers = main.getByRole("list", {
    name: english.series_section_volumes,
  });
  await covers.scrollIntoViewIfNeeded();
  await covers.getByRole("link").first().press("Space");
}

function firstLaunchStep(
  name: string,
  step: number,
  title: string | RegExp,
): Screen {
  return {
    name,
    backend: firstLaunchOn,
    open: (page) => goToStep(page, step),
    shows: [heading(title)],
  };
}

const RESTORE_A_FILE = new RegExp(`^${english.first_launch_back_restore}`, "u");

async function goToWelcomeBack(page: Page): Promise<void> {
  await page.goto("/first-launch");
  await page
    .getByRole("button", { name: english.first_launch_used_before })
    .click();
}

async function goToYourBackup(page: Page): Promise<void> {
  await goToWelcomeBack(page);
  await page.getByRole("button", { name: RESTORE_A_FILE }).click();
}

function returningStep(
  name: string,
  asked: Readonly<Record<string, string>>,
  open: Screen["open"],
  shows: Screen["shows"],
): Screen {
  return {
    name,
    isAndroidPhoneOnly: true,
    backend: sampleLibraryAsking({ launch: "first", ...asked }),
    prepare: serveSampleArt,
    open,
    shows,
  };
}

const RECENT_BACKUP = { backups: "recent" };
const BYTES_FETCHED = { bytes: 21_000_000, listedBytes: 50_000_000 };

function underWay(
  work: Pick<BackupWork, "kind" | "stage"> & Partial<BackupWork>,
): BackupWork {
  return {
    id: 1,
    beganAtMs: 0,
    fetched: null,
    outcome: null,
    settledAtLaunch: false,
    ...work,
  };
}

/** The sample with backup work that began long ago and never ends, so a page opened meanwhile shows it whole. */
function duringBackupWork(
  asked: Readonly<Record<string, string>>,
  works: (
    backend: FakeBackend,
  ) => readonly BackupWork[] | Promise<readonly BackupWork[]>,
): Pick<Screen, "isAndroidPhoneOnly" | "backend" | "prepare"> {
  return {
    isAndroidPhoneOnly: true,
    backend: (platform) => {
      const backend = sampleLibraryOn(platform, asked);
      return {
        ...backend,
        backupWork: async () => ({
          revision: 1,
          works: [...(await works(backend))],
        }),
      };
    },
    prepare: stillSpinners,
  };
}

function progressNamed(name: string): Shown {
  return (page) => page.getByRole("progressbar", { name, exact: true });
}

async function keepingACopyFirst(
  backend: FakeBackend,
): Promise<readonly BackupWork[]> {
  const chosen = await backend.chooseBackup();
  if (chosen.kind !== "preview") {
    throw new Error("the sample's backup should open without a password");
  }
  return [
    underWay({
      kind: {
        kind: "restoring",
        source: { kind: "file" },
        previewed: { handle: chosen.handle, preview: chosen.preview },
      },
      stage: "keepingCopy",
    }),
  ];
}

async function restoreWithFoldersToLink(page: Page): Promise<void> {
  await page.goto("/settings/backups");
  await page.getByRole("button", { name: english.backups_restore }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: english.backups_restore_confirm })
    .click();
  await page
    .getByRole("listitem")
    .filter({ hasText: english.backups_restored })
    .getByRole("button", { name: english.notice_dismiss })
    .click();
}

export const SCREENS: readonly Screen[] = [
  sampleScreen("library", "/", [
    heading(english.library_title),
    text(sampleTitleOf(1)),
  ]),
  {
    ...sampleScreen("library with a folder that looks empty", "/", [
      heading(english.library_title),
      (page) => page.getByText(`${EMPTIED_FOLDER.name} looks empty`).first(),
    ]),
    backend: libraryWithEmptiedFolderOn,
    excusedIcons: emptiedFolderIconsOffTheirLine,
  },
  sampleScreen("browse", "/browse", [heading(english.browse_title)]),
  sampleScreen("history", "/history", [
    heading(english.history_title),
    text(sampleTitleOf(4)),
  ]),
  sampleScreen("search results", `/search${searchQuery("Sample")}`, [
    heading(english.search_title),
    firstResult,
  ]),
  sampleScreen(
    "search with chapter titles alone",
    `/search${searchQuery(SAMPLE_CHAPTER_WORD)}`,
    [heading(english.search_title), chapterTitleOrNothing],
  ),
  sampleScreen("series", `/series/${SAMPLE_SERIES}`, [
    heading(sampleTitleOf(4)),
  ]),
  sampleScreen(
    "series with a long title",
    `/series/${SAMPLE_LONG_TITLED_SERIES}`,
    [heading(LONG_TITLE)],
  ),
  sampleScreen("series details", `/series/${SAMPLE_SERIES}/edit`, [
    editDetailsHeading,
  ]),
  {
    ...sampleScreen("series details adding a person", "/", []),
    open: async (page) => {
      await page.goto(`/series/${SAMPLE_SERIES}/edit`);
      await page
        .getByRole("button", { name: english.edit_details_add_person })
        .click();
    },
    shows: [
      (page) =>
        page.getByRole("dialog", { name: english.edit_details_add_person }),
    ],
  },
  withMenuOpen(
    "library with its More menu open",
    "/",
    heading(english.library_title),
    libraryMoreButton,
    allowIosMenuRows,
  ),
  withMenuOpen(
    "series with its More menu open",
    `/series/${SAMPLE_SERIES}`,
    heading(sampleTitleOf(4)),
    seriesMoreButton,
    allowIosMenuRows,
  ),
  withMenuOpen(
    "series with its sort menu open",
    `/series/${SAMPLE_SERIES}`,
    heading(sampleTitleOf(4)),
    seriesSortButton,
  ),
  withMenuOpen(
    "series with its sort and filter open",
    `/series/${SAMPLE_SERIES}`,
    heading(sampleTitleOf(4)),
    seriesSortAndFilterButton,
    undefined,
    "dialog",
  ),
  {
    ...sampleScreen("series with a book picked", `/series/${SAMPLE_SERIES}`, [
      (page) =>
        page.getByRole("group", { name: english.series_selection_toolbar }),
    ]),
    open: async (page, platform) => {
      await page.goto(`/series/${SAMPLE_SERIES}`);
      await pickFirstBook(page, platform);
    },
  },
  withMenuOpen(
    "history with an entry's menu open",
    "/history",
    heading(english.history_title),
    historyEntryMoreButton,
  ),
  sampleScreen(
    "creator",
    `/creator/${encodeURIComponent(SAMPLE_CREATOR)}?from=${SAMPLE_SERIES}`,
    [heading(SAMPLE_CREATOR)],
  ),
  {
    ...sampleScreen(
      "creator with a long name and long series titles",
      `/creator/${encodeURIComponent(LONG_CREATOR)}?from=${SAMPLE_LONG_TITLED_SERIES}`,
      [heading(LONG_CREATOR), text(UNBROKEN_SERIES_TITLE)],
    ),
    backend: longNamedCreatorOn,
  },
  readerScreen(
    "reader with a book open",
    (platform) => readerBackend(onPlatform(platform).backend),
    readerBook(NOT_STARTED).title,
  ),
  {
    ...readerScreen(
      "reader back on a saved page",
      (platform) => readerBackend(onPlatform(platform).backend, ON_PAGE_14),
      readerBook(ON_PAGE_14).title,
    ),
    shows: [pageSlider, backOnPageToast],
  },
  croppingScreen("reader cropping a panel", openCrop, cropDialog),
  croppingScreen("reader reviewing a crop", openReview, reviewDialog),
  readerScreen(
    "reader with a long series and book title",
    longTitledBookOn,
    LONG_BOOK_TITLE,
  ),
  {
    ...sampleScreen(
      "a file Omnileaf can't open",
      `/read/${sampleBookId(4, 6)}`,
      [heading(english.reader_unsupported_title)],
    ),
    backend: sampleLibraryAsking({ volume6: "unsupported" }),
  },
  sampleScreen("settings", "/settings", [
    heading(oneOf(english.settings_title, english.general_title)),
  ]),
  sampleScreen("library settings", "/settings/library", [
    heading(english.library_title),
  ]),
  {
    name: "library settings with a folder that looks empty",
    backend: emptiedFolderOn,
    open: goingTo("/settings/library"),
    shows: [
      heading(english.library_title),
      text(`${EMPTIED_FOLDER.name} looks empty`),
    ],
    excusedIcons: alertIconOffItsLine,
  },
  {
    ...sampleScreen(
      "library settings with two folders counting",
      "/settings/library",
      [heading(english.library_title), text(TROUBLED_FOLDERS.waiting.name)],
    ),
    backend: twoFoldersCountingOn,
    prepare: stillSpinners,
  },
  sampleScreen("adult content settings", "/settings/library/adult-content", [
    heading(english.adult_content_title),
  ]),
  sampleScreen("library tab settings", "/settings/library/tabs", [
    (page) =>
      page.getByRole("heading", {
        level: 1,
        name: new RegExp(
          `^(${english.library_tabs_title}|${english.library_tabs_title_mac})$`,
          "u",
        ),
      }),
  ]),
  sampleScreen("tag settings", "/settings/library/tags", [
    heading(english.manage_tags_title),
  ]),
  sampleScreen("folder guide", "/settings/library/folders", [
    heading(english.folder_guide_title),
  ]),
  {
    ...sampleScreen(
      "library settings with file types hidden",
      "/settings/library",
      [heading(english.library_title)],
    ),
    backend: sampleLibraryHidingTypes,
  },
  {
    ...sampleScreen("hidden file types", "/settings/library/hidden-types", [
      heading(english.hidden_file_types_title),
      text(english.hidden_file_types_intro),
    ]),
    backend: sampleLibraryHidingTypes,
  },
  sampleScreen(
    "hidden file types with none hidden",
    "/settings/library/hidden-types",
    [
      heading(english.hidden_file_types_title),
      text(english.hidden_file_types_none),
    ],
  ),
  sampleScreen("appearance settings", "/settings/appearance", [
    heading(english.appearance_title),
  ]),
  sampleScreen("reading settings", "/settings/reading", [
    heading(english.reading_title),
  ]),
  sampleScreen("general settings", "/settings/general", [
    heading(english.general_title),
  ]),
  sampleScreen("language settings", "/settings/general/language", [
    heading(english.language_label),
  ]),
  sampleScreen("advanced settings", "/settings/advanced", [
    heading(english.advanced_title),
  ]),
  sampleScreen("animation settings", "/settings/advanced/animations", [
    heading(english.animations_title),
  ]),
  {
    ...sampleScreen("backups settings", "/settings/backups", [
      heading(english.backups_title),
    ]),
    isAndroidPhoneOnly: true,
    backend: sampleLibraryAsking({ backups: "late" }),
  },
  {
    ...sampleScreen("backups after a restore", "/settings/backups", []),
    isAndroidPhoneOnly: true,
    backend: sampleLibraryAsking({ backups: "inside" }),
    open: restoreWithFoldersToLink,
    shows: [
      (page) => page.getByRole("region", { name: english.backups_link_title }),
    ],
  },
  {
    ...sampleScreen(
      "library settings with folders to link",
      "/settings/library",
      [],
    ),
    isAndroidPhoneOnly: true,
    backend: sampleLibraryAsking({ backups: "inside" }),
    open: async (page) => {
      await restoreWithFoldersToLink(page);
      await page.getByRole("button", { name: english.backups_not_now }).click();
      await page.goto("/settings/library");
    },
    shows: [
      heading(english.library_title),
      (page) =>
        page.getByRole("list", { name: english.first_launch_from_backup }),
    ],
  },
  {
    ...sampleScreen("backups restore preview", "/settings/backups", []),
    isAndroidPhoneOnly: true,
    backend: sampleLibraryAsking({ backups: "recent" }),
    open: async (page) => {
      await page.goto("/settings/backups");
      await page.getByRole("button", { name: english.backups_restore }).click();
    },
    shows: [
      (page) =>
        page.getByRole("alertdialog", { name: english.backups_preview_title }),
    ],
  },
  {
    ...sampleScreen("backups password", "/settings/backups", []),
    isAndroidPhoneOnly: true,
    backend: sampleLibraryAsking({ backups: "recent", restore: "password" }),
    open: async (page) => {
      await page.goto("/settings/backups");
      await page.getByRole("button", { name: english.backups_restore }).click();
      const asked = page.getByRole("dialog", {
        name: english.backups_password_title,
      });
      await settle(asked);
      await asked.getByLabel(english.backups_password).fill("harbour-gate");
      await asked.getByRole("button", { name: english.backups_open }).click();
    },
    shows: [(page) => page.getByText(english.backups_wrong_password)],
  },
  {
    ...sampleScreen("backups save a copy", "/settings/backups", []),
    isAndroidPhoneOnly: true,
    backend: sampleLibraryAsking({ backups: "recent" }),
    open: async (page) => {
      await page.goto("/settings/backups");
      await page
        .getByRole("button", { name: english.backups_save_copy })
        .click();
      const sheet = page.getByRole("dialog", {
        name: english.backups_copy_title,
      });
      await sheet
        .getByLabel(english.backups_copy_password)
        .fill("harbour-gate");
      await sheet.getByLabel(english.backups_copy_confirm).fill("harbor-gate");
    },
    shows: [(page) => page.getByText(english.backups_copy_mismatch)],
  },
  {
    ...sampleScreen("backups with a backup and a fetch", "/settings/backups", [
      progressNamed(english.backups_job_backing_up),
      progressNamed(english.backups_job_getting),
    ]),
    ...duringBackupWork(RECENT_BACKUP, () => [
      underWay({ kind: { kind: "backingUp" }, stage: "saving" }),
      underWay({
        id: 2,
        kind: { kind: "gettingFile", source: { kind: "file" } },
        stage: "gettingFile",
        fetched: BYTES_FETCHED,
      }),
    ]),
  },
  {
    ...sampleScreen("backups fetching from Recent", "/settings/backups", [
      progressNamed(english.backups_job_getting),
    ]),
    ...duringBackupWork(RECENT_BACKUP, async (backend) => {
      const [newest] = await backend.recentBackups();
      return newest === undefined
        ? []
        : [
            underWay({
              kind: {
                kind: "gettingFile",
                source: { kind: "recent", id: newest.id },
              },
              stage: "gettingFile",
            }),
          ];
    }),
  },
  {
    ...sampleScreen("backups during an undo", "/settings/backups", [
      progressNamed(english.backups_job_undoing),
    ]),
    ...duringBackupWork(RECENT_BACKUP, () => [
      underWay({
        kind: { kind: "undoing", previewed: null },
        stage: "restoring",
      }),
    ]),
  },
  {
    ...sampleScreen("backups keeping a copy first", "/settings/backups", [
      progressNamed(english.backups_job_keeping),
    ]),
    ...duringBackupWork(RECENT_BACKUP, keepingACopyFirst),
  },
  {
    ...sampleScreen("backups saving a copy", "/settings/backups", [
      progressNamed(english.backups_job_saving),
    ]),
    ...duringBackupWork(RECENT_BACKUP, () => [
      underWay({ kind: { kind: "savingCopy" }, stage: "saving" }),
    ]),
  },
  {
    ...sampleScreen("welcome back fetching a backup", "/first-launch", [
      progressNamed(english.backups_job_getting),
    ]),
    ...duringBackupWork({ launch: "first" }, () => [
      underWay({
        kind: { kind: "gettingFile", source: { kind: "file" } },
        stage: "gettingFile",
      }),
    ]),
  },
  sampleScreen("storage settings", "/settings/storage", [
    heading(english.storage_title),
  ]),
  sampleScreen("about", "/settings/about", [heading(english.about_title)]),
  sampleScreen("licences", "/settings/about/licences", [
    heading(english.about_licences),
  ]),
  sampleScreen(
    "licence of the longest package name",
    `/settings/about/licences/${LONGEST_PACKAGE_NAME.key}`,
    [heading(LONGEST_PACKAGE_NAME.name)],
  ),
  sampleScreen("problem report", "/settings/about/report", [
    heading(english.about_report_problem),
  ]),
  {
    name: "problem report with a screenshot",
    backend: (platform) => ({
      ...sampleLibraryOn(platform),
      captureProblemReportScreenshot: () => REPORT_SCREENSHOT_PNG,
    }),
    prepare: serveSampleArt,
    open: openReportWithScreenshot,
    shows: [heading(english.about_report_problem)],
  },
  capturingScreen(
    "the Library while capturing a report's picture",
    [],
    (page) => page.getByRole("main"),
  ),
  capturingScreen(
    "a series while capturing a report's picture",
    ['main a[href^="/series/"]'],
    (page) => page.getByRole("main"),
  ),
  capturingScreen(
    "the reader while capturing a report's picture",
    ['main a[href^="/series/"]', 'main a[href^="/read/"]'],
    (page, platform) =>
      platform === "android"
        ? page.locator("[data-shown-page]")
        : heading(english.library_title)(page),
  ),
  sampleScreen("your reports", "/settings/about/reports", [
    heading(english.your_reports_title),
  ]),
  {
    ...sampleScreen("your reports with two kept", "/settings/about/reports", [
      heading(english.your_reports_title),
      text(NEWEST_KEPT_REPORT),
    ]),
    prepare: keepTwoReports,
  },
  sampleScreen("privacy settings", "/settings/privacy", [
    heading(english.privacy_title),
  ]),
  sampleScreen("permissions", "/settings/privacy/permissions", [
    heading(english.permissions_title),
  ]),
  sampleScreen(
    "screenshot mode settings",
    "/settings/privacy/screenshot-mode",
    [heading(english.screenshot_mode_title)],
  ),
  screenOf("empty library", "/", emptyLibraryOn, [
    heading(english.library_title),
    text(english.library_empty),
  ]),
  screenOf("empty history", "/history", emptyLibraryOn, [
    heading(english.history_title),
    text(english.history_empty_title),
  ]),
  screenOf("search in an empty library", "/search", emptyLibraryOn, [
    heading(english.search_title),
    text(english.search_by),
  ]),
  screenOf("missing series", `/series/${UNKNOWN_ID}`, emptyLibraryOn, [
    heading(english.series_not_found),
  ]),
  screenOf("missing book", `/read/${UNKNOWN_ID}`, emptyLibraryOn, [
    heading(english.reader_not_found),
  ]),
  screenOf("missing page", "/nowhere", emptyLibraryOn, [
    heading(english.problem_page_missing_title),
  ]),
  screenOf(
    "library a newer Omnileaf wrote",
    "/",
    troubledLibraryOn("writtenByANewerVersion"),
    [heading(english.problem_library_newer_title)],
  ),
  screenOf(
    "library that couldn't be opened",
    "/",
    troubledLibraryOn("couldNotOpen"),
    [heading(english.problem_library_failed_title)],
  ),
  {
    name: "warning toast",
    backend: unreadableFolderOn,
    open: async (page) => {
      await page.goto("/");
      await page
        .getByRole("main")
        .getByRole("button", { name: english.library_add_folder })
        .click();
    },
    shows: [warningToast],
  },
  {
    ...sampleScreen("crash report prompt", "/", [crashPrompt]),
    backend: crashReportOn,
  },
  screenOf("library with long series titles", "/", longNamesOn, [
    heading(english.library_title),
    text(UNBROKEN_SERIES_TITLE),
  ]),
  screenOf("history with long series titles", "/history", longNamesOn, [
    heading(english.history_title),
    text(UNBROKEN_SERIES_TITLE),
  ]),
  screenOf(
    "search with long series titles",
    `/search${searchQuery("Sample")}`,
    longNamesOn,
    [heading(english.search_title), text(UNBROKEN_SERIES_TITLE)],
  ),
  screenOf(
    "library settings with long folder names",
    "/settings/library",
    longNamesOn,
    [heading(english.library_title), text(LONG_FOLDER_NAME)],
  ),
  firstLaunchStep(
    "first launch welcome",
    0,
    english.first_launch_welcome_title,
  ),
  firstLaunchStep(
    "first launch home folder",
    1,
    oneOf(english.first_launch_home_title, english.first_launch_home_title_ios),
  ),
  firstLaunchStep(
    "first launch folder linking",
    2,
    english.first_launch_link_title,
  ),
  firstLaunchStep(
    "first launch choices",
    3,
    english.first_launch_choices_title,
  ),
  firstLaunchStep(
    "first launch ready",
    4,
    filledIn(english.first_launch_ready_found_title),
  ),
  {
    ...firstLaunchStep(
      "first launch folder linking with two folders counting",
      2,
      english.first_launch_link_title,
    ),
    backend: (platform) => ({
      ...twoFoldersCountingOn(platform),
      firstLaunchFinished: () => false,
    }),
    prepare: stillSpinners,
    shows: [
      heading(english.first_launch_link_title),
      text(TROUBLED_FOLDERS.waiting.name),
    ],
  },
  {
    ...firstLaunchStep(
      "first launch with a library already there",
      1,
      english.first_launch_found_title,
    ),
    backend: libraryFoundOn,
  },
  returningStep("first launch welcome back", {}, goToWelcomeBack, [
    heading(english.first_launch_back_title),
  ]),
  returningStep(
    "first launch backup password",
    { restore: "password" },
    goToYourBackup,
    [
      (page) =>
        page.getByRole("dialog", { name: english.backups_password_title }),
    ],
  ),
  returningStep("first launch your backup", {}, goToYourBackup, [
    heading(english.first_launch_backup_title),
  ]),
  returningStep(
    "first launch with backups in the home folder",
    { home: "backups" },
    async (page) => {
      await page.goto("/first-launch");
      await page
        .getByRole("button", { name: english.first_launch_get_started })
        .click();
    },
    [heading(english.first_launch_backups_here_title)],
  ),
  returningStep(
    "first launch folders from a backup",
    {},
    async (page) => {
      await goToYourBackup(page);
      await page
        .getByRole("button", { name: english.backups_restore_confirm })
        .click();
      await page
        .getByRole("listitem")
        .filter({ hasText: english.backups_restored })
        .getByRole("button", { name: english.notice_dismiss })
        .click();
      await page
        .getByRole("button", { name: english.first_launch_continue })
        .click();
    },
    [heading(english.first_launch_link_title), text("Manga")],
  ),
];

export async function visit(
  page: Page,
  screen: Screen,
  platform: Platform,
): Promise<void> {
  await screen.prepare?.(page);
  await screen.open(page, platform);
  for (const shown of screen.shows) {
    const locator = shown(page, platform);
    if (locator !== undefined) {
      await expect(locator).toBeVisible();
    }
  }
  await settleOnceAnswered(page);
}
