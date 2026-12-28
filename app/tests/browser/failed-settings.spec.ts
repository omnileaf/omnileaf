import type { Locator, Page } from "@playwright/test";

import { NEW_APP_LOCK } from "../../src/lib/app-lock/app-lock.ts";
import type {
  LibraryCategory,
  LibraryTab,
  LibraryTag,
  Platform,
} from "../../src/lib/ipc/bindings.ts";
import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  expectTheFailureSaidIn,
  expectTheNoticeToLapse,
  refused,
} from "./failed-actions.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { boxOf, DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";

const CATEGORIES = [
  { id: "reading", name: "Reading" },
  { id: "manga", name: "Manga" },
  { id: "comics", name: "Comics" },
] as LibraryCategory[];
const TABS: LibraryTab[] = [
  { id: { kind: "all" }, isHidden: false },
  { id: { kind: "newChapters" }, isHidden: true },
];
const TAGS: LibraryTag[] = [
  { name: "Slice of life", seriesCount: 12 },
  { name: "Sea", seriesCount: 3 },
];
const reports = new ErrorReports();

function settingsBackend(overrides: Partial<FakeBackend>): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    libraryCategories: () => CATEGORIES,
    categorySeriesCount: () => 3,
    libraryTabs: () => TABS,
    seriesLabels: () => ({
      keepsLabels: true,
      categories: [],
      tags: [],
      suggestedTags: [],
    }),
    libraryTags: () => TAGS,
    offerInterfaceErrorReport: reports.offer,
    ...overrides,
  };
}

test.beforeEach(() => {
  reports.clear();
});

function tabList(page: Page): Locator {
  return page.getByRole("list", { name: "Library tabs" });
}

function rowOf(page: Page, name: string): Locator {
  return tabList(page)
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
}

async function chooseFromMenu(
  page: Page,
  name: string,
  item: string | RegExp,
): Promise<void> {
  await rowOf(page, name)
    .getByRole("button", { name: `More for ${name}` })
    .click();
  await page.getByRole("menuitem", { name: item }).click();
}

function rowOfTag(page: Page, tag: string): Locator {
  return page
    .getByRole("list", { name: "Tags" })
    .getByRole("listitem")
    .filter({ hasText: tag });
}

async function renameCategory(page: Page): Promise<Locator> {
  await page.goto("/settings/library/tabs");
  await chooseFromMenu(page, "Manga", /^Rename/u);
  const dialog = page.getByRole("dialog", { name: "Rename category" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Later");
  await dialog.getByRole("button", { name: "Rename", exact: true }).click();
  return dialog;
}

type IosRename = "keyboard" | "swipe";

async function swipeOpen(row: Locator): Promise<void> {
  const swiped = row.locator("[data-swiped]");
  const box = await boxOf(swiped);
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const at = (moved: number) => ({
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    clientX: start.x + moved,
    clientY: start.y,
  });
  const across = -box.width / 4;
  await swiped.dispatchEvent("pointerdown", at(0));
  for (const moved of [across / 4, across / 2, across]) {
    await swiped.dispatchEvent("pointermove", at(moved));
  }
  await swiped.dispatchEvent("pointerup", at(across));
}

async function renameTag(
  page: Page,
  platform: Platform | undefined,
  onIos: IosRename = "keyboard",
): Promise<Locator> {
  await page.goto("/settings/library/tags");
  const row = rowOfTag(page, "Sea");
  const rename = row.getByRole("button", { name: "Rename Sea" });
  if (platform === "ios" && onIos === "keyboard") {
    await rename.press("Enter");
  } else {
    if (platform === "ios") {
      await swipeOpen(row);
    }
    await rename.click();
  }
  const dialog = page.getByRole("dialog", { name: "Rename Sea" });
  await settle(dialog);
  await dialog.getByRole("textbox", { name: "Tag" }).fill("Ocean");
  await dialog.getByRole("button", { name: "Rename" }).click();
  return dialog;
}

test.describe(
  "a rename the core refuses on a phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: settingsBackend({
        renameLibraryCategoryUndoable: refused,
        renameLibraryTagUndoable: refused,
      }),
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform === undefined, "a phone's own sheet and dialog");
    });

    test("says a category couldn't be renamed inside its dialog", async ({
      page,
    }) => {
      const dialog = await renameCategory(page);

      await expectTheFailureSaidIn(
        page,
        dialog,
        "Couldn’t rename Manga. Try again.",
        reports,
      );
    });

    for (const onIos of ["keyboard", "swipe"] as const) {
      test(`says a tag couldn't be renamed inside its sheet, opened by ${onIos} on an iPhone`, async ({
        page,
        platform,
      }) => {
        test.skip(
          platform !== "ios" && onIos === "swipe",
          "only an iPhone row swipes",
        );
        const dialog = await renameTag(page, platform, onIos);

        await expectTheFailureSaidIn(
          page,
          dialog,
          "Couldn’t rename Sea. Try again.",
          reports,
        );
      });
    }
  },
);

function rowNames(page: Page): Promise<string[]> {
  return tabList(page)
    .getByRole("listitem")
    .evaluateAll((rows) =>
      rows.map(
        (row) => row.querySelector("span > span")?.textContent.trim() ?? "",
      ),
    );
}

test.describe("library tabs the core refuses to change", () => {
  test.use({
    backend: settingsBackend({
      renameLibraryCategoryUndoable: refused,
      removeLibraryCategory: refused,
      setLibraryTabs: refused,
      labelSeries: refused,
    }),
  });

  test.beforeEach(({ platform }) => {
    test.skip(
      platform !== undefined,
      "each platform's own spec checks its look",
    );
  });

  test("says a category couldn't be renamed inside its dialog, and no error dialog", async ({
    page,
  }) => {
    const dialog = await renameCategory(page);

    await expectTheFailureSaidIn(
      page,
      dialog,
      "Couldn’t rename Manga. Try again.",
      reports,
    );
    await expect(rowOf(page, "Manga")).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue(
      "Later",
    );
  });

  test("says a failed category rename under the name, and clears it when the name changes", async ({
    page,
  }) => {
    const dialog = await renameCategory(page);
    const name = dialog.getByRole("textbox", { name: "Name" });
    const alert = dialog.getByRole("alert");
    await expect(alert).toHaveText("Couldn’t rename Manga. Try again.");

    expect((await boxOf(alert)).y).toBeGreaterThan((await boxOf(name)).y);
    await name.fill("Later on");
    await expect(alert).toHaveCount(0);
  });

  test("says a category couldn't be deleted, in one notice and no error dialog", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");
    await chooseFromMenu(page, "Manga", "Delete…");

    await page
      .getByRole("alertdialog", { name: "Delete Manga?" })
      .getByRole("button", { name: "Delete" })
      .click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t delete Manga. Try again.",
      reports,
    );
    await expect(rowOf(page, "Manga")).toBeVisible();
  });

  test("says the order of the tabs wasn't kept and puts the tab back", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");
    await expect(tabList(page).getByRole("listitem")).toHaveCount(5);
    const before = await rowNames(page);

    await chooseFromMenu(page, "Reading", "Move down");

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t change the tabs. Try again.",
      reports,
    );
    await expect.poll(() => rowNames(page)).toEqual(before);
  });

  test("says a new category couldn't be added, in one notice and no error dialog", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");
    await page.getByRole("button", { name: "New category" }).click();
    const dialog = page.getByRole("dialog", { name: "New category" });
    await settle(dialog);
    await dialog.getByRole("textbox", { name: "Name" }).fill("Seinen");

    await dialog.getByRole("button", { name: "Add" }).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t change the categories and tags",
      reports,
    );
  });
});

test.describe(
  "library tabs and tags the core refuses to change, on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: settingsBackend({
        removeLibraryCategory: refused,
        setLibraryTabs: refused,
        labelSeries: refused,
        removeLibraryTag: refused,
      }),
    });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android shows one notice at a time");
      await page.clock.install();
    });

    test("lets the warning that a category couldn't be deleted go by itself", async ({
      page,
    }) => {
      await page.goto("/settings/library/tabs");
      await chooseFromMenu(page, "Manga", "Delete");

      await page
        .getByRole("alertdialog", { name: "Delete Manga?" })
        .getByRole("button", { name: "Delete" })
        .click();

      await expectTheNoticeToLapse(page, "Couldn’t delete Manga. Try again.");
    });

    test("lets the warning that the tabs weren't changed go by itself", async ({
      page,
    }) => {
      await page.goto("/settings/library/tabs");
      await expect(tabList(page).getByRole("listitem")).toHaveCount(5);

      await chooseFromMenu(page, "Reading", "Move down");

      await expectTheNoticeToLapse(
        page,
        "Couldn’t change the tabs. Try again.",
      );
    });

    test("lets the warning that a category couldn't be added go by itself", async ({
      page,
    }) => {
      await page.goto("/settings/library/tabs");
      await page.getByRole("button", { name: "New category" }).click();
      const dialog = page.getByRole("dialog", { name: "New category" });
      await settle(dialog);
      await dialog.getByRole("textbox", { name: "Name" }).fill("Seinen");

      await dialog.getByRole("button", { name: "Add" }).click();

      await expectTheNoticeToLapse(
        page,
        "Couldn’t change the categories and tags. Try again.",
      );
    });

    test("lets the warning that a tag couldn't be deleted go by itself", async ({
      page,
    }) => {
      await page.goto("/settings/library/tags");

      await rowOfTag(page, "Sea")
        .getByRole("button", { name: "Delete Sea" })
        .click();

      await expectTheNoticeToLapse(page, "Couldn’t delete Sea. Try again.");
    });
  },
);

test.describe("tags the core refuses to change", () => {
  test.use({
    backend: settingsBackend({
      renameLibraryTagUndoable: refused,
      removeLibraryTag: refused,
    }),
  });

  test("says a tag couldn't be renamed inside its sheet, and no error dialog", async ({
    page,
    platform,
  }) => {
    const dialog = await renameTag(page, platform);

    await expectTheFailureSaidIn(
      page,
      dialog,
      "Couldn’t rename Sea. Try again.",
      reports,
    );
    await expect(rowOfTag(page, "Sea")).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Tag" })).toHaveValue(
      "Ocean",
    );
  });

  test("says a failed tag rename under the name, and clears it when the name changes", async ({
    page,
    platform,
  }) => {
    const dialog = await renameTag(page, platform);
    const name = dialog.getByRole("textbox", { name: "Tag" });
    const alert = dialog.getByRole("alert");
    await expect(alert).toHaveText("Couldn’t rename Sea. Try again.");

    expect((await boxOf(alert)).y).toBeGreaterThan((await boxOf(name)).y);
    await name.fill("Oceans");
    await expect(alert).toHaveCount(0);
  });

  test("says a tag couldn't be deleted, in one notice and no error dialog", async ({
    page,
  }) => {
    await page.goto("/settings/library/tags");

    await rowOfTag(page, "Sea")
      .getByRole("button", { name: "Delete Sea" })
      .click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t delete Sea. Try again.",
      reports,
    );
    await expect(rowOfTag(page, "Sea")).toBeVisible();
  });
});

test.describe("a deleted tag whose Undo the core refuses", () => {
  test.use({ backend: settingsBackend({ labelSeries: refused }) });

  test("says the Undo failed, in one notice and no error dialog", async ({
    page,
  }) => {
    await page.goto("/settings/library/tags");
    await page
      .getByRole("list", { name: "Tags" })
      .getByRole("listitem")
      .filter({ hasText: "Sea" })
      .getByRole("button", { name: "Delete Sea" })
      .click();

    await page
      .getByRole("region", { name: /^Notifications/u })
      .getByRole("button", { name: "Undo" })
      .click();

    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: "Couldn’t undo. Try again." }),
    ).toHaveCount(1);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    expect(reports.offered).toEqual([]);
  });
});

test.describe(
  "the app lock on an Android phone, when the core refuses to turn it off",
  { tag: "@native" },
  () => {
    test.use({
      backend: settingsBackend({
        appLock: () => ({ ...NEW_APP_LOCK, isOn: true }),
        turnAppLockOff: refused,
      }),
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's app lock");
    });

    test("says the app lock wasn't changed, in one notice and no error dialog", async ({
      page,
    }) => {
      await page.goto("/settings/privacy/app-lock");
      const lock = page.getByRole("switch", { name: "Lock Omnileaf" });
      await expect(lock).toBeChecked();

      await lock.click();

      await expectOnlyTheFailureNotice(
        page,
        "Couldn’t change the app lock. Try again.",
        reports,
      );
      await expect(lock).toBeChecked();
    });
  },
);
