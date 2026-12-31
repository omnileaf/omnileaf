import type { Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { expect, selectByLongPress, test } from "./fixtures.ts";
import {
  backendMissingAShare,
  backendOn,
  expectNothingReal,
  openLibrary,
  openTheShareSheet,
  REAL_NAMES,
  REAL_TAGS,
  SCREENSHOT_MODE_SHORTCUT,
  turnOnScreenshotMode,
  withSampleCategoryNames,
} from "./screenshot-mode-names.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const SERIES_WITH_EVERYTHING = 4;
const SAMPLE_WRITER = "Author A";
const STAND_IN_SERIES = /^Series \d{2,3}$/;
const STAND_IN_WRITER = /^Writer \d{2,3}$/;
const STAND_IN_BOOK = /Book \d+/;
const NEXT_STAND_IN_BOOK = /^Book \d+$/;
const SERIES_NOT_STARTED = 8;
const REAL_CATEGORY_TAB = /^Sample Category /;
const EDIT_DETAILS = /^Edit details/;
const NAMES_AND_TAGS = [...REAL_NAMES, ...REAL_TAGS];
const RESTORED_FOLDERS = [
  /\bComics\b/u,
  /\bManga\b/u,
  /Internal storage/u,
  /SD card/u,
  /Omnileaf ›/u,
];
const HOLDS_COUNT = /\d+ (books|bookmarks|categories|tags)\b/u;

function creatorPage(): string {
  const from = new URLSearchParams({
    from: sampleSeriesId(SERIES_WITH_EVERYTHING),
  });
  return `/creator/${encodeURIComponent(SAMPLE_WRITER)}?${from.toString()}`;
}

async function openSeries(page: Page, title: RegExp): Promise<void> {
  await page.goto(`/series/${sampleSeriesId(SERIES_WITH_EVERYTHING)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
}

async function showDetails(page: Page): Promise<void> {
  const details = page.getByRole("button", { name: "Details", exact: true });
  if ((await details.count()) > 0) {
    await details.first().click();
  }
}

async function openSeriesMenu(page: Page): Promise<boolean> {
  const more = page.getByRole("button", {
    name: /^More for (?:Sample )?Series \d+$/,
  });
  if ((await more.count()) === 0) {
    return false;
  }
  await more.first().click();
  await expect(page.getByRole("menu")).toBeVisible();
  return true;
}

async function selectFirstSeries(page: Page): Promise<void> {
  const first = page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem");
  if (test.info().project.use.hasTouch === true) {
    await selectByLongPress(page, first.first());
    await page.clock.resume();
    if (await page.getByText("0 selected").first().isVisible()) {
      await first.first().getByRole("checkbox").click();
    }
    await expect(page.getByText("1 selected").first()).toBeVisible();
    return;
  }
  await first
    .first()
    .getByRole("link")
    .first()
    .click({ modifiers: ["ControlOrMeta"] });
}

function walkOn(platform: Platform): void {
  test.use({ backend: backendOn(platform) });

  test.beforeEach(async ({ page }) => {
    await serveSampleArt(page);
  });

  test.describe("turned on before the app opens", () => {
    test.beforeEach(async ({ page }) => {
      await turnOnScreenshotMode(page);
    });

    test("the list of every category names no real category", async ({
      page,
    }) => {
      await openLibrary(page);

      await page
        .getByRole("button", { name: "Every category" })
        .or(page.getByRole("button", { name: "More categories", exact: true }))
        .first()
        .click();

      await expect(
        page.getByRole("menu").or(page.getByRole("dialog")),
      ).toBeVisible();
      await expectNothingReal(page, "every category", REAL_NAMES);
    });

    test("the categories sheet for a selection names no real category or tag", async ({
      page,
    }) => {
      await openLibrary(page);
      await selectFirstSeries(page);

      await page
        .getByRole("group", { name: "Selected series" })
        .getByRole("button", { name: "Categories" })
        .click();

      await expect(
        page.getByRole("dialog", { name: "Categories and tags" }),
      ).toBeVisible();
      await expectNothingReal(page, "the categories sheet", NAMES_AND_TAGS);
    });

    test("the library's tabs in Settings name no real category", async ({
      page,
    }) => {
      await page.goto("/settings/library/tabs");

      await expect(page.getByText("New chapters").first()).toBeVisible();
      await expectNothingReal(page, "the tabs in Settings", REAL_NAMES);
    });

    test("a creator's page names the creator by their stand-in", async ({
      page,
    }) => {
      await page.goto(creatorPage());

      await expect(
        page.getByRole("heading", { level: 1, name: STAND_IN_WRITER }),
      ).toBeVisible();
      await expectNothingReal(page, "the creator's page", REAL_NAMES);
    });

    test("a creator reached from a series' page keeps their stand-in and lists their series", async ({
      page,
    }) => {
      await openSeries(page, STAND_IN_SERIES);
      await showDetails(page);
      const writer = page.getByRole("link", { name: STAND_IN_WRITER }).first();
      const standIn = (await writer.textContent())?.trim() ?? "";

      await writer.click();

      await expect(
        page.getByRole("heading", { level: 1, name: standIn }),
      ).toBeVisible();
      await expect(page.getByText(STAND_IN_SERIES).first()).toBeVisible();
      await expectNothingReal(page, "the creator's page", REAL_NAMES);
    });

    test("a series' page offers no way to edit its details", async ({
      page,
    }) => {
      await openSeries(page, STAND_IN_SERIES);
      await showDetails(page);

      await expect(
        page.getByRole("button", { name: EDIT_DETAILS }),
      ).toHaveCount(0);
      if (await openSeriesMenu(page)) {
        await expect(
          page.getByRole("menuitem", { name: EDIT_DETAILS }),
        ).toHaveCount(0);
      }
      await expectNothingReal(page, "the series' menu", NAMES_AND_TAGS);
    });

    test("a series' menu in the library offers no way to edit its details", async ({
      page,
    }) => {
      test.skip(
        test.info().project.use.hasTouch === true,
        "a touch opens no menu on a series",
      );
      await openLibrary(page);

      await page
        .getByRole("list", { name: "Series" })
        .getByRole("link")
        .first()
        .click({ button: "right" });

      await expect(page.getByRole("menu")).toBeVisible();
      await expect(
        page.getByRole("menuitem", { name: EDIT_DETAILS }),
      ).toHaveCount(0);
    });

    test.describe("with a folder on a network share out of reach", () => {
      test.use({ backend: backendMissingAShare(platform) });

      test("the sheet to choose the share again names no real folder or server", async ({
        page,
      }) => {
        await openTheShareSheet(page);

        await expectNothingReal(page, "the share sheet", REAL_NAMES);
      });
    });
  });

  test("the library's category tabs swap to stand-ins as it's turned on", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByText(REAL_CATEGORY_TAB).first()).toBeVisible();

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
    await expect(page.getByText(/^Series \d{2,3}$/).first()).toBeVisible();

    await expectNothingReal(page, "the tabs once turned on", REAL_NAMES);
  });

  test("a creator reached from a series' page swaps to their stand-in as it's turned on", async ({
    page,
  }) => {
    await openSeries(page, /Sample Series \d+/);
    await page.getByRole("link", { name: SAMPLE_WRITER }).first().click();
    await expect(
      page.getByRole("heading", { level: 1, name: SAMPLE_WRITER }),
    ).toBeVisible();

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(
      page.getByRole("heading", { level: 1, name: STAND_IN_WRITER }),
    ).toBeVisible();
    await expect(page.getByText(STAND_IN_SERIES).first()).toBeVisible();
    await expectNothingReal(page, "the creator's page once turned on", [
      ...REAL_NAMES,
    ]);
  });

  test.describe("with two creators whose names differ by one number", () => {
    const first = "Sample Writer 8";
    const second = "Sample Writer 74";
    const backend = backendOn(platform);
    test.use({
      backend: {
        ...backend,
        seriesOverview: async (id) => ({
          ...(await backend.seriesOverview(id)),
          creators: [
            { name: first, roles: [], seriesCount: 2 },
            { name: second, roles: [], seriesCount: 2 },
          ],
        }),
      },
    });

    test("gives each creator a stand-in and a destination of their own", async ({
      page,
    }) => {
      await turnOnScreenshotMode(page);
      await openSeries(page, STAND_IN_SERIES);
      const creators = page.locator("[data-credit]").getByRole("link");

      await expect(creators).toHaveText([STAND_IN_WRITER, STAND_IN_WRITER]);
      await expect
        .poll(async () => new Set(await creators.allInnerTexts()).size)
        .toBe(2);
      await expect(creators.nth(0)).toHaveAttribute(
        "href",
        new RegExp(encodeURIComponent(first)),
      );
      await expect(creators.nth(1)).toHaveAttribute(
        "href",
        new RegExp(encodeURIComponent(second)),
      );
    });
  });

  test("editing a series' details closes as it's turned on", async ({
    page,
  }) => {
    await openSeries(page, /Sample Series \d+/);
    await showDetails(page);
    const edit = page.getByRole("button", { name: EDIT_DETAILS });
    test.skip(
      platform !== "android" && (await edit.count()) === 0,
      "this screen edits a series' details from its menu",
    );
    await edit.first().click();
    const editor =
      platform === "android"
        ? page.getByRole("heading", { level: 1, name: "Edit details" })
        : page.getByRole("dialog");
    await expect(editor).toBeVisible();

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expectNothingReal(
      page,
      "the Edit details editor while closing",
      NAMES_AND_TAGS,
    );
    await expect(editor).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      STAND_IN_SERIES,
    );
    await expectNothingReal(page, "the series once turned on", NAMES_AND_TAGS);
  });

  test("editing a series' details from its menu closes as it's turned on", async ({
    page,
  }) => {
    await openSeries(page, /Sample Series \d+/);
    test.skip(!(await openSeriesMenu(page)), "this screen has no series menu");
    await page.getByRole("menuitem", { name: EDIT_DETAILS }).click();
    await expect(
      page
        .getByRole("dialog")
        .or(page.getByRole("heading", { level: 1, name: "Edit details" })),
    ).toBeVisible();

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(page).toHaveURL(
      new RegExp(`/series/${sampleSeriesId(SERIES_WITH_EVERYTHING)}$`),
    );
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      STAND_IN_SERIES,
    );
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectNothingReal(page, "the series once turned on", NAMES_AND_TAGS);
  });

  test.describe("with a folder on a network share out of reach", () => {
    test.use({ backend: backendMissingAShare(platform) });

    test("the sheet to choose the share again swaps to stand-ins as it's turned on", async ({
      page,
    }) => {
      await openTheShareSheet(page);

      await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

      await expect(page.getByRole("dialog")).toBeVisible();
      await expectNothingReal(page, "the share sheet once turned on", [
        ...REAL_NAMES,
      ]);
    });
  });
}

test.describe(
  "Screenshot mode's screens on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android phone's look");
    });

    walkOn("android");

    test.describe("turned on before Backups open", () => {
      test.use({
        backend: withSampleCategoryNames(
          sampleLibraryOn("android", { backups: "recent" }),
        ),
      });

      test.beforeEach(async ({ page }) => {
        await serveSampleArt(page);
        await turnOnScreenshotMode(page);
      });

      test("Backups, a restore's preview and the folders to link name nothing real and count nothing", async ({
        page,
      }) => {
        await page.goto("/settings/backups");
        await expect(
          page.getByRole("heading", { level: 1, name: "Backups" }),
        ).toBeVisible();
        await expectNothingReal(page, "Backups", [
          ...REAL_NAMES,
          ...RESTORED_FOLDERS,
        ]);

        await page.getByRole("button", { name: "Restore…" }).click();
        const preview = page.getByRole("alertdialog");
        await expect(preview).toBeVisible();
        await expect(preview).not.toContainText(HOLDS_COUNT);
        await preview.getByRole("button", { name: "Restore" }).click();

        await expect(
          page.getByRole("region", {
            name: "Link your folders to bring the books back",
          }),
        ).toBeVisible();
        await expectNothingReal(page, "the folders to link", [
          ...REAL_NAMES,
          ...RESTORED_FOLDERS,
        ]);
      });
    });

    test.describe("turned on before a series opens", () => {
      test.use({ backend: backendOn("android") });

      test.beforeEach(async ({ page }) => {
        await serveSampleArt(page);
        await turnOnScreenshotMode(page);
      });

      test("a series' page names its books by one stand-in on the covers", async ({
        page,
      }) => {
        await openSeries(page, STAND_IN_SERIES);
        const covers = page.locator("[data-book-link]");
        await expect(covers.first()).toBeVisible();

        await expect(covers.first()).toContainText(STAND_IN_BOOK);
        await expect(covers.filter({ hasNotText: STAND_IN_BOOK })).toHaveCount(
          0,
        );
      });

      test("a series' page names its next book the same in the card's words, its button and its cover", async ({
        page,
      }) => {
        await page.goto(`/series/${sampleSeriesId(SERIES_NOT_STARTED)}`);
        const start = page.getByRole("link", { name: /^Start / });
        await expect(start).toBeVisible();
        const card = page.locator("[data-slot=card]", { has: start });
        const name = (await start.innerText()).replace(/^Start /u, "");

        expect(name).toMatch(NEXT_STAND_IN_BOOK);
        await expect(card).toContainText(name);
        await expect(card).not.toContainText(/Volume \d/u);
        await expect(
          page.locator("[data-book-link]", { hasText: name }),
        ).toHaveCount(1);
      });
    });
  },
);

test.describe("Screenshot mode's screens", () => {
  walkOn("linux");
});
