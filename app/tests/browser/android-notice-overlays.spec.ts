import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import type {
  LibraryCategory,
  MissingFolder,
  SavedProblemReport,
  SeriesDetails,
  StorageUse,
} from "../../src/lib/ipc/bindings.ts";
import {
  expectTheNoticeToLapse,
  refused,
  WRITE_REFUSED,
} from "./failed-actions.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { entry, seriesTitle } from "./history-entries.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import { croppingBackend, GENERATION, PNG_BASE64 } from "./panel-export.ts";
import {
  NOT_STARTED,
  pressControl,
  readerBook,
  READER_MORE,
  servePages,
  tallStripBook,
} from "./reader-book.ts";
import { arriveToCapture, takeReportPicture } from "./report-picture.ts";
import {
  freshSampleLibraryOn,
  serveSampleArt,
  settleOnceAnswered,
} from "./screens.ts";
import { sampleSeries } from "./series-catalog.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const GIGABYTE = 1_000_000_000;
const SCREENS = [
  { width: 360, height: 640 },
  { width: 412, height: 892 },
] as const;
const [SMALL_PHONE] = SCREENS;
const NARROWEST = { width: 320, height: 640 };
const TALLER_PHONE = { width: 360, height: 740 };
const EVERY_SIZE = [
  ...SCREENS.map((screen) => ({ screen, scale: 1 })),
  { screen: NARROWEST, scale: LARGEST_TEXT_SCALE },
];
const NOTICE_SECONDS = 30;
const SECOND_MS = 1000;
const LOW: StorageUse = {
  omnileafBytes: 1.44 * GIGABYTE,
  cachedPagesBytes: 1.2 * GIGABYTE,
  coversBytes: 0.21 * GIGABYTE,
  freeBytes: 1.1 * GIGABYTE,
  totalBytes: 128 * GIGABYTE,
  isLow: true,
};
const PLENTY: StorageUse = {
  ...LOW,
  freeBytes: 64 * GIGABYTE,
  isLow: false,
};
const DETAILS = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: { fromFile: [], edited: null },
  tags: { fromFile: [], edited: null },
  summary: { fromFile: null, edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} satisfies SeriesDetails;
const CATEGORIES = Array.from({ length: 12 }, (_, index) => ({
  id: `category-${String(index + 1)}`,
  name: `Sample category ${String(index + 1)}`,
})) as LibraryCategory[];
const SERIES_PAGE = `/series/${SERIES_ID}`;
const TIMINGS = ["before it opens", "while it is open"] as const;
type Timing = (typeof TIMINGS)[number];

const shelf = new FakeShelf(
  Array.from({ length: 12 }, () => ({ state: "notStarted" })),
);
const library = sampleSeries(30);

let storageAnswer = Promise.withResolvers<StorageUse>();
let bookmarkAnswer = Promise.withResolvers<null>();
let saveAnswer = Promise.withResolvers<SavedProblemReport>();

const BACKEND = {
  ...DEFAULT_BACKEND,
  ...shelf.backend(),
  checkStorage: () => storageAnswer.promise,
  bookmarkPages: () => bookmarkAnswer.promise,
  keepsDetailEdits: () => true,
  seriesDetails: () => DETAILS,
  librarySeries: () => ({ series: library, next: null }),
  librarySeriesCount: () => library.length,
  libraryCategories: () => CATEGORIES,
  categorySeriesCount: () => 1,
  openBook: (id) => ({
    ...readerBook(NOT_STARTED),
    id,
    series: SERIES_ID,
    seriesTitle: SERIES_TITLE,
    bookmarkedPages: [],
  }),
} satisfies FakeBackend;
const FOLDER = {
  id: "5a4d1e00-0000-4000-8002-000000000001",
  kind: "linked",
  name: "Sample folder",
  location: "/media/Sample folder",
  isAvailable: true,
} as const;
const sample = freshSampleLibraryOn("android", {
  backups: "recent",
  restore: "password",
});

test.use({ backend: BACKEND });

function notice(page: Page): Locator {
  return page.locator("[data-sonner-toast][data-removed='false'] > div");
}

async function noticeAtRest(page: Page): Promise<void> {
  await expect(notice(page)).toBeVisible();
  await settle(notice(page).locator(".."));
}

/** What of `overlay` something else lies over, by its controls and its words, once each is scrolled as near the middle as its list allows. */
function coveredIn(overlay: Locator): Promise<string[]> {
  return overlay.evaluate((element) => {
    const CONTROLS =
      "button, a[href], input, [role^=menuitem], [role=option], [role=radio], [role=switch], [role=combobox], [role=slider]";
    const saysWords = (part: Element): boolean =>
      [...part.childNodes].some(
        (node) =>
          node.nodeType === Node.TEXT_NODE && node.textContent?.trim() !== "",
      );
    const parts = [...element.querySelectorAll<HTMLElement>("*")].filter(
      (part) => {
        const box = part.getBoundingClientRect();
        return (
          (part.matches(CONTROLS) || saysWords(part)) &&
          box.width > 1 &&
          box.height > 1 &&
          part.closest("[aria-hidden=true], [inert]") === null
        );
      },
    );
    if (!parts.some((part) => part.matches(CONTROLS))) {
      throw new Error("the overlay has no controls");
    }
    return parts.flatMap((part) => {
      part.scrollIntoView({ block: "center", behavior: "instant" });
      const box = part.getBoundingClientRect();
      const found = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      return found !== null && element.contains(found)
        ? []
        : [
            `${part.getAttribute("aria-label") ?? part.textContent.trim()} under ${found?.outerHTML.slice(0, 120) ?? "nothing"}`,
          ];
    });
  });
}

/** Which points of a control something else lies over where it stands, nothing scrolled: its middle and the middle of each edge. */
function coveredWhereItStands(control: Locator): Promise<string[]> {
  return control.evaluate((element) => {
    const EDGE_INSET_PX = 2;
    const box = element.getBoundingClientRect();
    const middle = {
      x: box.left + box.width / 2,
      y: box.top + box.height / 2,
    };
    return [
      { name: "middle", ...middle },
      { name: "top", ...middle, y: box.top + EDGE_INSET_PX },
      { name: "bottom", ...middle, y: box.bottom - EDGE_INSET_PX },
      { name: "left", ...middle, x: box.left + EDGE_INSET_PX },
      { name: "right", ...middle, x: box.right - EDGE_INSET_PX },
    ].flatMap(({ name, x, y }) => {
      const found = document.elementFromPoint(x, y);
      return found !== null && element.contains(found) ? [] : [name];
    });
  });
}

/** The app's own text size over the phone's, which the web view draws as a zoom of the type alone. */
interface AndroidTextSize {
  readonly app: "system" | "larger" | "largest";
  readonly phone: number;
}

async function growTextLikeAndroid(
  page: Page,
  { app, phone }: AndroidTextSize,
): Promise<void> {
  await page.addInitScript(
    ([size, css]) => {
      localStorage.setItem("omnileaf.textSize", size);
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = css;
        document.head.append(style);
      });
    },
    [app, `html { text-size-adjust: ${String(phone)}%; }`] as const,
  );
}

async function holdTheSheetAsItLeaves(sheet: Locator): Promise<void> {
  await sheet.evaluate((element) => {
    element.addEventListener("transitionrun", ({ target }) => {
      if (target === element) {
        for (const motion of element.getAnimations()) {
          motion.pause();
        }
      }
    });
  });
}

interface Overlay {
  readonly name: string;
  readonly place: "app" | "reader" | "report";
  readonly path?: string;
  readonly open: (page: Page) => Promise<void>;
  readonly shown: (page: Page) => Locator;
}

async function openReadingSettings(page: Page): Promise<void> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await settle(page.getByRole("dialog", { name: "Reading settings" }));
}

const PRESET: Overlay = {
  name: "a drop-down in a sheet",
  place: "reader",
  open: async (page) => {
    await openReadingSettings(page);
    await page.getByRole("combobox", { name: "Preset", exact: true }).click();
  },
  shown: (page) => page.getByRole("listbox", { name: "Preset" }),
};

const SERIES_MENU: Overlay = {
  name: "a series' menu",
  place: "app",
  path: SERIES_PAGE,
  open: async (page) => {
    await page
      .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
      .click();
  },
  shown: (page) => page.getByRole("menu"),
};

const DIALOG: Overlay = {
  name: "a dialog",
  place: "app",
  path: SERIES_PAGE,
  open: async (page) => {
    await page
      .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
      .click();
    await page.getByRole("menuitem", { name: "Edit details…" }).click();
    await page.getByRole("textbox", { name: "Title" }).fill("Sample title");
    await page.getByRole("button", { name: "Close" }).click();
  },
  shown: (page) => page.getByRole("alertdialog"),
};

const READER_LIGHT: Overlay = {
  name: "the reader's Light pop-up",
  place: "reader",
  open: async (page) => {
    await pressControl(
      page.getByRole("button", { name: "Light", exact: true }),
    );
  },
  shown: (page) => page.getByRole("dialog", { name: /^Light/ }),
};

const READING_SETTINGS: Overlay = {
  name: "a sheet in the reader",
  place: "reader",
  open: openReadingSettings,
  shown: (page) => page.getByRole("dialog", { name: "Reading settings" }),
};

/** Clicks by script rather than taps, since the tallest notice lies over the reader's own bar. */
const READING_SETTINGS_BY_SCRIPT: Overlay = {
  ...READING_SETTINGS,
  open: async (page) => {
    await page
      .getByRole("button", { name: "Reading settings", exact: true })
      .dispatchEvent("click");
  },
};

const OVERLAYS: readonly Overlay[] = [
  PRESET,
  {
    name: "a drop-down low in a sheet",
    place: "reader",
    open: async (page) => {
      await openReadingSettings(page);
      await page.getByRole("combobox", { name: "Reading mode" }).click();
    },
    shown: (page) => page.getByRole("listbox", { name: "Reading mode" }),
  },
  READING_SETTINGS,
  {
    name: "the reader's book menu",
    place: "reader",
    open: async (page) => {
      await pressControl(page.getByRole("button", { name: READER_MORE }));
    },
    shown: (page) => page.getByRole("dialog"),
  },
  {
    name: "the reader's Jump to a book",
    place: "reader",
    open: async (page) => {
      await pressControl(page.getByRole("button", { name: /Jump to a book/ }));
    },
    shown: (page) => page.getByRole("dialog", { name: "Jump to a book" }),
  },
  READER_LIGHT,
  {
    name: "the reader's Jump to page",
    place: "reader",
    open: async (page) => {
      await pressControl(page.getByRole("button", { name: READER_MORE }));
      await panelAtRest(page);
      await page.getByRole("menuitem", { name: "Jump to page" }).click();
    },
    shown: (page) => page.getByRole("dialog", { name: "Jump to page" }),
  },
  {
    name: "a page menu",
    place: "app",
    path: "/",
    open: async (page) => {
      await page.getByRole("button", { name: "More for the library" }).click();
    },
    shown: (page) => page.getByRole("menu"),
  },
  SERIES_MENU,
  {
    name: "a card's menu",
    place: "app",
    path: SERIES_PAGE,
    open: async (page) => {
      await page
        .getByRole("button", { name: `More for ${shelf.titleOf(0)}` })
        .click();
    },
    shown: (page) => page.getByRole("dialog", { name: shelf.titleOf(0) }),
  },
  {
    name: "the view options",
    place: "app",
    path: "/",
    open: async (page) => {
      await page.getByRole("button", { name: "View options" }).click();
    },
    shown: (page) => page.getByRole("dialog", { name: "View options" }),
  },
  DIALOG,
  {
    name: "a dialog of choices",
    place: "app",
    path: "/settings/library/tabs",
    open: async (page) => {
      await page.getByRole("button", { name: /^The library opens on/ }).click();
    },
    shown: (page) => page.getByRole("dialog", { name: "The library opens on" }),
  },
  {
    name: "a sheet",
    place: "app",
    path: "/",
    open: async (page) => {
      await page.getByRole("button", { name: /^Sort and filter/ }).click();
    },
    shown: (page) => page.getByRole("dialog", { name: "Sort and filter" }),
  },
];

const ADD_PERSON: Overlay = {
  name: "Add a person",
  place: "app",
  path: SERIES_PAGE,
  open: async (page) => {
    await page
      .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
      .click();
    await page.getByRole("menuitem", { name: "Edit details…" }).click();
    await page
      .getByRole("button", { name: "Add a person", exact: true })
      .click();
  },
  shown: (page) => page.getByRole("dialog", { name: "Add a person" }),
};

const SCREENSHOT_CHECK: Overlay = {
  name: "the report's screenshot check",
  place: "report",
  open: async (page) => {
    await page.getByRole("button", { name: "Preview screenshot" }).click();
  },
  shown: (page) => page.getByRole("dialog", { name: "Check screenshot" }),
};

/** Clicks by script rather than taps, since a tall notice may lie over the reader's own bar. */
async function openCropByScript(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: READER_MORE }).dispatchEvent("click");
  await settle(page.getByRole("dialog"));
  await page
    .getByRole("menuitem", { name: "Save a panel" })
    .dispatchEvent("click");
  const dialog = page.getByRole("dialog", { name: "Save a panel" });
  await expect(
    dialog.getByRole("button", { name: "Top left corner" }),
  ).toBeVisible();
  await settle(dialog);
  return dialog;
}

const MISSING_FOLDER = {
  folder: { ...FOLDER, location: "nas › shelf", isAvailable: false },
  problem: { kind: "needsSignIn", share: { server: "nas", name: "nas/shelf" } },
  hiddenSeries: 4,
  isShownAnyway: false,
} as MissingFolder;
const FOLDER_AWAY = {
  ...BACKEND,
  missingLibraryFolders: () => [MISSING_FOLDER],
  libraryHiddenSeriesCount: () => MISSING_FOLDER.hiddenSeries,
  signInToLibraryFolder: refused,
} satisfies FakeBackend;
const FOLDER_UNREACHABLE = {
  ...FOLDER_AWAY,
  missingLibraryFolders: () => [
    {
      ...MISSING_FOLDER,
      problem: {
        kind: "shareUnreachable",
        share: { server: "nas", name: "nas/shelf" },
      },
    },
  ],
} satisfies FakeBackend;

const NEEDS_ATTENTION: Overlay = {
  name: "Needs attention",
  place: "app",
  path: "/",
  open: async (page) => {
    await page
      .getByRole("button", { name: /need.*attention/i })
      .dispatchEvent("click");
  },
  shown: (page) => page.getByRole("dialog", { name: "Needs attention" }),
};

const CHOOSE_AGAIN: Overlay = {
  name: "Choose again",
  place: "app",
  path: "/",
  open: async (page) => {
    await page
      .getByRole("button", { name: "Choose it again" })
      .first()
      .dispatchEvent("click");
  },
  shown: (page) =>
    page.getByRole("dialog", { name: `Choose ${FOLDER.name} again` }),
};

const OTHER_OVERLAYS: readonly {
  readonly backend: FakeBackend;
  readonly prepare?: (page: Page) => Promise<void>;
  readonly overlays: readonly Overlay[];
}[] = [
  { backend: FOLDER_AWAY, overlays: [NEEDS_ATTENTION] },
  { backend: FOLDER_UNREACHABLE, overlays: [CHOOSE_AGAIN] },
  {
    backend: BACKEND,
    overlays: [ADD_PERSON],
  },
  {
    backend: {
      ...BACKEND,
      ...new SectionShelf([...volumes(1, 2), ...chapters(13, 14)]).backend(),
      checkStorage: BACKEND.checkStorage,
    },
    overlays: [
      {
        name: "a series' Sort and filter",
        place: "app",
        path: SERIES_PAGE,
        open: async (page) => {
          await page.getByRole("button", { name: "Sort and filter" }).click();
        },
        shown: (page) => page.getByRole("dialog", { name: "Sort and filter" }),
      },
    ],
  },
  {
    backend: {
      ...BACKEND,
      readingHistory: () => ({
        entries: [
          entry(1, "2026-10-08T21:40:00.000Z", {
            state: "page",
            page: 14,
            pageCount: 192,
          }),
        ],
        next: null,
      }),
    },
    overlays: [
      {
        name: "a History entry's menu",
        place: "app",
        path: "/history",
        open: async (page) => {
          await page
            .getByRole("button", {
              name: `More for ${seriesTitle(1)}, Volume 1`,
            })
            .click();
        },
        shown: (page) => page.getByRole("menu"),
      },
    ],
  },
  {
    backend: {
      ...BACKEND,
      libraryFolders: () => ({ folders: [FOLDER], next: null }),
    },
    overlays: [
      {
        name: "a folder's Reading order",
        place: "app",
        path: "/settings/library",
        open: async (page) => {
          await page
            .getByRole("button", { name: `Reading order for ${FOLDER.name}` })
            .click();
        },
        shown: (page) => page.getByRole("dialog", { name: "Reading order" }),
      },
    ],
  },
  {
    backend: { ...sample.backend, checkStorage: () => storageAnswer.promise },
    prepare: serveSampleArt,
    overlays: [
      {
        name: "a backup's password",
        place: "app",
        path: "/settings/backups",
        open: async (page) => {
          await page.getByRole("button", { name: "Restore…" }).click();
        },
        shown: (page) =>
          page.getByRole("dialog", { name: "This backup has a password" }),
      },
    ],
  },
  {
    backend: {
      ...sample.backend,
      checkStorage: () => PLENTY,
      captureProblemReportScreenshot: () => PNG_BASE64,
      saveProblemReportWithScreenshot: () => saveAnswer.promise,
    },
    prepare: async (page) => {
      await serveSampleArt(page);
      await page.addInitScript(() => {
        localStorage.setItem(
          "omnileaf.screenshotMode",
          JSON.stringify({ activity: { kind: "on" } }),
        );
      });
    },
    overlays: [SCREENSHOT_CHECK],
  },
  {
    backend: {
      ...croppingBackend(BACKEND),
      openBook: (id) => ({ ...BACKEND.openBook(id), generation: GENERATION }),
    },
    overlays: [
      {
        name: "Save a panel",
        place: "reader",
        open: async (page) => {
          await openCropByScript(page);
        },
        shown: (page) => page.getByRole("dialog", { name: "Save a panel" }),
      },
      {
        name: "Review crop",
        place: "reader",
        open: async (page) => {
          const crop = await openCropByScript(page);
          await crop.getByRole("button", { name: "Review crop" }).click();
        },
        shown: (page) => page.getByRole("dialog", { name: "Review crop" }),
      },
    ],
  },
  {
    backend: {
      ...BACKEND,
      openBook: (id) => ({
        ...BACKEND.openBook(id),
        pages: tallStripBook().pages,
      }),
    },
    prepare: async (page) => {
      await page.addInitScript((series) => {
        localStorage.setItem(`omnileaf.stripFound.${series}`, "seen");
        localStorage.setItem("omnileaf.readerGuide.strip", "seen");
      }, SERIES_ID);
    },
    overlays: [
      {
        name: "Auto scroll speed",
        place: "reader",
        open: async (page) => {
          await page
            .getByRole("button", { name: "Start auto scroll" })
            .dispatchEvent("click");
          await page
            .getByRole("button", { name: /^Auto scroll speed/ })
            .dispatchEvent("click");
        },
        shown: (page) =>
          page.getByRole("dialog", { name: "Auto scroll speed" }),
      },
    ],
  },
];

/** Keeps a failure on screen for as long as the app lets a reader choose. */
async function keepNoticesUpLonger(page: Page): Promise<void> {
  await page.addInitScript((seconds) => {
    localStorage.setItem(
      "omnileaf.undo",
      JSON.stringify({
        isOffered: true,
        windowSeconds: seconds,
        holdsWhileHoveredOrFocused: true,
      }),
    );
  }, NOTICE_SECONDS);
}

async function goToTheReader(page: Page): Promise<void> {
  await page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(`${SERIES_TITLE} v01`) })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  ).toBeVisible();
  if (
    await page.getByRole("button", { name: "Show the controls" }).isVisible()
  ) {
    await page.keyboard.press("m");
  }
}

async function goTo(
  page: Page,
  overlay: Overlay,
  timing: Timing,
): Promise<void> {
  if (overlay.place === "app") {
    await page.goto(overlay.path ?? "/");
    if (timing === "before it opens") {
      storageAnswer.resolve(LOW);
      await noticeAtRest(page);
    }
    return;
  }
  if (overlay.place === "report") {
    await page.goto("/settings/about/report");
    await page
      .getByRole("button", { name: english.report_screenshot_add })
      .click();
    await arriveToCapture(page, /\/$/u);
    await settleOnceAnswered(page);
    const check = await takeReportPicture(page);
    await check.getByRole("button", { name: "Use screenshot" }).click();
    await page.getByRole("button", { name: "Save as a file" }).click();
    if (timing === "before it opens") {
      letTheNoticeArrive(overlay);
      await noticeAtRest(page);
    }
    return;
  }
  await page.goto(SERIES_PAGE);
  if (timing === "before it opens") {
    storageAnswer.resolve(LOW);
    await noticeAtRest(page);
  } else {
    storageAnswer.resolve(PLENTY);
  }
  await goToTheReader(page);
  if (timing === "while it is open") {
    await pressControl(
      page.getByRole("button", { name: "Bookmark this page" }),
    );
  }
}

function letTheNoticeArrive(overlay: Overlay): void {
  if (overlay.place === "app") {
    storageAnswer.resolve(LOW);
  } else if (overlay.place === "report") {
    saveAnswer.resolve({
      place: { kind: "folder", folder: "Downloads" },
      file: "report.zip",
    });
  } else {
    bookmarkAnswer.reject(WRITE_REFUSED);
  }
}

async function openUnderANotice(
  page: Page,
  overlay: Overlay,
  timing: Timing,
): Promise<void> {
  await goTo(page, overlay, timing);
  await overlay.open(page);
  const shown = overlay.shown(page);
  await expect(shown).toBeVisible();
  await settle(shown);
  if (timing === "while it is open") {
    letTheNoticeArrive(overlay);
  }
  await noticeAtRest(page);
}

test.describe(
  "an Android phone's notice and what opens over the page",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's snackbar");
      storageAnswer = Promise.withResolvers<StorageUse>();
      bookmarkAnswer = Promise.withResolvers<null>();
      bookmarkAnswer.promise.catch(() => undefined);
      saveAnswer = Promise.withResolvers<SavedProblemReport>();
      await page.setViewportSize(SMALL_PHONE);
      await keepNoticesUpLonger(page);
      await servePages(page);
    });

    for (const screen of SCREENS) {
      for (const overlay of OVERLAYS) {
        for (const timing of TIMINGS) {
          test(`leaves all of ${overlay.name} to be seen and tapped at ${String(screen.width)}x${String(screen.height)}, with a notice there ${timing}`, async ({
            page,
          }) => {
            await page.setViewportSize(screen);
            await openUnderANotice(page, overlay, timing);

            await expect.poll(() => coveredIn(overlay.shown(page))).toEqual([]);
            const { y } = await boxOf(notice(page));
            expect(y).toBeGreaterThanOrEqual(0);
          });
        }
      }
    }

    for (const overlay of [SERIES_MENU, DIALOG, READING_SETTINGS_BY_SCRIPT]) {
      for (const timing of TIMINGS) {
        test(`leaves all of ${overlay.name} to be seen and tapped on the narrowest phone with the largest text, with a notice there ${timing}`, async ({
          page,
        }) => {
          await page.setViewportSize(NARROWEST);
          await setTextScale(page, LARGEST_TEXT_SCALE);
          await openUnderANotice(page, overlay, timing);

          await expect.poll(() => coveredIn(overlay.shown(page))).toEqual([]);

          await page.keyboard.press("Escape");
          await expect(overlay.shown(page)).toHaveCount(0);
          await expect.poll(() => coveredIn(notice(page))).toEqual([]);
        });
      }
    }

    for (const { screen, text } of [
      { screen: NARROWEST, text: { app: "system", phone: 100 } },
      { screen: NARROWEST, text: { app: "largest", phone: 130 } },
      { screen: SMALL_PHONE, text: { app: "system", phone: 100 } },
      { screen: SMALL_PHONE, text: { app: "system", phone: 115 } },
      { screen: SMALL_PHONE, text: { app: "larger", phone: 100 } },
      { screen: TALLER_PHONE, text: { app: "system", phone: 130 } },
      { screen: TALLER_PHONE, text: { app: "system", phone: 150 } },
      { screen: TALLER_PHONE, text: { app: "largest", phone: 115 } },
    ] as const) {
      const size = `${String(screen.width)}x${String(screen.height)}, the app's text ${text.app} and the phone's at ${String(text.phone)}%`;

      for (const timing of TIMINGS) {
        test(`leaves the field Reading settings opens on clear of a tall notice at ${size}, with a notice there ${timing}`, async ({
          page,
        }) => {
          await page.setViewportSize(screen);
          await growTextLikeAndroid(page, text);
          await openUnderANotice(page, READING_SETTINGS_BY_SCRIPT, timing);
          const preset = page.getByRole("combobox", {
            name: "Preset",
            exact: true,
          });

          await expect.poll(() => coveredWhereItStands(preset)).toEqual([]);

          await page.keyboard.press("Escape");
          await expect(READING_SETTINGS.shown(page)).toHaveCount(0);
          await expect.poll(() => coveredIn(notice(page))).toEqual([]);
        });
      }
    }

    test("keeps an Undo that waits under a sheet, with its whole time once the sheet closes", async ({
      page,
    }) => {
      await page.clock.install();
      await page.setViewportSize(NARROWEST);
      await growTextLikeAndroid(page, { app: "largest", phone: 200 });
      storageAnswer.resolve(PLENTY);
      await page.goto(SERIES_PAGE);
      await page
        .getByRole("button", { name: `Mark ${SERIES_TITLE} read`, exact: true })
        .click();
      await noticeAtRest(page);
      await goToTheReader(page);
      await READING_SETTINGS_BY_SCRIPT.open(page);
      const sheet = READING_SETTINGS.shown(page);
      await settle(sheet);
      await expect.poll(() => coveredIn(sheet)).toEqual([]);
      const undo = notice(page).getByRole("button", { name: "Undo" });

      await page.clock.fastForward(2 * NOTICE_SECONDS * SECOND_MS);
      await page.clock.runFor(SECOND_MS);
      await expect(undo).toHaveCount(1);

      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
      await expect.poll(() => coveredIn(notice(page))).toEqual([]);
      await page.clock.fastForward((NOTICE_SECONDS / 2) * SECOND_MS);
      await expect(undo).toBeVisible();
      await page.clock.fastForward(NOTICE_SECONDS * SECOND_MS);
      await expect(notice(page)).toHaveCount(0);
    });

    for (const { backend, prepare, overlays } of OTHER_OVERLAYS) {
      test.describe(overlays.map(({ name }) => name).join(", "), () => {
        test.use({ backend });

        test.beforeEach(async ({ page }) => {
          sample.startAfresh();
          await prepare?.(page);
        });

        for (const overlay of overlays) {
          for (const { screen, scale } of EVERY_SIZE) {
            for (const timing of TIMINGS) {
              test(`leaves all of ${overlay.name} to be seen and tapped at ${String(screen.width)}x${String(screen.height)}, text at ${String(scale * 100)}%, with a notice there ${timing}`, async ({
                page,
              }) => {
                await page.setViewportSize(screen);
                await setTextScale(page, scale);
                await openUnderANotice(page, overlay, timing);

                await expect
                  .poll(() => coveredIn(overlay.shown(page)))
                  .toEqual([]);
                const { y } = await boxOf(notice(page));
                expect(y).toBeGreaterThanOrEqual(0);
              });
            }
          }
        }
      });
    }

    test.describe("in Needs attention, too short to scroll clear of a notice", () => {
      test.use({ backend: FOLDER_AWAY });

      for (const screen of [SMALL_PHONE, { width: 412, height: 915 }]) {
        const size = `${String(screen.width)}x${String(screen.height)}`;

        async function openTheSheet(page: Page): Promise<Locator> {
          await page.setViewportSize(screen);
          storageAnswer.resolve(PLENTY);
          await page.goto("/");
          await NEEDS_ATTENTION.open(page);
          const sheet = NEEDS_ATTENTION.shown(page);
          await settle(sheet);
          return sheet;
        }

        test(`sets a notice whole above the sheet at ${size}`, async ({
          page,
        }) => {
          await page.setViewportSize(screen);
          await openUnderANotice(page, NEEDS_ATTENTION, "while it is open");
          const sheet = NEEDS_ATTENTION.shown(page);

          await expect
            .poll(async () => {
              const card = await boxOf(notice(page));
              return (await boxOf(sheet)).y - (card.y + card.height);
            })
            .toBeGreaterThanOrEqual(0);

          expect((await boxOf(notice(page))).y).toBeGreaterThanOrEqual(0);
          expect(await coveredIn(notice(page))).toEqual([]);
          expect(await coveredIn(sheet)).toEqual([]);
        });

        test(`shows the failure of the sheet's own button in full as the sheet leaves, at ${size}`, async ({
          page,
        }) => {
          const sheet = await openTheSheet(page);
          await holdTheSheetAsItLeaves(sheet);

          await sheet.getByRole("button", { name: "Sign in" }).tap();

          await noticeAtRest(page);
          await expect(sheet).toHaveAttribute("data-state", "closed");
          await expect.poll(() => coveredIn(notice(page))).toEqual([]);
        });

        test(`lets the failure of the sheet's own button go by itself, at ${size}`, async ({
          page,
        }) => {
          await page.addInitScript(() => {
            localStorage.removeItem("omnileaf.undo");
          });
          await page.clock.install();
          const sheet = await openTheSheet(page);

          await sheet.getByRole("button", { name: "Sign in" }).tap();

          await expectTheNoticeToLapse(page, "Couldn’t sign in");
        });
      }
    });

    for (const overlay of [PRESET, READER_LIGHT]) {
      test(`stops a notice's time while ${overlay.name} is open and gives it back in full after`, async ({
        page,
      }) => {
        await page.clock.install();
        await openUnderANotice(page, overlay, "while it is open");
        const time = 2 * NOTICE_SECONDS * SECOND_MS;

        await page.clock.fastForward(time);
        await page.clock.runFor(SECOND_MS);
        await expect(notice(page)).toBeVisible();

        await page.keyboard.press("Escape");
        await expect(overlay.shown(page)).toHaveCount(0);
        await expect.poll(() => coveredIn(notice(page))).toEqual([]);

        await page.clock.fastForward(time);
        await expect(notice(page)).toHaveCount(0);
      });
    }

    test("says a notice that arrives under a drop-down to a screen reader and leaves the focus in the options", async ({
      page,
    }) => {
      await goTo(page, PRESET, "while it is open");
      await PRESET.open(page);
      await settle(PRESET.shown(page));
      const focused = await page.evaluateHandle(() => document.activeElement);

      letTheNoticeArrive(PRESET);
      await noticeAtRest(page);

      expect(
        await page.evaluate(
          (before) => document.activeElement === before,
          focused,
        ),
      ).toBe(true);
      const said = page
        .getByRole("region", { name: /^Notifications/u })
        .getByRole("listitem");
      await expect(said).toHaveAttribute("aria-live", "assertive");
      await expect(said).toContainText("Couldn’t");
    });

    test("has no accessibility violations with a drop-down open over a notice", async ({
      page,
    }) => {
      await openUnderANotice(page, PRESET, "before it opens");

      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test("draws a control's name above a notice", async ({ page }) => {
      await page.goto("/");
      storageAnswer.resolve(LOW);
      await noticeAtRest(page);

      await notice(page).getByRole("button", { name: "Dismiss" }).hover();

      const name = page.locator("[data-tooltip-content]");
      await expect(name).toBeVisible();
      await settle(name);
      const isOnTop = await name.evaluate((element) => {
        element.style.pointerEvents = "auto";
        const box = element.getBoundingClientRect();
        return element.contains(
          document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height / 2,
          ),
        );
      });
      expect(isOnTop).toBe(true);
    });
  },
);
