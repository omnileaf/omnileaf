import type { Locator, Page } from "@playwright/test";

import type { SeriesDetails } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import {
  BOOK_ID,
  holdControls,
  markStripSeen,
  NOT_STARTED,
  READER_MORE,
  readerBook,
  servePages,
} from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const WIDE = { width: 1024, height: 800 };
const NARROW = { width: 500, height: 800 };
const UPRIGHT = { width: 412, height: 915 };
const ON_ITS_SIDE = { width: 915, height: 412 };
const SHELF = new FakeShelf([{ state: "notStarted" }]);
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
const BACKEND: FakeBackend = {
  ...SHELF.backend(),
  keepsDetailEdits: () => true,
  seriesDetails: () => DETAILS,
  seriesLabels: () => ({
    keepsLabels: true,
    categories: [],
    tags: [],
    suggestedTags: ["Letters"],
  }),
};

type Press = "keyboard" | "touch";

test.use({ viewport: WIDE, hasTouch: true });

async function press(page: Page, control: Locator, how: Press): Promise<void> {
  if (how === "touch") {
    await control.tap();
  } else {
    await control.focus();
    await page.keyboard.press("Enter");
  }
}

async function crossTo(
  page: Page,
  size: typeof WIDE,
  dialog: Locator,
): Promise<void> {
  const before = await dialog.elementHandle();
  await page.setViewportSize(size);
  await expect
    .poll(() => before.evaluate((element) => element.isConnected))
    .toBe(false);
  await expect(dialog).toBeVisible();
  await settle(dialog);
}

function named(page: Page, name: string | RegExp): Locator {
  return page.getByRole("button", { name, exact: true });
}

const SERIES_DIALOGS = [
  {
    title: "Edit details",
    opener: (page: Page) => named(page, "Edit details"),
    whenNarrow: (page: Page) => named(page, `More for ${SERIES_TITLE}`),
  },
  {
    title: "Categories and tags",
    opener: (page: Page) => named(page, "Tags"),
    whenNarrow: (page: Page) => named(page, `Tags for ${SERIES_TITLE}`),
  },
];

test.describe(
  "closing a dialog once the window has changed width",
  { tag: "@native" },
  () => {
    test.describe("on a series", () => {
      test.use({ backend: { ...DEFAULT_BACKEND, ...BACKEND } });

      for (const { title, opener, whenNarrow } of SERIES_DIALOGS) {
        for (const how of ["keyboard", "touch"] as const) {
          test(`gives the focus back to what opened ${title} by ${how}`, async ({
            page,
          }) => {
            const dialog = page.getByRole("dialog", { name: title });
            await page.goto(`/series/${SERIES_ID}`);
            await press(page, opener(page), how);
            await settle(dialog);

            await crossTo(page, NARROW, dialog);
            await crossTo(page, WIDE, dialog);
            await page.keyboard.press("Escape");

            await expect(dialog).toHaveCount(0);
            await expect(opener(page)).toBeFocused();
          });

          test(`gives the focus to what opens ${title} in the new width, after ${how}`, async ({
            page,
          }) => {
            const dialog = page.getByRole("dialog", { name: title });
            await page.goto(`/series/${SERIES_ID}`);
            await press(page, opener(page), how);
            await settle(dialog);

            await crossTo(page, NARROW, dialog);
            await page.keyboard.press("Escape");

            await expect(dialog).toHaveCount(0);
            await expect(whenNarrow(page)).toBeFocused();
          });
        }
      }
    });

    test.describe("in the reader", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          openBook: (id) => ({ ...readerBook(NOT_STARTED), id }),
        },
      });

      for (const how of ["keyboard", "touch"] as const) {
        test(`gives the focus back to the menu that opened Jump to page by ${how}`, async ({
          page,
        }) => {
          const dialog = page.getByRole("dialog", { name: "Jump to page" });
          const more = page.getByRole("button", { name: READER_MORE });
          await markStripSeen(page, {
            "omnileaf.readerGuide.leftToRight": "seen",
            "omnileaf.readerGuide.rightToLeft": "seen",
          });
          await servePages(page);
          await page.goto(`/read/${BOOK_ID}`);
          await expect(more).toBeVisible();
          await holdControls(more);
          await press(page, more, how);
          await press(
            page,
            page.getByRole("menuitem", { name: "Jump to page" }),
            how,
          );
          await settle(dialog);

          await crossTo(page, NARROW, dialog);
          await crossTo(page, WIDE, dialog);
          await page.keyboard.press("Escape");

          await expect(dialog).toHaveCount(0);
          await expect(more).toBeFocused();
        });
      }
    });
  },
);

test.describe(
  "closing a dialog once an Android phone has been turned",
  { tag: "@native" },
  () => {
    test.use({ screen: UPRIGHT, viewport: UPRIGHT });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's phone");
    });

    test.describe("on a series", () => {
      test.use({ backend: { ...DEFAULT_BACKEND, ...BACKEND } });

      for (const how of ["keyboard", "touch"] as const) {
        test(`gives the focus to what opens Categories and tags that way, after ${how}`, async ({
          page,
        }) => {
          const dialog = page.getByRole("dialog", {
            name: "Categories and tags",
          });
          await page.goto(`/series/${SERIES_ID}`);
          await press(page, named(page, `Tags for ${SERIES_TITLE}`), how);
          await settle(dialog);

          await crossTo(page, ON_ITS_SIDE, dialog);
          await page.keyboard.press("Escape");

          await expect(dialog).toHaveCount(0);
          await expect(named(page, "Tags")).toBeFocused();
        });
      }
    });

    test.describe("in the reader", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          openBook: (id) => ({ ...readerBook(NOT_STARTED), id }),
        },
      });

      for (const how of ["keyboard", "touch"] as const) {
        test(`keeps Jump to page's sheet, then gives the focus back to its menu by ${how}`, async ({
          page,
        }) => {
          const dialog = page.getByRole("dialog", { name: "Jump to page" });
          const more = page.getByRole("button", { name: READER_MORE });
          await markStripSeen(page, {
            "omnileaf.readerGuide.leftToRight": "seen",
            "omnileaf.readerGuide.rightToLeft": "seen",
          });
          await servePages(page);
          await page.goto(`/read/${BOOK_ID}`);
          await expect(more).toBeVisible();
          await holdControls(more);
          await press(page, more, how);
          await press(
            page,
            page.getByRole("menuitem", { name: "Jump to page" }),
            how,
          );
          await settle(dialog);
          const drawn = await dialog.elementHandle();

          await page.setViewportSize(ON_ITS_SIDE);
          await settle(dialog);
          expect(await drawn.evaluate((sheet) => sheet.isConnected)).toBe(true);
          await page.keyboard.press("Escape");

          await expect(dialog).toHaveCount(0);
          await expect(more).toBeFocused();
        });
      }
    });
  },
);
