import type { Locator, Page } from "@playwright/test";

import pseudo from "../../messages/en-XA.json" with { type: "json" };

import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  NOT_STARTED,
  readerBook,
  servePages,
} from "./reader-book.ts";
import { leaveButton, saveButton } from "./folder-order-dialog.ts";
import { goToStep } from "./first-launch-steps.ts";
import {
  accessibilityViolations,
  adding,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  openFakeApp,
  test,
} from "./fixtures.ts";
import { turnOnScreenshotMode } from "./screenshot-mode-names.ts";
import { showReadingSettingsTab } from "./reading-settings-tabs.ts";

const FOLDER = {
  id: "24",
  kind: "linked",
  name: "Sample Reading Shelf",
  location: "/media/Sample Reading Shelf",
  isAvailable: true,
} as const;

const OTHER = {
  ...FOLDER,
  id: "25",
  name: "Sample Other Shelf",
  location: "/media/Sample Other Shelf",
} as const;

const SCAN = {
  folder: FOLDER.id,
  name: FOLDER.name,
  series: 3,
  books: 7,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
} as const;

function backend(firstLaunch: boolean): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    firstLaunchFinished: () => !firstLaunch,
    libraryFolders: () => ({ folders: [FOLDER, OTHER], next: null }),
    addLibraryFolder: adding(() => SCAN),
  };
}

const GLOBAL = "omnileaf.readingMode.newSeries";
const FOLDER_MODE = "omnileaf.readingMode.folder.24";
const OTHER_FOLDER_MODE = "omnileaf.readingMode.folder.25";
const LINK_STEP = 2;

function settingsButton(page: Page, name: string) {
  return page.getByRole("button", {
    name: `Reading order for ${name}`,
    exact: true,
  });
}

function glyphLook(button: Locator) {
  return button.locator("svg, [data-icon]").evaluate((glyph) => {
    const { width, height } = glyph.getBoundingClientRect();
    return { width, height, colour: getComputedStyle(glyph).color };
  });
}

async function backToSettings(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Back to Settings" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Settings" }),
  ).toBeFocused();
}

async function openLibrarySettings(page: Page): Promise<void> {
  await page
    .getByRole("main")
    .getByRole("link", { name: /^Library/ })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeFocused();
}

async function openLibrary(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Library" })
    .click();
  await expect(page).toHaveURL("/");
}

test.describe("folder presets in Library settings", { tag: "@native" }, () => {
  test.use({ backend: backend(false) });

  test("saves with the keyboard and leaves the other folder and global default alone", async ({
    page,
  }) => {
    await page.goto("/settings/library");
    await page.evaluate(
      ({ global, other }) => {
        localStorage.setItem(global, "rightToLeft");
        localStorage.setItem(other, "leftToRight");
      },
      { global: GLOBAL, other: OTHER_FOLDER_MODE },
    );

    const button = settingsButton(page, FOLDER.name);
    await button.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Reading order" });
    const manga = dialog.getByRole("radio", { name: /^Manga/ });
    await manga.focus();
    await page.keyboard.press("ArrowDown");
    await expect(dialog.getByRole("radio", { name: /^Comics/ })).toBeChecked();
    await page.keyboard.press("ArrowDown");
    await expect(
      dialog.getByRole("radio", { name: /^Vertical scroll/ }),
    ).toBeChecked();
    await saveButton(dialog).click();

    await expect(button).toBeFocused();
    await expect
      .poll(() =>
        page.evaluate(
          (keys) => keys.map((key) => localStorage.getItem(key)),
          [FOLDER_MODE, GLOBAL, OTHER_FOLDER_MODE],
        ),
      )
      .toEqual(["longStrip", "rightToLeft", "leftToRight"]);

    await page.reload();
    await settingsButton(page, FOLDER.name).click();
    await expect(
      dialog.getByRole("radio", { name: /^Vertical scroll/ }),
    ).toBeChecked();
    await dialog.getByRole("radio", { name: /^Automatic/ }).click();
    await leaveButton(dialog).click();
    await expect(settingsButton(page, FOLDER.name)).toBeFocused();
    await expect
      .poll(() =>
        page.evaluate((key) => localStorage.getItem(key), FOLDER_MODE),
      )
      .toBe("longStrip");

    await settingsButton(page, OTHER.name).click();
    await expect(dialog.getByRole("radio", { name: /^Comics/ })).toBeChecked();
  });

  test("masks the folder name in the offer and chooser in Screenshot mode", async ({
    page,
  }) => {
    await turnOnScreenshotMode(page);
    await page.goto("/settings/library");
    await page.getByRole("button", { name: "Add a folder" }).click();
    await page
      .getByRole("button", { name: /^Choose reading order for / })
      .click();

    const dialog = page.getByRole("dialog", { name: "Reading order" });
    await expect(dialog).toBeVisible();
    await expect(page.getByText(FOLDER.name, { exact: false })).toHaveCount(0);
    await expect(dialog).toContainText(/Folder \d+/);
  });
});

test.describe("folder presets in setup", { tag: "@native" }, () => {
  test.use({ backend: backend(true) });

  test("can skip the reading order after a successful link", async ({
    page,
    platform,
  }) => {
    await goToStep(page, LINK_STEP);
    await page.evaluate((key) => {
      localStorage.setItem(key, "rightToLeft");
    }, GLOBAL);
    await page.getByRole("button", { name: "Add a folder" }).click();
    const picker = page.getByRole("alertdialog", { name: "Pick a folder" });
    if (platform === "android") {
      await picker.getByRole("button", { name: "Continue" }).click();
    }
    const offer = page.getByText(
      `Choose a reading order for new series in ${FOLDER.name}.`,
    );
    await expect(offer).toBeVisible();
    await page
      .getByRole("button", { name: /^Choose reading order for / })
      .click();
    const dialog = page.getByRole("dialog", { name: "Reading order" });
    await dialog.getByRole("radio", { name: /^Automatic/ }).click();
    await leaveButton(dialog).click();
    await offer
      .locator("..")
      .getByRole("button", { name: `Skip reading order for ${FOLDER.name}` })
      .click();

    await expect(offer).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Continue", exact: true }),
    ).toBeEnabled();
    expect(
      await page.evaluate(
        (keys) => keys.map((key) => localStorage.getItem(key)),
        [FOLDER_MODE, GLOBAL],
      ),
    ).toEqual([null, "rightToLeft"]);
  });
});

test.describe("a linked series in the reader", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...backend(false),
      openBook: () => ({
        ...readerBook(NOT_STARTED),
        newSeriesFolder: FOLDER.id,
      }),
    },
  });

  test("uses the saved vertical order, also on Automatic, until a direction is chosen by hand", async ({
    page,
  }) => {
    await servePages(page);
    await page.goto("/settings/library");
    await settingsButton(page, FOLDER.name).click();
    const dialog = page.getByRole("dialog", { name: "Reading order" });
    await dialog.getByRole("radio", { name: /^Vertical scroll/ }).click();
    await saveButton(dialog).click();

    await page.goto(`/read/${BOOK_ID}`);
    await expect(page.locator("[data-strip]")).toBeVisible();

    const choose = (choice: string): Promise<void> =>
      page.evaluate(
        ([series, chosen]) => {
          localStorage.setItem(`omnileaf.readingDirection.${series}`, chosen);
        },
        [BOOK_SERIES_ID, choice] as const,
      );
    await choose("automatic");
    await page.reload();
    await expect(page.locator("[data-strip]")).toBeVisible();

    await choose("leftToRight");
    await page.reload();

    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    await expect(page.locator("[data-strip]")).toHaveCount(0);
  });
});

test(
  "fits the translated order chooser on tablets and supports touch selection",
  { tag: "@native" },
  async ({ browserName, context, hasTouch }) => {
    const platform = browserName === "chromium" ? "android" : "ios";
    const page = await openFakeApp(context, {
      ...backend(false),
      appInfo: () => fakeAppInfo(platform),
    });
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.language", "en-XA");
    });
    await page.goto("/settings/library");

    await page
      .getByRole("button", {
        name: pseudo.folder_order_action.replace("{name}", FOLDER.name),
        exact: true,
      })
      .click();

    const dialog = page.getByRole("dialog", {
      name: pseudo.folder_order_title,
    });
    const vertical = dialog.getByRole("radio", {
      name: `${pseudo.folder_order_vertical} ${pseudo.folder_order_vertical_hint}`,
    });
    if (hasTouch) {
      await vertical.tap();
    } else {
      await vertical.click();
    }

    await expect(vertical).toBeChecked();
    expect(await dialog.evaluate((element) => element.scrollWidth)).toBe(
      await dialog.evaluate((element) => element.clientWidth),
    );
  },
);

test(
  "links the first folder during setup and inherits Manga with Normal page turns",
  { tag: "@native" },
  async ({ context, platform }) => {
    let linked = false;
    let finished = false;
    const page = await openFakeApp(
      context,
      {
        ...backend(true),
        appInfo: () => fakeAppInfo(platform ?? "linux"),
        firstLaunchFinished: () => finished,
        finishFirstLaunch: () => {
          finished = true;
          return null;
        },
        libraryFolders: () => ({ folders: linked ? [FOLDER] : [], next: null }),
        addLibraryFolder: adding(() => {
          linked = true;
          return SCAN;
        }),
        openBook: () => ({
          ...readerBook(NOT_STARTED),
          newSeriesFolder: FOLDER.id,
        }),
      },
      { hasSeenReaderGuide: false },
    );
    await goToStep(page, LINK_STEP);
    await expect(page.getByText(FOLDER.name, { exact: true })).toHaveCount(0);
    const addFolder = page.getByRole("button", { name: "Add a folder" });
    await addFolder.click();
    if (platform === "android") {
      await page
        .getByRole("alertdialog", { name: "Pick a folder" })
        .getByRole("button", { name: "Continue" })
        .click();
    }
    await page
      .getByRole("button", { name: `Choose reading order for ${FOLDER.name}` })
      .click();
    const dialog = page.getByRole("dialog", { name: "Reading order" });
    await expect(dialog).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    await dialog.getByRole("radio", { name: /^Manga/ }).click();
    await saveButton(dialog).click();
    await expect(addFolder).toBeFocused();

    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "Open my library" }).click();
    await expect(page).toHaveURL(/\/$/);
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Got it", exact: true }).click();
    await page.keyboard.press("ArrowLeft");
    await expect(
      page.getByRole("img", { name: "Page 2", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Show the controls" }).click();
    await page
      .getByRole("button", { name: "Reading settings", exact: true })
      .click();
    await panelAtRest(page);
    await showReadingSettingsTab(page, "Controls");
    await expect(
      page.getByRole("combobox", { name: "Page turn" }),
    ).toContainText(/^Normal · \d+ ms$/);
  },
);

test(
  "keeps a slow Android import's offer across navigation and remembers Skip",
  { tag: "@native" },
  async ({ context }) => {
    const scan = 18;
    type WireScan = Awaited<
      ReturnType<FakeBackend["libraryFolderScans"]>
    >[number];
    const importing = {
      kind: "importing",
      beingAdded: FOLDER,
      folder: FOLDER.id,
    } as const;
    let state: WireScan | undefined;
    const page = await openFakeApp(context, {
      ...backend(false),
      appInfo: () => fakeAppInfo("android"),
      libraryFolderScans: () => (state === undefined ? [] : [state]),
      async addLibraryFolder() {
        state = {
          scan,
          revision: 1,
          task: {
            ...importing,
            step: { kind: "running", count: { stage: "finding", found: 3 } },
          },
        };
        await emitFakeEvent(page, "folder-scan-changed", state);
        return { scan };
      },
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings/library");
    await page.getByRole("button", { name: "Add a folder" }).click();
    await expect(page.getByText(/Counting/).first()).toBeVisible();
    await backToSettings(page);

    state = {
      scan,
      revision: 2,
      task: { ...importing, step: { kind: "finished", result: SCAN } },
    };
    await emitFakeEvent(page, "folder-scan-changed", state);
    await openLibrarySettings(page);
    const skip = page.getByRole("button", {
      name: `Skip reading order for ${FOLDER.name}`,
    });
    await expect(skip).toBeVisible();
    await skip.click();
    await expect(
      page.getByRole("button", { name: "Add a folder" }),
    ).toBeFocused();
    await backToSettings(page);
    await openLibrarySettings(page);

    await expect(skip).toHaveCount(0);
  },
);

for (const platform of ["ios", "android"] as const) {
  test(`draws a folder's reading order glyph like its rescan glyph on ${platform}`, async ({
    context,
  }) => {
    const page = await openFakeApp(context, {
      ...backend(false),
      appInfo: () => fakeAppInfo(platform),
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings/library");
    const rescan = page.getByRole("button", { name: `Rescan ${FOLDER.name}` });
    await expect(rescan).toBeVisible();

    expect(await glyphLook(settingsButton(page, FOLDER.name))).toEqual(
      await glyphLook(rescan),
    );
  });
}

async function openLibraryAgain(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "History" })
    .click();
  await expect(page).toHaveURL("/history");
  await openLibrary(page);
}

for (const { platform, returnToLibrary, comeBack } of [
  {
    platform: "linux",
    returnToLibrary: openLibrary,
    comeBack: openLibraryAgain,
  },
  {
    platform: "android",
    returnToLibrary: openLibrarySettings,
    comeBack: undefined,
  },
] as const) {
  test(`keeps a ${platform} folder offer when its add replies after the scan and navigation`, async ({
    context,
  }) => {
    const scan = 29;
    const command = Promise.withResolvers<undefined>();
    const reply = Promise.withResolvers<undefined>();
    const page = await openFakeApp(context, {
      ...backend(false),
      appInfo: () => fakeAppInfo(platform),
      async addLibraryFolder() {
        command.resolve(undefined);
        await reply.promise;
        return platform === "android" ? { scan } : { scan, failure: null };
      },
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings/library");
    await page.getByRole("button", { name: "Add a folder" }).click();
    await command.promise;
    await backToSettings(page);
    await returnToLibrary(page);
    const step = { kind: "finished", result: SCAN } as const;
    await emitFakeEvent(page, "folder-scan-changed", {
      scan,
      revision: 1,
      task:
        platform === "android"
          ? { kind: "importing", beingAdded: FOLDER, folder: FOLDER.id, step }
          : { kind: "adding", startedBy: "page", beingAdded: FOLDER, step },
    });

    const offer = page.getByRole("button", {
      name: `Choose reading order for ${FOLDER.name}`,
    });
    await expect(offer).toHaveCount(0);
    reply.resolve(undefined);
    if (comeBack !== undefined) {
      await expect
        .poll(() =>
          page.evaluate(() =>
            localStorage.getItem("omnileaf.folderOrderOffers"),
          ),
        )
        .toContain(FOLDER.name);
      await expect(offer).toHaveCount(0);
      await comeBack(page);
    }
    await expect(offer).toHaveCount(1);
  });
}
