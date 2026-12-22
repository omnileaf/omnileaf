import type { Page } from "@playwright/test";

import pseudo from "../../messages/en-XA.json" with { type: "json" };

import type { FakeBackend } from "./fake-backend.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  NOT_STARTED,
  readerBook,
  servePages,
} from "./reader-book.ts";
import { goToStep } from "./first-launch-steps.ts";
import {
  adding,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  openFakeApp,
  test,
} from "./fixtures.ts";
import { turnOnScreenshotMode } from "./screenshot-mode-names.ts";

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
    await dialog.getByRole("button", { name: "Save" }).click();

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
    await dialog.getByRole("button", { name: "Cancel" }).click();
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
      .getByRole("button", { name: "Reading order", exact: true })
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
      .getByRole("button", { name: "Reading order", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Reading order" });
    await dialog.getByRole("radio", { name: /^Automatic/ }).click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await offer
      .locator("..")
      .getByRole("button", { name: "Skip for now" })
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

  test("uses the saved vertical order and lets explicit Automatic override it", async ({
    page,
  }) => {
    await servePages(page);
    await page.goto("/settings/library");
    await settingsButton(page, FOLDER.name).click();
    const dialog = page.getByRole("dialog", { name: "Reading order" });
    await dialog.getByRole("radio", { name: /^Vertical scroll/ }).click();
    await dialog.getByRole("button", { name: "Save" }).click();

    await page.goto(`/read/${BOOK_ID}`);
    await expect(page.locator("[data-strip]")).toBeVisible();

    await page.evaluate((series) => {
      localStorage.setItem(`omnileaf.readingDirection.${series}`, "automatic");
    }, BOOK_SERIES_ID);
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
