import type { Locator, Page } from "@playwright/test";

import type { SeriesDetails } from "../../src/lib/ipc/bindings.ts";
import { showKeyboard } from "./android-keyboard.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  FAKE_APP_VERSION,
  LARGEST_TEXT_SCALE,
  screenSizeOf,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { openJump } from "./jump-to-page.ts";
import {
  BOOK_ID,
  pressControl,
  readerBackend,
  servePages,
} from "./reader-book.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const NARROW_PHONE = { width: 320, height: 640 };
const SUBPIXEL = 0.5;
const PASSWORD = "sample password";
const DETAILS = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: { fromFile: [], edited: null },
  tags: { fromFile: [], edited: null },
  summary: { fromFile: "", edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} satisfies SeriesDetails;
const NOTES = {
  version: FAKE_APP_VERSION,
  entries: [{ kind: "fix", summary: "Back closes an open sheet on Android" }],
} satisfies Awaited<ReturnType<FakeBackend["whatsNew"]>>["installed"];

const READER = readerBackend(DEFAULT_BACKEND);
const BACKUPS = sampleLibraryOn("android", {
  backups: "recent",
  restore: "password",
});
const LIBRARY = {
  ...DEFAULT_BACKEND,
  ...new FakeShelf([{ state: "notStarted" }]).backend(),
  libraryCategories: () => [{ id: "manga", name: "Manga" }],
  categorySeriesCount: () => 1,
  libraryTabs: () => [{ id: { kind: "all" }, isHidden: false }],
  seriesLabels: () => ({
    keepsLabels: true,
    categories: [],
    tags: [],
    suggestedTags: [],
  }),
  libraryTags: () => [{ name: "Seinen", seriesCount: 1 }],
  keepsDetailEdits: () => true,
  seriesDetails: () => DETAILS,
} satisfies FakeBackend;
const UPDATED = {
  ...DEFAULT_BACKEND,
  whatsNew: () => ({ installed: NOTES, earlier: [] }),
  whatsNewNotice: () => ({ kind: "show" as const, notes: NOTES }),
} satisfies FakeBackend;

interface TwoButtonDialog {
  readonly name?: string;
  readonly title: string;
  readonly backend: FakeBackend;
  readonly open: (page: Page) => Promise<void>;
  readonly cancel: string;
  readonly confirm: string;
  readonly typesIn?: string;
}

function button(within: Page | Locator, name: string): Locator {
  return within.getByRole("button", { name, exact: true });
}

function dialogTitled(page: Page, title: string): Locator {
  return page
    .getByRole("dialog", { name: title })
    .or(page.getByRole("alertdialog", { name: title }));
}

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
}

async function openReadingSettings(page: Page): Promise<void> {
  await openBook(page);
  await pressControl(button(page, "Reading settings"));
}

async function openEditDetails(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await button(page, `More for ${SERIES_TITLE}`).click();
  await page.getByRole("menuitem", { name: "Edit details…" }).click();
}

async function chooseForManga(page: Page, item: string): Promise<void> {
  await page.goto("/settings/library/tabs");
  await button(page, "More for Manga").click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

async function openBackups(page: Page): Promise<void> {
  await serveSampleArt(page);
  await page.goto("/settings");
  await page.getByRole("link", { name: /^Backups/u }).click();
}

async function restore(page: Page): Promise<void> {
  await openBackups(page);
  await button(page, "Restore…").click();
}

const DIALOGS: readonly TwoButtonDialog[] = [
  {
    title: "Jump to page",
    backend: READER,
    open: async (page) => {
      await openBook(page);
      await openJump(page);
    },
    cancel: "Cancel",
    confirm: "Jump",
    typesIn: "Page number",
  },
  {
    name: "Save preset in Reading settings",
    title: "Reading settings",
    backend: READER,
    open: async (page) => {
      await openReadingSettings(page);
      await button(page, "Save preset").click();
    },
    cancel: "Cancel",
    confirm: "Save preset",
    typesIn: "Preset name",
  },
  {
    name: "a page filter tried in Reading settings",
    title: "Reading settings",
    backend: READER,
    open: async (page) => {
      await openReadingSettings(page);
      await page.getByRole("combobox", { name: "Page filter" }).click();
      await page.getByRole("option", { name: "Sepia", exact: true }).click();
    },
    cancel: "Cancel filter preview",
    confirm: "Apply filter",
  },
  {
    title: "Discard your changes?",
    backend: LIBRARY,
    open: async (page) => {
      await openEditDetails(page);
      await page.getByRole("textbox", { name: "Title" }).fill("Another title");
      await button(page, "Close").click();
    },
    cancel: "Keep editing",
    confirm: "Discard",
  },
  {
    title: "Add a person",
    backend: LIBRARY,
    open: async (page) => {
      await openEditDetails(page);
      await button(page, "Add a person").click();
    },
    cancel: "Cancel",
    confirm: "Add",
    typesIn: "Name",
  },
  {
    title: "New category",
    backend: LIBRARY,
    open: async (page) => {
      await page.goto("/settings/library/tabs");
      await button(page, "New category").click();
    },
    cancel: "Cancel",
    confirm: "Add",
    typesIn: "Name",
  },
  {
    title: "Rename category",
    backend: LIBRARY,
    open: (page) => chooseForManga(page, "Rename"),
    cancel: "Cancel",
    confirm: "Rename",
    typesIn: "Name",
  },
  {
    title: "Delete Manga?",
    backend: LIBRARY,
    open: (page) => chooseForManga(page, "Delete"),
    cancel: "Cancel",
    confirm: "Delete",
  },
  {
    title: "Rename Seinen",
    backend: LIBRARY,
    open: async (page) => {
      await page.goto("/settings/library/tags");
      await button(page, "Rename Seinen").click();
    },
    cancel: "Cancel",
    confirm: "Rename",
    typesIn: "Tag",
  },
  {
    title: "This backup has a password",
    backend: BACKUPS,
    open: restore,
    cancel: "Cancel",
    confirm: "Open",
    typesIn: "Password",
  },
  {
    title: "Restore this backup?",
    backend: BACKUPS,
    open: async (page) => {
      await restore(page);
      const asked = dialogTitled(page, "This backup has a password");
      await asked.getByLabel("Password").fill(PASSWORD);
      await button(asked, "Open").click();
    },
    cancel: "Cancel",
    confirm: "Restore",
  },
  {
    title: "Save a copy",
    backend: BACKUPS,
    open: async (page) => {
      await openBackups(page);
      await button(page, "Save a copy…").click();
    },
    cancel: "Cancel",
    confirm: "Save…",
    typesIn: "Password (optional)",
  },
  {
    title: `What’s new in ${FAKE_APP_VERSION}`,
    backend: UPDATED,
    open: async (page) => {
      await page.goto("/");
    },
    cancel: "See all changes",
    confirm: "Got it",
  },
];

/** Leaves the buttons a row that holds only the wider one, as wider letters or longer words would. */
async function leaveRoomForOneButton(row: Locator): Promise<void> {
  await row.evaluate((element) => {
    const widths = [...element.children].map(
      (child) => child.getBoundingClientRect().width,
    );
    element.style.inlineSize = `${String(Math.ceil(Math.max(...widths)))}px`;
  });
}

async function expectWhole(action: Locator, dialog: Locator): Promise<void> {
  await action.scrollIntoViewIfNeeded();
  await expect(action).toBeInViewport({ ratio: 1 });
  const [inner, outer] = await Promise.all([boxOf(action), boxOf(dialog)]);
  expect(inner.x).toBeGreaterThanOrEqual(outer.x - SUBPIXEL);
  expect(inner.x + inner.width).toBeLessThanOrEqual(
    outer.x + outer.width + SUBPIXEL,
  );
}

test.describe(
  "two buttons at the foot of a dialog on a narrow Android phone at the largest text",
  { tag: "@native" },
  () => {
    test.use({ viewport: NARROW_PHONE });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(
        platform !== "android" || screenSizeOf(page) !== "phone",
        "an Android phone's own dialogs",
      );
      await setTextScale(page, LARGEST_TEXT_SCALE);
    });

    for (const dialogAsked of DIALOGS) {
      const { title, backend, open, cancel, confirm, typesIn } = dialogAsked;
      test.describe(dialogAsked.name ?? title, () => {
        test.use({ backend });

        for (const overKeyboard of typesIn === undefined
          ? [false]
          : [false, true]) {
          test(`stay whole${overKeyboard ? " over the keyboard" : ""}, ${confirm} above ${cancel} once they do not fit side by side`, async ({
            page,
          }) => {
            await open(page);
            const dialog = dialogTitled(page, title);
            await settle(dialog);
            if (overKeyboard && typesIn !== undefined) {
              await dialog.getByLabel(typesIn, { exact: true }).focus();
              await showKeyboard(page);
              await settle(dialog);
            }
            const actions = [button(dialog, confirm), button(dialog, cancel)];
            const [main, other] = actions as [Locator, Locator];
            for (const action of actions) {
              await expectWhole(action, dialog);
            }

            await leaveRoomForOneButton(main.locator(".."));

            for (const action of actions) {
              await expectWhole(action, dialog);
            }
            const [above, below] = await Promise.all([
              boxOf(main),
              boxOf(other),
            ]);
            expect(above.y + above.height).toBeLessThanOrEqual(below.y);
          });
        }
      });
    }
  },
);
