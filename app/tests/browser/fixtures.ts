import { setTimeout as delay } from "node:timers/promises";

import { AxeBuilder } from "@axe-core/playwright";
import {
  type BrowserContext,
  expect,
  test as base,
  type Locator,
  type Page,
  type PlaywrightWorkerOptions,
  type ViewportSize,
} from "@playwright/test";

import {
  type AppInfo,
  DEFAULT_LIBRARY_VIEW,
  type Platform,
  type Theme,
} from "../../src/lib/ipc/bindings.ts";
import { FROM_ITS_LISTS } from "../../src/lib/ipc/section-reads.ts";
import { NEW_ADULT_CONTENT } from "../../src/lib/library/adult-content.ts";
import { NEW_LIBRARY_TABS } from "../../src/lib/library/library-tabs.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import {
  placeParts,
  SampleStandIns,
} from "../../src/lib/sample-library/sample-stand-ins.ts";
import type { ScreenSize } from "../../src/lib/library/library-view.ts";
import { type Interface, interfaceOf } from "../../src/lib/page/platform.ts";
import {
  DEFAULT_AUTOMATIC_BACKUPS,
  automaticBackupsWith,
  applyBackupSettings,
} from "../../src/lib/sample-library/sample-backups.ts";
import type { KeptReport } from "../../src/lib/problem-report/your-reports.svelte.ts";
import {
  CommandFailure,
  type FakeBackend,
  installFakeBackend,
} from "./fake-backend.ts";
import { CROP_SUFFIXES } from "./reader-book.ts";
import { folderScans, rescanning, tellScansTo } from "./fake-folder-scans.ts";
import { foundByTitle } from "./found-series.ts";
import { watchForAStuckPage } from "./stuck-page.ts";

export { sidewaysOverflow } from "./sideways-overflow.ts";
export {
  adding,
  folderScans,
  linking,
  rescanning,
} from "./fake-folder-scans.ts";

export { IPAD_USER_AGENT, IPHONE_USER_AGENT } from "../apple-user-agents.ts";

export const FAKE_APP_VERSION = "1.2.3";
export const FAKE_SOURCE_CODE = "repo.example.org/omnileaf";
export const FAKE_DEVICE = "Sample Phone";
export const FAKE_SYSTEM = "Fedora 43";
export const FAKE_REPORT_CODE = "R-8M4T";
export const FAKE_STATUS_KEY = "fake-status-key";

export const MEDIUM_MIN_WIDTH = 600;
const LONGEST_PRESS_MS = 800;
export const LONG_PRESS_TOUCH = {
  pointerType: "touch",
  pointerId: 3,
  isPrimary: true,
};
export const EXPANDED_MIN_WIDTH = 840;
export const LARGE_MIN_WIDTH = 1200;
const MOST_TABS = 40;

export function fakeAppInfo(platform: Platform): AppInfo {
  return {
    version: FAKE_APP_VERSION,
    platform,
    sourceCode: FAKE_SOURCE_CODE,
    isDevelopmentBuild: false,
    windowBackdrop: "none",
    checksForUpdates: false,
  };
}

export const NOTHING_READ_THIS_WEEK = {
  readSeconds: 0,
  booksOpened: 0,
  booksFinished: 0,
  daysInARow: 0,
} as const;

type WireMissingFolder = Awaited<
  ReturnType<FakeBackend["missingLibraryFolders"]>
>[number];

export const MISSING_COMICS: WireMissingFolder = {
  folder: {
    id: "5a4d1e00-0000-4000-8002-000000000002",
    kind: "linked",
    name: "Comics",
    location: "/media/Comics",
    isAvailable: false,
  },
  problem: { kind: "missing" },
  hiddenSeries: 41,
  isShownAnyway: false,
};

function refuseUpdateCheck(): never {
  throw new CommandFailure({
    code: "updateCheckUnavailable",
    message: "this build doesn't check for updates",
  });
}

export const DEFAULT_BACKEND: FakeBackend = {
  appInfo: () => fakeAppInfo("linux"),
  playTouchFeedback: () => undefined,
  whatsNew: () => ({ installed: null, earlier: [] }),
  whatsNewNotice: () => ({ kind: "nothing" }),
  libraryProblem: () => null,
  homeArrival: () => null,
  addLibraryFolder: () => null,
  linkLibraryFolder: () => {
    throw new CommandFailure({
      code: "folderUnreadable",
      message: "the default backend links no folders",
    });
  },
  addOpenedBookFolder: () => {
    throw new CommandFailure({
      code: "bookNotFound",
      message: "the default backend opens no books from outside the library",
    });
  },
  libraryFolders: () => ({ folders: [], next: null }),
  ...FROM_ITS_LISTS,
  librarySeries: () => ({ series: [], next: null }),
  librarySeriesCount: () => 0,
  librarySearch: () => ({ series: foundByTitle([]), next: null }),
  librarySearchChapters: () => ({ hits: [], next: null, count: 0 }),
  folderSeries: () => ({ series: [], next: null }),
  folderSeriesCount: () => 0,
  folderGroups: () => ({ groups: [], next: null }),
  folderGroupSeries: () => ({ series: [], next: null }),
  folderGroupSeriesCount: () => 0,
  libraryWriters: () => ({ writers: [], next: null }),
  writerSeries: () => ({ series: [], next: null }),
  writerSeriesCount: () => 0,
  writerSeriesCounts: (writers) => writers.map(() => 0),
  folderSeriesCounts: (folders) => folders.map(() => 0),
  writerlessSeries: () => ({ series: [], next: null }),
  writerlessSeriesCount: () => 0,
  librarySearchCount: () => 0,
  seriesOverview: () => {
    throw new CommandFailure({
      code: "seriesNotFound",
      message: "that series isn't in the library",
    });
  },
  seriesBooks: () => ({ books: [], next: null }),
  seriesVolume: () => null,
  seriesChapterVolumes: () => [],
  fileToOpen: () => null,
  queueDocumentToOpen: () => null,
  inspectDrop: () => ({ first: null, more: 0, totalKilobytes: 0, refused: [] }),
  dropFiles: () => ({ kind: "copied", files: 0 }),
  creatorSeries: () => [],
  markBooks: () => null,
  markBooksUndoable: () => 1,
  undoLibraryChange: () => "restored",
  dismissLibraryUndo: () => null,
  markSeriesRead: () => null,
  bookmarkPages: () => null,
  clearBookmarks: () => [],
  bookmarkNote: () => null,
  setBookmarkNote: () => null,
  addBookmarksUndoable: () => ({ added: [], undo: null }),
  undoBookmarkAddition: () => ({ removed: [] }),
  removeBookmarksUndoable: () => ({ cleared: [], undo: null }),
  clearBookmarksUndoable: () => ({ cleared: [], undo: null }),
  bookPlace: () => null,
  hideFilesLike: () => "cbr",
  hideFileType: () => null,
  showFileType: () => null,
  hiddenFileTypes: () => [],
  bookFile: () => null,
  libraryCategories: () => [],
  seriesLabels: () => ({
    keepsLabels: false,
    categories: [],
    tags: [],
    suggestedTags: [],
  }),
  labelSeries: () => {
    throw new CommandFailure({
      code: "labelsNotKept",
      message: "the library keeps no categories or tags yet",
    });
  },
  keepsDetailEdits: () => false,
  seriesDetails: () => {
    throw new CommandFailure({
      code: "seriesNotFound",
      message: "that series isn't in the library",
    });
  },
  editSeriesDetails: () => {
    throw new CommandFailure({
      code: "detailsNotKept",
      message: "the library keeps no edits to series details yet",
    });
  },
  beginDetailEdit: () => 1,
  changeSeriesCover: () => null,
  coverPages: () => ({ kind: "outOfReach" }),
  pickCoverPicture: () => ({ kind: "cancelled" }),
  forgetCoverPicture: () => undefined,
  editSeriesDetailsUndoable: () => {
    throw new CommandFailure({
      code: "detailsNotKept",
      message: "the library keeps no edits to series details yet",
    });
  },
  libraryFilterChoices: () => ({
    formats: [],
    languages: [],
    tags: [],
    ratesAdult: false,
    keepsBookmarks: false,
    smart: [],
  }),
  categorySeries: () => ({ series: [], next: null }),
  categorySeriesCount: () => 0,
  categorylessSeries: () => ({ series: [], next: null }),
  categorylessSeriesCount: () => 0,
  orientScreen: () => null,
  screenOrientationSupported: () => false,
  changeFullScreen: () => false,
  openBook: () => {
    throw new CommandFailure({
      code: "bookNotFound",
      message: "that book isn't in the library",
    });
  },
  readyBook: () => true,
  listBookFolder: () => null,
  pagePanels: () => null,
  pageCameTooLate: () => false,
  panelExportCapabilities: () => ({ save: true, share: false }),
  previewPanelExport: () => ({ kind: "expired" }),
  discardPanelExport: () => undefined,
  savePanelExport: () => "expired",
  sharePanelExport: () => "unavailable",
  dropReadyBook: () => undefined,
  croppedPagePaths: (paths, crop) =>
    paths.map((path) => `${path}${CROP_SUFFIXES[crop]}`),
  readingRestored: () => null,
  pageShown: () => null,
  turnedPastEnd: () => null,
  closeBook: () => null,
  readingHistory: () => ({ entries: [], next: null }),
  removeFromHistory: () => null,
  restoreToHistory: () => null,
  clearHistory: () => null,
  restoreHistory: () => null,
  readingWeek: () => NOTHING_READ_THIS_WEEK,
  readingTimeBetween: () => 0,
  bookReadTime: () => 0,
  readingSummary: () => null,
  bookSessions: () => null,
  historySeries: () => [],
  libraryListing: () => NEW_LIBRARY_LISTING,
  setLibraryListing: () => null,
  libraryTabs: () => [...NEW_LIBRARY_TABS],
  librarySpellingSuggestion: () => null,
  missingLibraryFolders: () => [],
  waitingLibraryFolders: () => [],
  seriesMissingFolder: () => null,
  bookMissingFolder: () => null,
  libraryHiddenSeriesCount: () => 0,
  showMissingLibraryFolder: () => null,
  relocateLibraryFolder: () => null,
  signInToLibraryFolder: () => "cancelled",
  showSeriesInFolder: () => null,
  showLibraryFolderInFileManager: () => null,
  showBookInFolder: () => null,
  setLibraryTabs: () => null,
  libraryTags: () => [],
  renameLibraryTag: () => null,
  renameLibraryTagUndoable: () => 1,
  removeLibraryTag: () => [],
  renameLibraryCategory: () => ({ kind: "renamed" }),
  renameLibraryCategoryUndoable: () => ({ kind: "renamed", undo: 1 }),
  removeLibraryCategory: () => null,
  setScreenshotMode: () => undefined,
  getScreenshotMode: () => false,
  standInNumbers: (asked) => asked.map(({ kind }) => ({ kind, numbers: [] })),
  libraryAdultContent: () => NEW_ADULT_CONTENT,
  setLibraryAdultContent: () => null,
  libraryView: () => DEFAULT_LIBRARY_VIEW,
  setLibraryView: () => null,
  removeLibraryFolder: () => null,
  cancelLibraryFolderImport: () => null,
  previewRemoval: () => ({ books: 0, files: 0, folders: 0 }),
  removeFromLibrary: () => ({ removedSeries: 0, removedBooks: 0, files: [] }),
  libraryFolderBookCount: () => 0,
  libraryFolderVisibleBookCount: () => 0,
  rescanLibraryFolder: rescanning(() => "folderNotFound"),
  rescanLibraryFolders: () => [],
  libraryFolderScans: folderScans.list,
  forgetFolderScans: folderScans.forget,
  removeBooksOfEmptiedFolder: () => ({ kind: "kept" }),
  foundLibrary: () => null,
  chooseHomeFolder: () => null,
  useFoundLibrary: () => null,
  moveHomeFolder: () => ({ kind: "restarting" }),
  firstLaunchFinished: () => true,
  finishFirstLaunch: () => null,
  setAppLanguage: () => null,
  setScheduledRescans: () => undefined,
  setBookOpen: () => undefined,
  setLearnsReadingSpeed: () => undefined,
  matchSystemBars: () => null,
  matchAndroidAppearance: () => null,
  rememberedTheme: () => null,
  followBackHistory: () => null,
  watchBackSwipes: () => null,
  allowBackSwipe: () => null,
  watchSystemContrast: () => null,
  systemAppLanguage: () => ({ offered: false, tag: null }),
  savedRoute: () => null,
  openingPageShown: () => null,
  watchSystemBoldText: () => null,
  watchSystemReducedMotion: () => null,
  watchSystemReducedTransparency: () => null,
  watchSystemFontScale: () => null,
  systemClock: () => "followsLanguage",
  appLock: () => {
    throw new CommandFailure({
      code: "appLockUnavailable",
      message: "the app lock isn't offered here",
    });
  },
  appLockCovering: () => false,
  turnAppLockOn: () => "turnedOn",
  rememberAppLockWords: () => null,
  turnAppLockOff: () => null,
  chooseLockAfter: () => null,
  updateStatus: refuseUpdateCheck,
  checkForUpdates: refuseUpdateCheck,
  checkForUpdatesIfDue: refuseUpdateCheck,
  setAutomaticUpdateCheck: refuseUpdateCheck,
  snoozeUpdate: refuseUpdateCheck,
  skipUpdate: refuseUpdateCheck,
  openReleasePage: refuseUpdateCheck,
  updateNotices: refuseUpdateCheck,
  turnUpdateNoticesOn: refuseUpdateCheck,
  turnUpdateNoticesOff: refuseUpdateCheck,
  rememberUpdateNoticeWords: refuseUpdateCheck,
  rememberBackupNoticeWords: () => null,
  notificationAccess: () => "notAsked",
  askForNotifications: () => "allowed",
  wallpaperColours: () => null,
  accentColours: () => null,
  captureVolumeKeys: () => null,
  releaseVolumeKeys: () => null,
  copyVersionDetails: () => null,
  openProjectLink: () => null,
  problemReport: () => ({
    code: FAKE_REPORT_CODE,
    version: FAKE_APP_VERSION,
    device: FAKE_DEVICE,
    system: FAKE_SYSTEM,
    log: [],
  }),
  shownProblemReport: () => null,
  copyProblemReport: () => null,
  sendProblemReport: () => ({
    code: FAKE_REPORT_CODE,
    statusKey: FAKE_STATUS_KEY,
  }),
  problemReportStatuses: (reports) =>
    reports.map(({ code }) => ({ code, review: { kind: "received" } })),
  copyProblemReportCode: () => null,
  openProblemReportIssue: () => null,
  captureProblemReportScreenshot: () => {
    throw new CommandFailure({
      code: "internal",
      message: "no screenshot fixture was installed",
    });
  },
  discardProblemReportScreenshot: () => null,
  saveProblemReportWithScreenshot: () => {
    throw new CommandFailure({
      code: "reportNotSaved",
      message: "no saved screenshot is available",
    });
  },
  saveProblemReport: () => ({
    place: { kind: "folder", folder: "~/Downloads" },
    file: "omnileaf-report-2026-10-16.txt",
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
  checkStorage: () => ({
    omnileafBytes: 1_440_000_000,
    cachedPagesBytes: 1_200_000_000,
    coversBytes: 210_000_000,
    freeBytes: 41_000_000_000,
    totalBytes: 128_000_000_000,
    isLow: false,
  }),
  automaticBackups: () => automaticBackupsWith(DEFAULT_AUTOMATIC_BACKUPS),
  changeAutomaticBackups: (settings) =>
    automaticBackupsWith(
      applyBackupSettings(DEFAULT_AUTOMATIC_BACKUPS, settings),
    ),
  backupWork: () => ({ revision: 0, works: [] }),
  takeBackupResult: () => true,
  cancelBackupFetch: () => false,
  chooseBackupsFolder: () => "cancelled",
  backUpNow: () => ({ kind: "written", place: "homeBackups" }),
  saveBackupCopy: () => ({ kind: "cancelled" }),
  chooseBackup: () => ({ kind: "cancelled" }),
  chooseRecentBackup: () => ({ kind: "refused", refusal: "unreadable" }),
  openSealedBackup: () => ({ kind: "expired" }),
  discardChosenBackup: () => undefined,
  restoreBackup: () => ({ kind: "expired" }),
  undoRestore: () => "failed",
  homeBackupMadeOn: () => null,
  chooseHomeBackup: () => ({
    file: null,
    madeOn: null,
    skippedNewer: false,
    chosen: { kind: "refused", refusal: "unreadable" },
  }),
  recentBackups: () => [],
  foldersToLink: () => ({ restored: false, folders: [], putOff: false }),
  putOffLinkingFolders: () => null,
  giveUpLinkingFolder: () => null,
  clearCachedPages: () => null,
  clearCovers: () => null,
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

export function onPlatform(platform: Platform): { backend: FakeBackend } {
  return {
    backend: {
      ...DEFAULT_BACKEND,
      appInfo: () => fakeAppInfo(platform),
    },
  };
}

export function viewportOf(page: Page): ViewportSize {
  const viewport = page.viewportSize();
  if (viewport === null) {
    throw new Error("the page has no viewport");
  }
  return viewport;
}

export function skipUnlessPhone(
  page: Page,
  hasTouch: boolean | undefined,
): void {
  test.skip(hasTouch !== true, "a finger swipes");
  test.skip(
    viewportOf(page).width >= MEDIUM_MIN_WIDTH,
    "only phones page between categories",
  );
}

/** Whether a page that takes the phone's form on an upright Android tablet draws in it here. */
export function hasPhoneForm(page: Page, platform: Platform): boolean {
  const { width, height } = viewportOf(page);
  return (
    width < MEDIUM_MIN_WIDTH ||
    (platform === "android" &&
      width < EXPANDED_MIN_WIDTH &&
      height >= MEDIUM_MIN_WIDTH)
  );
}

export const TABLET_ON_ITS_SIDE = { width: 1180, height: 820 } as const;

/** Turns an upright Android tablet on its side, where no page takes the phone's form, and leaves every other screen as it is. */
export async function leavePhoneForm(
  page: Page,
  platform: Platform,
): Promise<void> {
  if (
    viewportOf(page).width >= MEDIUM_MIN_WIDTH &&
    hasPhoneForm(page, platform)
  ) {
    await page.setViewportSize(TABLET_ON_ITS_SIDE);
  }
}

export function screenSizeAt(width: number): ScreenSize {
  if (width >= LARGE_MIN_WIDTH) {
    return "desktop";
  }
  return width >= MEDIUM_MIN_WIDTH ? "tablet" : "phone";
}

export function screenSizeOf(page: Page): ScreenSize {
  return screenSizeAt(viewportOf(page).width);
}

export const LARGEST_TEXT_SCALE = 2;

export async function setTextScale(page: Page, scale: number): Promise<void> {
  await page.addInitScript(
    (css) => {
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = css;
        document.head.append(style);
      });
    },
    `:root { --text-scale: ${String(scale)} !important; }`,
  );
}

/** Sets the phone's font size, which Android's web view draws as a zoom of the type alone and only a mobile Chromium imitates. */
export async function setAndroidFontSize(
  page: Page,
  scale: number,
): Promise<void> {
  await page.addStyleTag({
    content: `html { text-size-adjust: ${String(scale * 100)}%; }`,
  });
  const drawnScale = await page.evaluate((systemScale) => {
    document.documentElement.style.setProperty(
      "--system-font-scale",
      String(systemScale),
    );
    const widthOf = (adjust: string): number => {
      const probe = document.createElement("span");
      probe.textContent = "Text";
      probe.style.cssText = `position: fixed; font-size: 100px; text-size-adjust: ${adjust};`;
      document.body.append(probe);
      const { width } = probe.getBoundingClientRect();
      probe.remove();
      return width;
    };
    return widthOf("inherit") / widthOf("100%");
  }, scale);
  expect(drawnScale, "the browser zooms the type").toBeCloseTo(scale, 1);
  await framesPassed(page);
}

type BrowserName = PlaywrightWorkerOptions["browserName"];

export type Box = NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>;

export async function tokenColour(
  page: Page,
  token: `--${string}`,
  inTheme?: Theme,
): Promise<string> {
  await page.waitForFunction(
    () => document.documentElement.dataset.platform !== undefined,
  );
  return probedColour(page, `var(${token})`, inTheme);
}

export async function literalColour(page: Page, css: string): Promise<string> {
  return probedColour(page, css);
}

async function probedColour(
  page: Page,
  css: string,
  inTheme?: Theme,
): Promise<string> {
  return page.evaluate(
    ([colour, theme]) => {
      const probe = document.createElement("span");
      probe.style.color = colour;
      if (theme !== undefined) {
        probe.dataset.theme = theme;
      }
      document.body.append(probe);
      const computed = getComputedStyle(probe).color;
      probe.remove();
      return computed;
    },
    [css, inTheme] as const,
  );
}

export async function pixelOf(page: Page, colour: string): Promise<number[]> {
  return page.evaluate((value) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) {
      throw new Error("no 2d canvas");
    }
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data];
  }, colour);
}

const RGBA_CHANNELS = 4;

export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: readonly number[];
}

export async function screenshotPixels(
  page: Page,
  clip: Box,
  animations: "allow" | "disabled" = "disabled",
): Promise<Pixels> {
  const png = await page.screenshot({
    clip,
    animations,
    caret: "hide",
  });
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) {
      throw new Error("no 2d canvas");
    }
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    return { width: image.width, height: image.height, rgba: [...data] };
  }, png.toString("base64"));
}

export function pixelAt(pixels: Pixels, x: number, y: number): number[] {
  const start = (y * pixels.width + x) * RGBA_CHANNELS;
  return pixels.rgba.slice(start, start + RGBA_CHANNELS);
}

export async function keepReports(
  page: Page,
  reports: readonly KeptReport[],
): Promise<void> {
  await page.addInitScript((kept) => {
    window.localStorage.setItem("omnileaf.yourReports", kept);
  }, JSON.stringify(reports));
}

export async function leaveAndComeBack(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const state of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", {
        value: state,
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }
  });
}

export async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let tab = 0; tab < MOST_TABS; tab += 1) {
    await page.keyboard.press("Tab");
    if (
      await target.evaluate((element) => element === document.activeElement)
    ) {
      return;
    }
  }
  throw new Error("Tab never reached the control");
}

export async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error("the element has no layout box");
  }
  return box;
}

export async function selectByLongPress(
  page: Page,
  card: Locator,
  releaseAfterMs = 0,
): Promise<void> {
  await page.clock.install();
  await card
    .getByRole("link")
    .first()
    .dispatchEvent("pointerdown", LONG_PRESS_TOUCH);
  await page.clock.runFor(LONGEST_PRESS_MS + releaseAfterMs);
  const picked = card.getByRole("checkbox");
  await picked.dispatchEvent("pointerup", LONG_PRESS_TOUCH);
  await picked.dispatchEvent("click", { detail: 1 });
}

export async function lengthOf(
  page: Page,
  token: `--${string}`,
): Promise<number> {
  return page.evaluate((name) => {
    const probe = document.createElement("div");
    probe.style.blockSize = `var(${name})`;
    probe.style.position = "absolute";
    document.body.append(probe);
    const length = probe.getBoundingClientRect().height;
    probe.remove();
    return length;
  }, token);
}

export function targetOf(
  locator: Locator,
): Promise<{ width: number; height: number }> {
  return locator.evaluate((element) => {
    const drawn = element.getBoundingClientRect();
    const bleed = getComputedStyle(element, "::before");
    const hasBleed = bleed.content !== "none" && bleed.position === "absolute";
    const bleedSize = (size: string) =>
      hasBleed ? Number.parseFloat(size) || 0 : 0;
    return {
      width: Math.max(drawn.width, bleedSize(bleed.width)),
      height: Math.max(drawn.height, bleedSize(bleed.height)),
    };
  });
}

const SETTLE_GRACE_MS = 2000;
const FRAME_WAIT_MS = 50;
const FRAME_LIMIT_MS = 15_000;

/** Ends in a frame told by an observer, which only a drawn frame reaches, since a page whose clock a test installed gets the frames it asks for from that clock, drawn or not. */
function drewTwoFramesBefore(timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(false);
    }, timeoutMs);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        new IntersectionObserver((_, drawn) => {
          drawn.disconnect();
          clearTimeout(timer);
          resolve(true);
        }).observe(document.documentElement);
      });
    });
  });
}

async function drewTwoFramesWithin(
  page: Page,
  pageTimeoutMs: number,
): Promise<boolean> {
  const stopWaiting = new AbortController();
  try {
    return await Promise.race([
      page.evaluate(drewTwoFramesBefore, pageTimeoutMs),
      delay(FRAME_LIMIT_MS, false, { signal: stopWaiting.signal }),
    ]);
  } finally {
    stopWaiting.abort();
  }
}

export async function isUncovered(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const EDGE_INSET_PX = 2;
    const CORNER_INSET_PX = 1;
    const { left, top, right, bottom } = element.getBoundingClientRect();
    const middleX = (left + right) / 2;
    const middleY = (top + bottom) / 2;
    const points = [
      [middleX, middleY],
      [middleX, top + EDGE_INSET_PX],
      [middleX, bottom - EDGE_INSET_PX],
      [left + EDGE_INSET_PX, middleY],
      [right - EDGE_INSET_PX, middleY],
      [left + CORNER_INSET_PX, top + CORNER_INSET_PX],
      [right - CORNER_INSET_PX, top + CORNER_INSET_PX],
      [left + CORNER_INSET_PX, bottom - CORNER_INSET_PX],
      [right - CORNER_INSET_PX, bottom - CORNER_INSET_PX],
    ] as const;
    return points.every(([x, y]) => {
      const found = document.elementFromPoint(x, y);
      return (
        found !== null && (element.contains(found) || found.contains(element))
      );
    });
  });
}

export function boxesOverlap(one: Box, other: Box): boolean {
  return (
    one.x < other.x + other.width &&
    other.x < one.x + one.width &&
    one.y < other.y + other.height &&
    other.y < one.y + one.height
  );
}

export async function framesPassed(page: Page): Promise<void> {
  if (!(await drewTwoFramesWithin(page, FRAME_LIMIT_MS))) {
    throw new Error(
      `the page drew no frame within ${String(FRAME_LIMIT_MS)} ms`,
    );
  }
}

/** Waits two frames, or a moment when none come, since headless WebKit can stop drawing frames while nothing asks for one. */
export async function framesOrAMomentPassed(page: Page): Promise<void> {
  await drewTwoFramesWithin(page, FRAME_WAIT_MS);
}

/** Headless WebKit can draw no frame after a resize until something asks for one, so the page would never hear its media queries change. */
function drawAfterEachResize(page: Page): void {
  const resize = page.setViewportSize.bind(page);
  page.setViewportSize = async (size) => {
    await resize(size);
    if (!(await drewTwoFramesWithin(page, FRAME_LIMIT_MS))) {
      throw new Error(
        `the page drew no frame within ${String(FRAME_LIMIT_MS)} ms of resizing to ${String(size.width)}x${String(size.height)}`,
      );
    }
  };
}

/** Lists a part bits-ui still holds in its starting style as well, since no animation reports it until the frame its transition begins. */
async function animationsWithin(locator: Locator): Promise<string[]> {
  await framesOrAMomentPassed(locator.page());
  return locator.evaluate((element) => [
    ...element
      .getAnimations({ subtree: true })
      .filter(
        (animation) =>
          animation.timeline === document.timeline &&
          animation.effect?.getComputedTiming().iterations !== Infinity,
      )
      .map((animation) => {
        const target =
          animation.effect instanceof KeyframeEffect
            ? animation.effect.target
            : null;
        const name =
          animation instanceof CSSTransition
            ? animation.transitionProperty
            : animation instanceof CSSAnimation
              ? animation.animationName
              : animation.id;
        return `${name} on ${target?.tagName.toLowerCase() ?? "?"} ${target?.getAttribute("class") ?? ""}`;
      }),
    ...(element.closest("[data-starting-style]") === null &&
    element.querySelector("[data-starting-style]") === null
      ? []
      : ["a part still held in its starting style"]),
  ]);
}

/** Waits for the frame bits-ui ends a starting style in, which a browser that has only just started can take seconds to draw on a busy machine, and which finishing animations doesn't bring about. */
async function startingStyleLetGo(locator: Locator): Promise<void> {
  const isHeld = await locator.evaluate(
    (element) =>
      element.closest("[data-starting-style]") !== null ||
      element.querySelector("[data-starting-style]") !== null,
  );
  if (isHeld) {
    await framesPassed(locator.page());
  }
}

/** Ends whatever moves in a part right now without waiting for a frame, which a test that holds the page's clock never gets. */
export async function finishAnimationsWithin(locator: Locator): Promise<void> {
  await locator.evaluate((element) => {
    for (const animation of element.getAnimations({ subtree: true })) {
      if (
        animation.timeline === document.timeline &&
        animation.effect?.getComputedTiming().iterations !== Infinity
      ) {
        animation.finish();
      }
    }
  });
}

/** Waits until an Android page's glyph artwork is attached, or has failed and the old shapes show, so no picture or check catches its glyphs blank. */
export async function androidArtworkInPlace(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const root = document.documentElement;
          return (
            root.dataset.platform !== "android" ||
            root.dataset.androidArtwork === "attached" ||
            root.dataset.androidArtwork === "missing"
          );
        }),
      { message: "Android's glyph artwork is in place" },
    )
    .toBe(true);
}

/** Finishes whatever moves after a grace period, including a transition a part held in its starting style begins later, since headless WebKit can stop advancing its animations, and even its frames, while nothing asks for one; a spinner's endless turn has no end to wait for. */
export async function settle(locator: Locator): Promise<void> {
  try {
    await expect
      .poll(() => animationsWithin(locator), { timeout: SETTLE_GRACE_MS })
      .toEqual([]);
  } catch {
    await startingStyleLetGo(locator);
    await expect
      .poll(async () => {
        await finishAnimationsWithin(locator);
        return animationsWithin(locator);
      })
      .toEqual([]);
  }
  await locator.page().evaluate(async () => {
    await document.fonts.ready;
  });
}

type RoleOrTag = string;
type TransitionedProperty = string;
type TransitionNote = `${RoleOrTag} ${TransitionedProperty}`;

function noteTransitions(): void {
  document.addEventListener("transitionrun", (event) => {
    if (event.target instanceof Element) {
      const root = document.documentElement;
      const roleOrTag: RoleOrTag =
        event.target.getAttribute("role") ?? event.target.tagName.toLowerCase();
      const note: TransitionNote = `${roleOrTag} ${event.propertyName}`;
      root.dataset.transitions = `${root.dataset.transitions ?? ""}${note},`;
    }
  });
}

export async function watchTransitions(
  page: Page,
): Promise<() => Promise<TransitionNote[]>> {
  await page.addInitScript(noteTransitions);
  await page.evaluate(noteTransitions);
  return () =>
    page.evaluate(() =>
      (document.documentElement.dataset.transitions ?? "")
        .split(",")
        .filter((note): note is TransitionNote => note.includes(" ")),
    );
}

export function transitionsOf(
  locator: Locator,
): Promise<TransitionedProperty[]> {
  return locator.evaluate((element) =>
    element
      .getAnimations()
      .flatMap((animation) =>
        animation instanceof CSSTransition
          ? [animation.transitionProperty]
          : [],
      ),
  );
}

export const APP_PAGES = [
  "/",
  "/browse",
  "/history",
  "/settings",
  "/settings/library",
  "/settings/appearance",
  "/settings/reading",
  "/settings/general",
  "/settings/general/language",
  "/settings/advanced",
  "/settings/backups",
  "/settings/about",
  "/settings/about/licences",
  "/settings/about/report",
  "/settings/about/reports",
  "/settings/privacy/permissions",
  "/search",
  "/series/0190a3e4-0000-8000-8000-00000000000f",
  "/read/0190a3e4-0000-8000-8000-00000000000f",
] as const;

/** Waits for the page itself, as a book's address first shows a heading of its own while the book opens. */
export async function appPageShown(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("main[aria-busy=true]")).toHaveCount(0);
}

type Violations = Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"];

function runningAnimations(page: Page): Promise<string[]> {
  return page.evaluate(() => [
    ...document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === "running" &&
          animation.timeline === document.timeline &&
          animation.effect?.getComputedTiming().iterations !== Infinity,
      )
      .map((animation) => {
        const name =
          animation instanceof CSSTransition
            ? `transition of ${animation.transitionProperty}`
            : animation instanceof CSSAnimation
              ? `animation ${animation.animationName}`
              : `animation ${animation.id}`;
        const target =
          animation.effect instanceof KeyframeEffect
            ? animation.effect.target
            : null;
        const targetName =
          target === null
            ? "no element"
            : [target.tagName.toLowerCase(), ...target.classList].join(".");
        return `${name} on ${targetName}`;
      }),
    ...(document.querySelector("[data-starting-style]") === null
      ? []
      : ["a part still held in its starting style"]),
  ]);
}

const PAGE_ZOOM_RULE_LEFT_TO_THE_SYSTEM = "meta-viewport";

/** Waits out animations that end first, a part bits-ui still holds in its starting style before its fade begins, and the frame WebKit needs to draw a finished fade's end, since axe reads colours mid-fade as they are. */
export async function accessibilityViolations(page: Page): Promise<Violations> {
  await expect
    .poll(() => runningAnimations(page), {
      message: "animations still running before the axe check",
    })
    .toEqual([]);
  await framesPassed(page);
  const results = await new AxeBuilder({ page })
    .disableRules([PAGE_ZOOM_RULE_LEFT_TO_THE_SYSTEM])
    .analyze();
  return results.violations;
}

export async function selectedByDoubleClick(
  page: Page,
  target: Locator,
): Promise<string> {
  await target.scrollIntoViewIfNeeded();
  const point = await target.evaluate((element) => {
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
      const offset = node.textContent?.search(/\S/) ?? -1;
      if (offset >= 0) {
        const range = document.createRange();
        range.setStart(node, offset);
        range.setEnd(node, offset + 1);
        const { x, y, width, height } = range.getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2 };
      }
    }
    throw new Error("the element shows no text");
  });
  await page.mouse.dblclick(point.x, point.y);
  return page.evaluate(() => getSelection()?.toString() ?? "");
}

async function markReaderGuideSeen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    for (const direction of ["leftToRight", "rightToLeft"]) {
      localStorage.setItem(`omnileaf.readerGuide.${direction}`, "seen");
    }
  });
}

async function answeredOr<Answer>(
  ask: () => Answer | Promise<Answer>,
  fallback: Answer,
): Promise<Answer> {
  try {
    return await ask();
  } catch {
    return fallback;
  }
}

/** Numbers the names a test's backend holds as the engine numbers a library's, so the screens show them as they would. */
async function numberHeldNames(
  backend: FakeBackend,
  kept: SampleStandIns,
): Promise<void> {
  const tags = await answeredOr(() => backend.libraryTags(), []);
  const choiceTags = await answeredOr(
    async () => (await backend.libraryFilterChoices()).tags,
    [],
  );
  const categories = await answeredOr(() => backend.libraryCategories(), []);
  const folders = await answeredOr(
    async () => (await backend.libraryFolders(null)).folders,
    [],
  );
  const missing = await answeredOr(() => backend.missingLibraryFolders(), []);
  const held = [
    ["tag", [...tags.map(({ name }) => name), ...choiceTags]],
    ["category", categories.map(({ id }) => id)],
  ] as const;
  for (const [kind, names] of held) {
    kept.keepOnly(kind, names);
    kept.number(kind, names);
  }
  kept.number(
    "folder",
    [...folders, ...missing.map(({ folder }) => folder)].flatMap(
      ({ name, location }) => [name, ...placeParts(location)],
    ),
  );
}

/** Gives each page a stand-in table of its own unless the test brings one, so no number carries from one test to the next. */
function withOwnStandIns(backend: FakeBackend): FakeBackend {
  if (backend.standInNumbers !== DEFAULT_BACKEND.standInNumbers) {
    return backend;
  }
  const kept = new SampleStandIns();
  return {
    ...backend,
    standInNumbers: async (asked) => {
      await numberHeldNames(backend, kept);
      return asked.map(({ kind, names }) => {
        kept.number(kind, names);
        return { kind, numbers: kept.numbersOf(kind, names) };
      });
    },
  };
}

export async function openFakeApp(
  context: BrowserContext,
  backend: FakeBackend,
  { hasSeenReaderGuide = true }: { hasSeenReaderGuide?: boolean } = {},
): Promise<Page> {
  const page = await context.newPage();
  drawAfterEachResize(page);
  if (hasSeenReaderGuide) {
    await markReaderGuideSeen(page);
  }
  tellScansTo(page);
  await installFakeBackend(page, withOwnStandIns(backend));
  return page;
}

/** Its pages are timed, so nothing may be attached to them. */
const SPEED_PROJECT = "speed";

/** Puts the covers a page opens with in their places at once, as a test that measures or presses them means them at rest. */
async function finishArrivals(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const { animate } = Element.prototype as {
      animate: (
        this: Element,
        ...args: Parameters<Element["animate"]>
      ) => Animation;
    };
    Element.prototype.animate = function finishing(keyframes, options) {
      const animation = animate.call(this, keyframes, options);
      if (animation.id === "covers-arrive") {
        animation.finish();
      }
      return animation;
    };
  });
}

export const test = base.extend<{
  backend: FakeBackend;
  watchesArrivals: boolean;
  hasSeenReaderGuide: boolean;
  platform: Platform | undefined;
}>({
  backend: [DEFAULT_BACKEND, { option: true }],
  watchesArrivals: [false, { option: true }],
  hasSeenReaderGuide: [true, { option: true }],
  platform: [undefined, { option: true }],
  page: async (
    {
      page,
      backend,
      watchesArrivals,
      hasSeenReaderGuide,
      platform,
      browserName,
    },
    use,
    testInfo,
  ) => {
    const canWatch =
      browserName === "chromium" && testInfo.project.name !== SPEED_PROJECT;
    const explainStuckPage = canWatch
      ? await watchForAStuckPage(page)
      : undefined;
    drawAfterEachResize(page);
    if (!watchesArrivals) {
      await finishArrivals(page);
    }
    if (hasSeenReaderGuide) {
      await markReaderGuideSeen(page);
    }
    tellScansTo(page);
    await installFakeBackend(
      page,
      withOwnStandIns(
        platform === undefined
          ? backend
          : { ...backend, appInfo: () => fakeAppInfo(platform) },
      ),
    );
    await use(page);
    if (testInfo.status !== testInfo.expectedStatus) {
      const stuck = await explainStuckPage?.();
      if (stuck !== undefined) {
        throw new Error(stuck);
      }
    }
  },
});

interface Webview {
  readonly browserName: BrowserName;
  readonly hasTouch: boolean;
}

/** Android's WebView and Windows' WebView2 are Chromium, while iOS's and macOS's WKWebView and Linux's WebKitGTK are WebKit, so the one desktop interface ships in both engines. */
const WEBVIEWS = {
  android: { browserName: "chromium", hasTouch: true },
  ios: { browserName: "webkit", hasTouch: true },
  windows: { browserName: "chromium", hasTouch: false },
  macos: { browserName: "webkit", hasTouch: false },
  linux: { browserName: "webkit", hasTouch: false },
} as const satisfies Record<Platform, Webview>;

const PLATFORMS = Object.keys(WEBVIEWS).filter(
  (key): key is Platform => key in WEBVIEWS,
);

export function platformsShownBy({
  browserName,
  hasTouch,
}: Pick<Webview, "browserName" | "hasTouch">): Platform[] {
  return PLATFORMS.filter(
    (platform) =>
      WEBVIEWS[platform].browserName === browserName &&
      WEBVIEWS[platform].hasTouch === hasTouch,
  );
}

function enginesShipping(shown: Interface): BrowserName[] {
  return [
    ...new Set(
      PLATFORMS.filter((platform) => interfaceOf(platform) === shown).map(
        (platform) => WEBVIEWS[platform].browserName,
      ),
    ),
  ];
}

export function testOnlyInItsWebview(platform: Platform): void {
  const engines = enginesShipping(interfaceOf(platform));
  test.skip(
    ({ browserName }) => !engines.includes(browserName),
    `${platform} shows the interface in ${engines.join(" and ")}`,
  );
}

export { expect };
