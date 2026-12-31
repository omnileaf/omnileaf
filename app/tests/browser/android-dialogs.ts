import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import type { FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  FAKE_APP_VERSION,
  MISSING_COMICS,
  selectByLongPress,
  settle,
} from "./fixtures.ts";
import { openJump } from "./jump-to-page.ts";
import { arriveToCapture, takeReportPicture } from "./report-picture.ts";
import {
  SCREENS,
  type Screen,
  serveSampleArt,
  settleOnceAnswered,
  visit,
} from "./screens.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const TAB = "Manga";
const LIBRARY = sampleSeries(6);

/** Whether a dialog asks a question, takes a name or a number, or holds what a phone shows as a sheet. */
export type AndroidDialogKind = "question" | "field" | "sheet";

export const ANDROID_WINDOWS = {
  sideways: {
    held: "a tablet on its side",
    viewport: { width: 1280, height: 800 },
  },
  upright: {
    held: "a tablet held upright",
    viewport: { width: 800, height: 1280 },
  },
  turned: {
    held: "a phone on its side",
    viewport: { width: 800, height: 360 },
  },
} as const;

export type AndroidWindow = keyof typeof ANDROID_WINDOWS;

const TABLETS: readonly AndroidWindow[] = ["sideways", "upright"];

export interface AndroidDialog {
  readonly what: string;
  readonly kind: AndroidDialogKind;
  readonly backend: FakeBackend;
  readonly title: RegExp | string;
  /** The text buttons at its foot, in the order they stand. */
  readonly actions: readonly (RegExp | string)[];
  readonly missingOn?: readonly AndroidWindow[];
  /** Whether an upright tablet shows it as a sheet, as a phone does. */
  readonly isSheetUpright?: boolean;
  readonly open: (page: Page) => Promise<void>;
}

function screenNamed(name: string): Screen {
  const found = SCREENS.find((screen) => screen.name === name);
  if (found === undefined) {
    throw new Error(`no screen named ${name}`);
  }
  return found;
}

function backendOf(screen: string): FakeBackend {
  return screenNamed(screen).backend("android");
}

function button(page: Page, name: RegExp | string): Locator {
  return page.getByRole("button", { name, exact: true }).first();
}

function choosesFromTab(action: string): (page: Page) => Promise<void> {
  return async (page) => {
    await visit(page, screenNamed("library tab settings"), "android");
    await button(page, english.library_tabs_more.replace("{tab}", TAB)).click();
    await page.getByRole("menuitem", { name: action, exact: true }).click();
  };
}

function presses(
  screen: string,
  name: RegExp | string,
): (page: Page) => Promise<void> {
  return async (page) => {
    await visit(page, screenNamed(screen), "android");
    await button(page, name).click();
  };
}

async function restore(page: Page): Promise<void> {
  await page.goto("/settings/backups");
  await button(page, english.backups_restore).click();
}

export const ANDROID_DIALOGS: readonly AndroidDialog[] = [
  {
    what: "deleting a category",
    kind: "question",
    backend: backendOf("library tab settings"),
    title: english.library_tabs_delete_title.replace("{tab}", TAB),
    actions: [english.library_cancel, english.library_tabs_delete],
    open: choosesFromTab(english.library_tabs_delete),
  },
  {
    what: "removing a series from the library",
    kind: "question",
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: pagedSeries(() => LIBRARY),
      librarySeriesCount: () => LIBRARY.length,
      previewRemoval: () => ({ books: 3, files: 3, folders: 1 }),
    },
    title: english.remove_title,
    actions: [english.remove_cancel, english.remove_confirm],
    open: async (page) => {
      await page.goto("/");
      await selectByLongPress(
        page,
        page
          .getByRole("list", { name: "Series" })
          .getByRole("listitem")
          .first(),
      );
      await page
        .getByRole("group", { name: "Selected series" })
        .getByRole("button", { name: "Delete", exact: true })
        .click();
    },
  },
  {
    what: "removing an emptied folder's books",
    kind: "question",
    backend: backendOf("library settings with a folder that looks empty"),
    title: english.library_remove_books_title,
    actions: [english.library_remove_books_cancel, /^Remove /u],
    open: presses(
      "library settings with a folder that looks empty",
      english.library_remove_books,
    ),
  },
  {
    what: "leaving an edit",
    kind: "question",
    backend: backendOf("series details"),
    title: english.edit_details_discard_title,
    actions: [english.edit_details_keep_editing, english.edit_details_discard],
    open: async (page) => {
      await visit(page, screenNamed("series details"), "android");
      await page
        .getByRole("textbox", { name: english.edit_details_title })
        .fill("A different title");
      await button(page, english.edit_details_close).click();
    },
  },
  {
    what: "restoring a backup",
    kind: "question",
    backend: backendOf("backups restore preview"),
    title: english.backups_preview_title,
    actions: [english.library_cancel, english.backups_restore_confirm],
    missingOn: TABLETS,
    open: restore,
  },
  {
    what: "a crash report",
    kind: "question",
    backend: backendOf("crash report prompt"),
    title: english.crash_report_title_last_time,
    actions: [
      english.crash_report_copy,
      english.crash_report_decline,
      english.crash_report_send,
    ],
    open: async (page) => {
      await page.goto("/");
    },
  },
  {
    what: "checking a report's picture",
    kind: "question",
    backend: backendOf("problem report with a screenshot"),
    title: english.report_screenshot_check,
    actions: [english.report_screenshot_cancel, english.report_screenshot_use],
    open: async (page) => {
      await serveSampleArt(page);
      await page.addInitScript(() => {
        window.localStorage.setItem(
          "omnileaf.screenshotMode",
          JSON.stringify({ activity: { kind: "on" } }),
        );
      });
      await page.goto("/settings/about/report");
      await button(page, english.report_screenshot_add).click();
      await arriveToCapture(page, /\/$/u);
      await settleOnceAnswered(page);
      await takeReportPicture(page);
    },
  },
  {
    what: "adding a person",
    kind: "field",
    backend: backendOf("series details adding a person"),
    title: english.edit_details_add_person,
    actions: [english.library_cancel, english.edit_details_add],
    open: (page) =>
      visit(page, screenNamed("series details adding a person"), "android"),
  },
  {
    what: "adding a category",
    kind: "field",
    backend: backendOf("library tab settings"),
    title: english.library_tabs_new_category,
    actions: [english.library_cancel, english.library_tabs_add],
    open: presses("library tab settings", english.library_tabs_new_category),
  },
  {
    what: "renaming a category",
    kind: "field",
    backend: backendOf("library tab settings"),
    title: english.library_tabs_rename_title,
    actions: [english.library_cancel, english.library_tabs_rename],
    open: choosesFromTab(english.library_tabs_rename),
  },
  {
    what: "renaming a tag",
    kind: "field",
    backend: backendOf("tag settings"),
    title: /^Rename /u,
    actions: [english.library_cancel, english.manage_tags_rename_action],
    open: presses("tag settings", /^Rename /u),
  },
  {
    what: "a backup's password",
    kind: "field",
    backend: backendOf("backups password"),
    title: english.backups_password_title,
    actions: [english.library_cancel, english.backups_open],
    missingOn: TABLETS,
    open: restore,
  },
  {
    what: "jumping to a page",
    kind: "field",
    backend: backendOf("reader with a book open"),
    title: english.reader_jump_to_page,
    actions: [english.library_cancel, english.reader_jump_page_submit],
    missingOn: ["turned"],
    open: async (page) => {
      await visit(page, screenNamed("reader with a book open"), "android");
      await openJump(page);
    },
  },
  {
    what: "what's new",
    kind: "sheet",
    backend: {
      ...DEFAULT_BACKEND,
      whatsNewNotice: (lastSeen) =>
        lastSeen.kind === "version"
          ? { kind: "nothing" }
          : {
              kind: "show",
              notes: {
                version: FAKE_APP_VERSION,
                entries: [
                  {
                    kind: "feat",
                    summary: "Series pages show their sections as tabs",
                  },
                  { kind: "fix", summary: "Back closes an open sheet" },
                ],
              },
            },
    },
    title: `What’s new in ${FAKE_APP_VERSION}`,
    actions: [],
    isSheetUpright: true,
    open: async (page) => {
      await page.goto("/");
    },
  },
  {
    what: "what needs attention",
    kind: "sheet",
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: pagedSeries(() => LIBRARY),
      librarySeriesCount: () => LIBRARY.length,
      missingLibraryFolders: () => [MISSING_COMICS],
      libraryHiddenSeriesCount: () => MISSING_COMICS.hiddenSeries,
    },
    title: english.attention_title,
    actions: [],
    open: async (page) => {
      await page.goto("/");
      await button(page, /needs? attention/iu).press("Enter");
    },
  },
  {
    what: "picking a folder at first launch",
    kind: "sheet",
    backend: {
      ...DEFAULT_BACKEND,
      firstLaunchFinished: () => false,
      libraryFolders: () => ({
        folders: [
          {
            id: "1",
            kind: "home",
            name: "Omnileaf",
            location: "Internal storage › Documents › Omnileaf",
            isAvailable: true,
          },
        ],
        next: null,
      }),
    },
    title: english.first_launch_pick_folder_title,
    actions: [],
    open: async (page) => {
      await page.goto("/first-launch");
      await button(page, english.first_launch_get_started).click();
      await button(page, english.first_launch_continue).click();
      await button(page, english.library_add_folder).click();
    },
  },
  {
    what: "saving a copy",
    kind: "sheet",
    backend: backendOf("backups save a copy"),
    title: english.backups_copy_title,
    actions: [],
    missingOn: TABLETS,
    open: async (page) => {
      await page.goto("/settings/backups");
      await button(page, english.backups_save_copy).click();
    },
  },
  {
    what: "a series' sort and filter",
    kind: "sheet",
    backend: backendOf("series with its sort and filter open"),
    title: english.library_filter_and_sort,
    actions: [],
    missingOn: ["turned"],
    open: (page) =>
      visit(
        page,
        screenNamed("series with its sort and filter open"),
        "android",
      ),
  },
];

export async function openAndroidDialog(
  page: Page,
  { title, open }: AndroidDialog,
): Promise<Locator> {
  await open(page);
  const dialog = page
    .locator("[role=dialog], [role=alertdialog]")
    .filter({ has: page.getByRole("heading", { name: title }) })
    .last();
  await settle(dialog);
  return dialog;
}
