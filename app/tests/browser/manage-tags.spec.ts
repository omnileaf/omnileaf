import type { Locator, Page } from "@playwright/test";

import type { LibraryTag } from "../../src/lib/ipc/bindings.ts";
import { ErrorReports, notices, refused } from "./failed-actions.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { SCREENSHOT_MODE_SHORTCUT } from "./screenshot-mode-names.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";

const SEINEN_SERIES = ["0190a3e4-0000-8000-8000-000000000004"];
const FIRST_TAGS: readonly LibraryTag[] = [
  { name: "Slice of life", seriesCount: 12 },
  { name: "Seinen", seriesCount: 1 },
  { name: "Sea", seriesCount: 3 },
];
const TOUCH_BUTTON = { width: 48, height: 48 };
const ANDROID_PHONE_BUTTON = { width: 40, height: 40 };
const COMPACT_BUTTON = { width: 32, height: 32 };

let tags: LibraryTag[] = [...FIRST_TAGS];
let tagRenamed: { from: string; to: string } | undefined;
let tagsPutBack: readonly string[] | undefined;

const TAGS_BACKEND = {
  ...DEFAULT_BACKEND,
  libraryTags: () => tags,
  renameLibraryTagUndoable: (tag, to) => {
    tags = tags.map((one) => (one.name === tag ? { ...one, name: to } : one));
    tagRenamed = { from: tag, to };
    return 1;
  },
  undoLibraryChange: (id) => {
    if (id !== 1) {
      return "unavailable";
    }
    if (tagRenamed !== undefined) {
      const { from, to } = tagRenamed;
      tags = tags.map((one) =>
        one.name === to ? { ...one, name: from } : one,
      );
      tagRenamed = undefined;
    }
    return "restored";
  },
  removeLibraryTag: (tag) => {
    tags = tags.filter((one) => one.name !== tag);
    return tag === "Seinen" ? SEINEN_SERIES : [];
  },
  labelSeries: (_series, changes) => {
    tagsPutBack = changes.tagsAdded;
    return null;
  },
} satisfies FakeBackend;

test.use({ backend: TAGS_BACKEND });

test.beforeEach(() => {
  tags = [...FIRST_TAGS];
  tagsPutBack = undefined;
  tagRenamed = undefined;
});

function tagList(page: Page): Locator {
  return page.getByRole("list", { name: "Tags" });
}

function rowOf(page: Page, tag: string): Locator {
  return tagList(page).getByRole("listitem").filter({ hasText: tag });
}

/** Waits for the dialog to come to rest, since a press on a sheet still sliding up lands beside the button it was aimed at. */
async function openRenameOfSea(page: Page): Promise<Locator> {
  await rowOf(page, "Sea").getByRole("button", { name: "Rename Sea" }).click();
  const dialog = page.getByRole("dialog", { name: "Rename Sea" });
  await expect(dialog).toBeVisible();
  await settle(dialog);
  return dialog;
}

async function sizesOfRowButtons(
  page: Page,
  tag: string,
): Promise<readonly { width: number; height: number }[]> {
  const row = rowOf(page, tag);
  return Promise.all(
    [`Rename ${tag}`, `Delete ${tag}`].map(async (name) => {
      const { width, height } = await boxOf(row.getByRole("button", { name }));
      return { width, height };
    }),
  );
}

test("lists every tag with how many series carry it", async ({ page }) => {
  await page.goto("/settings/library/tags");

  await expect(tagList(page).getByRole("listitem")).toHaveCount(3);
  await expect(rowOf(page, "Slice of life")).toContainText("12 series");
  await expect(page.getByText("3 tags.", { exact: false })).toBeVisible();
});

test("finds a tag by what's typed", async ({ page }) => {
  await page.goto("/settings/library/tags");

  await page.getByRole("searchbox", { name: "Find a tag" }).fill("se");

  await expect(tagList(page).getByRole("listitem")).toHaveText([
    /Seinen/,
    /Sea/,
  ]);
});

test("renames a tag", async ({ page }) => {
  await page.goto("/settings/library/tags");

  const dialog = await openRenameOfSea(page);
  await dialog.getByRole("textbox", { name: "Tag" }).fill("Ocean");
  await dialog.getByRole("button", { name: "Rename" }).click();

  await expect(dialog).toBeHidden();
  await expect(rowOf(page, "Ocean")).toBeVisible();
});

test("undoes a tag rename and restores its series count", async ({ page }) => {
  await page.goto("/settings/library/tags");
  const dialog = await openRenameOfSea(page);
  await dialog.getByRole("textbox", { name: "Tag" }).fill("Ocean");
  await dialog.getByRole("button", { name: "Rename" }).click();
  await expect(rowOf(page, "Ocean")).toBeVisible();

  await page.getByRole("button", { name: "Undo" }).click();

  await expect(
    rowOf(page, "Sea").filter({ hasText: "3 series" }),
  ).toBeVisible();
  await expect(rowOf(page, "Ocean")).toHaveCount(0);
});

test.describe("when Undo succeeds but its response is lost", () => {
  let attempts = 0;
  let writes = 0;

  test.use({
    backend: {
      ...TAGS_BACKEND,
      undoLibraryChange: (id) => {
        attempts += 1;
        if (tagRenamed !== undefined) {
          writes += 1;
        }
        const restored = TAGS_BACKEND.undoLibraryChange(id);
        return attempts === 1 ? refused() : restored;
      },
    },
  });

  test("retries by using the same Undo receipt without writing a second time", async ({
    page,
  }) => {
    attempts = 0;
    writes = 0;
    await page.goto("/settings/library/tags");
    const dialog = await openRenameOfSea(page);
    await dialog.getByRole("textbox", { name: "Tag" }).fill("Ocean");
    await dialog.getByRole("button", { name: "Rename" }).click();
    await expect(rowOf(page, "Ocean")).toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();
    const failure = notices(page).filter({
      hasText: "Couldn’t undo. Try again.",
    });
    await expect(failure).toBeVisible();
    await failure.getByRole("button", { name: "Undo" }).click();

    await expect(
      rowOf(page, "Sea").filter({ hasText: "3 series" }),
    ).toBeVisible();
    expect(attempts).toBe(2);
    expect(writes).toBe(1);
  });
});

test.describe("recovering a tag rename's Undo", () => {
  let attempts: number;
  let writes: number;
  let interrupted: "pending" | "refused";
  let late: PromiseWithResolvers<"restored">;

  test.use({
    backend: {
      ...TAGS_BACKEND,
      undoLibraryChange: (id) => {
        attempts += 1;
        if (tagRenamed !== undefined) {
          writes += 1;
        }
        const restored = TAGS_BACKEND.undoLibraryChange(id);
        if (attempts !== 1) {
          return restored;
        }
        return interrupted === "pending" ? late.promise : refused();
      },
    },
  });

  test.beforeEach(() => {
    attempts = 0;
    writes = 0;
    late = Promise.withResolvers();
  });

  async function renameSea(page: Page): Promise<void> {
    await page.goto("/settings/library/tags");
    const dialog = await openRenameOfSea(page);
    await dialog.getByRole("textbox", { name: "Tag" }).fill("Ocean");
    await dialog.getByRole("button", { name: "Rename" }).click();
    await expect(rowOf(page, "Ocean")).toBeVisible();
  }

  test("offers Retry while the first Undo response is missing and ignores a late reply", async ({
    page,
  }) => {
    interrupted = "pending";
    await renameSea(page);
    await page.clock.install();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => attempts).toBe(1);

    await page.clock.fastForward(6_000);
    const failed = notices(page).filter({
      hasText: "Couldn’t undo. Try again.",
    });
    await failed.getByRole("button", { name: "Undo" }).click();
    await expect(rowOf(page, "Sea")).toBeVisible();
    late.resolve("restored");

    expect(attempts).toBe(2);
    expect(writes).toBe(1);
  });

  test("keeps the retry under a private-safe notice in Screenshot mode", async ({
    page,
  }) => {
    interrupted = "refused";
    await renameSea(page);
    await page.getByRole("button", { name: "Undo" }).click();
    const failed = notices(page).filter({
      hasText: "Couldn’t undo. Try again.",
    });
    await expect(failed).toBeVisible();

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
    await expect(
      page.getByText("Screenshot mode is on", { exact: true }),
    ).toBeAttached();
    await failed.getByRole("button", { name: "Undo" }).click();

    await expect.poll(() => attempts).toBe(2);
    expect(writes).toBe(1);
  });
});

test.describe("when dismissal of an Undo offer loses its response", () => {
  let dismissed: number[];
  const neverFinished = new Promise<null>(() => undefined);
  test.use({
    backend: {
      ...TAGS_BACKEND,
      dismissLibraryUndo: (id) => {
        dismissed.push(id);
        return dismissed.length === 1 ? neverFinished : null;
      },
    },
  });

  test("repeats dismissal with the same receipt and keeps the notice dismissed", async ({
    page,
  }) => {
    dismissed = [];
    await page.goto("/settings/library/tags");
    const dialog = await openRenameOfSea(page);
    await dialog.getByRole("textbox", { name: "Tag" }).fill("Ocean");
    await dialog.getByRole("button", { name: "Rename" }).click();
    await expect(rowOf(page, "Ocean")).toBeVisible();
    await page.clock.install();

    const offer = notices(page).filter({ hasText: "Renamed Sea" });
    await offer.getByRole("button", { name: "Dismiss" }).click();
    await expect.poll(() => dismissed).toEqual([1]);
    await page.clock.fastForward(6_000);

    await expect.poll(() => dismissed).toEqual([1, 1]);
    await expect(offer).toHaveCount(0);
  });
});

test.describe("when the first tag rename rejects", () => {
  const reports = new ErrorReports();
  let attempts: number;

  test.use({
    backend: {
      ...TAGS_BACKEND,
      renameLibraryTagUndoable: (tag, to) => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error("the rename command could not be invoked");
        }
        return TAGS_BACKEND.renameLibraryTagUndoable(tag, to);
      },
      offerInterfaceErrorReport: reports.offer,
    },
  });

  test("reports the rejection and allows the rename to be attempted again", async ({
    page,
  }) => {
    attempts = 0;
    reports.clear();
    await page.goto("/settings/library/tags");
    const dialog = await openRenameOfSea(page);
    const rename = dialog.getByRole("button", { name: "Rename" });
    await dialog.getByRole("textbox", { name: "Tag" }).fill("Ocean");
    await rename.click();
    await expect.poll(() => reports.offered.length).toBe(1);
    await page.getByRole("button", { name: "Don’t send" }).click();
    await expect(
      notices(page).filter({ hasText: "Couldn’t rename" }),
    ).toHaveCount(0);

    await rename.click();

    await expect.poll(() => attempts).toBe(2);
    await expect(dialog).toBeHidden();
    await expect(rowOf(page, "Ocean")).toBeVisible();
    expect(attempts).toBe(2);
  });
});

test("deletes a tag at once, and puts it back with Undo", async ({ page }) => {
  await page.goto("/settings/library/tags");

  await rowOf(page, "Seinen")
    .getByRole("button", { name: "Delete Seinen" })
    .click();
  await expect(rowOf(page, "Seinen")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();

  await expect.poll(() => tagsPutBack).toEqual(["Seinen"]);
});

test.describe("while a tag is still being deleted", () => {
  let asked: string[];
  let seriesPutBack: readonly string[][];
  let deleting: PromiseWithResolvers<undefined>;

  test.use({
    backend: {
      ...TAGS_BACKEND,
      removeLibraryTag: async (tag) => {
        asked.push(tag);
        await deleting.promise;
        const isKept = tags.some(({ name }) => name === tag);
        return isKept ? TAGS_BACKEND.removeLibraryTag(tag) : null;
      },
      labelSeries: (series) => {
        seriesPutBack = [...seriesPutBack, [...series]];
        return null;
      },
    },
  });

  test.beforeEach(() => {
    asked = [];
    seriesPutBack = [];
    deleting = Promise.withResolvers();
  });

  test("deletes it once however often Delete is pressed, so Undo puts it back on its series", async ({
    page,
  }) => {
    await page.goto("/settings/library/tags");
    const press = rowOf(page, "Seinen").getByRole("button", {
      name: "Delete Seinen",
    });

    await press.click();
    await press.click();
    await expect.poll(() => asked.length).toBeGreaterThan(0);
    deleting.resolve(undefined);
    await expect(rowOf(page, "Seinen")).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();

    await expect.poll(() => seriesPutBack).toEqual([SEINEN_SERIES]);
    expect(asked).toEqual(["Seinen"]);
  });

  test("keeps the last Undo when the next tag was already deleted elsewhere", async ({
    page,
  }) => {
    deleting.resolve(undefined);
    await page.goto("/settings/library/tags");
    await rowOf(page, "Seinen")
      .getByRole("button", { name: "Delete Seinen" })
      .click();
    const offer = notices(page).filter({ hasText: "Seinen deleted" });
    await expect(offer).toBeVisible();

    tags = tags.filter(({ name }) => name !== "Sea");
    await rowOf(page, "Sea")
      .getByRole("button", { name: "Delete Sea" })
      .click();
    await expect(rowOf(page, "Sea")).toHaveCount(0);
    await settle(offer);
    await offer.getByRole("button", { name: "Undo" }).click();

    await expect.poll(() => seriesPutBack).toEqual([SEINEN_SERIES]);
    expect(asked).toEqual(["Seinen", "Sea"]);
  });
});

test("says when the library keeps no tags yet", async ({ page }) => {
  tags = [];
  await page.goto("/settings/library/tags");

  await expect(page.getByText("No tags yet.", { exact: false })).toBeVisible();
});

test("opens Manage tags from Settings > Library, saying how many tags there are", async ({
  page,
}) => {
  await page.goto("/settings/library");

  const link = page.getByRole("link", { name: /^Manage tags/ });
  await expect(link).toContainText("3 tags");
  await link.click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Manage tags" }),
  ).toBeVisible();
});

test("has no accessibility violations", async ({ page }) => {
  await page.goto("/settings/library/tags");
  await expect(tagList(page)).toBeVisible();

  expect(await accessibilityViolations(page)).toEqual([]);
});

for (const platform of ["android"] as const) {
  test.describe(`on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use({
      backend: {
        ...TAGS_BACKEND,
        appInfo: onPlatform(platform).backend.appInfo,
      },
    });

    test("sizes Rename and Delete as the boards do", async ({ page }) => {
      const button =
        viewportOf(page).width < MEDIUM_MIN_WIDTH
          ? ANDROID_PHONE_BUTTON
          : TOUCH_BUTTON;

      await page.goto("/settings/library/tags");

      expect(await sizesOfRowButtons(page, "Slice of life")).toEqual([
        button,
        button,
      ]);
    });
  });
}

test.describe("on a Linux desktop", () => {
  test("sizes Rename and Delete as the boards do", async ({ page }) => {
    await page.goto("/settings/library/tags");

    expect(await sizesOfRowButtons(page, "Slice of life")).toEqual([
      COMPACT_BUTTON,
      COMPACT_BUTTON,
    ]);
  });
});
