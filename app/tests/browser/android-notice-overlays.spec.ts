import type { Locator, Page } from "@playwright/test";

import type {
  LibraryCategory,
  SeriesDetails,
  StorageUse,
} from "../../src/lib/ipc/bindings.ts";
import { WRITE_REFUSED } from "./failed-actions.ts";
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
import {
  NOT_STARTED,
  readerBook,
  READER_MORE,
  servePages,
} from "./reader-book.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const GIGABYTE = 1_000_000_000;
const SCREENS = [
  { width: 360, height: 640 },
  { width: 412, height: 892 },
] as const;
const [SMALL_PHONE] = SCREENS;
const NARROWEST = { width: 320, height: 640 };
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

test.use({
  backend: {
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
  } satisfies FakeBackend,
});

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

interface Overlay {
  readonly name: string;
  readonly place: "app" | "reader";
  readonly path?: string;
  readonly open: (page: Page) => Promise<void>;
  readonly shown: (page: Page) => Locator;
}

async function openReadingSettings(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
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
    await page.getByRole("button", { name: "Light", exact: true }).click();
  },
  shown: (page) => page.getByRole("dialog", { name: /^Light/ }),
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
  {
    name: "a sheet in the reader",
    place: "reader",
    open: openReadingSettings,
    shown: (page) => page.getByRole("dialog", { name: "Reading settings" }),
  },
  {
    name: "the reader's book menu",
    place: "reader",
    open: async (page) => {
      await page.getByRole("button", { name: READER_MORE }).click();
    },
    shown: (page) => page.getByRole("dialog"),
  },
  {
    name: "the reader's Jump to a book",
    place: "reader",
    open: async (page) => {
      await page.getByRole("button", { name: /Jump to a book/ }).click();
    },
    shown: (page) => page.getByRole("dialog", { name: "Jump to a book" }),
  },
  READER_LIGHT,
  {
    name: "the reader's Jump to page",
    place: "reader",
    open: async (page) => {
      await page.getByRole("button", { name: READER_MORE }).click();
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
  await page.goto(SERIES_PAGE);
  if (timing === "before it opens") {
    storageAnswer.resolve(LOW);
    await noticeAtRest(page);
  } else {
    storageAnswer.resolve(PLENTY);
  }
  await page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(`${SERIES_TITLE} v01`) })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  ).toBeVisible();
  if (timing === "while it is open") {
    await page.getByRole("button", { name: "Bookmark this page" }).click();
  }
}

function letTheNoticeArrive(overlay: Overlay): void {
  if (overlay.place === "app") {
    storageAnswer.resolve(LOW);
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

    for (const overlay of [SERIES_MENU, DIALOG]) {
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
