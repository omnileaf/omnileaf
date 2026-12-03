import type { Locator, Page } from "@playwright/test";

import type { LibraryTag } from "../../src/lib/ipc/bindings.ts";
import { ErrorReports, notices, refused } from "./failed-actions.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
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

  await rowOf(page, "Sea").getByRole("button", { name: "Rename Sea" }).click();
  const dialog = page.getByRole("dialog", { name: "Rename Sea" });
  await dialog.getByRole("textbox", { name: "Tag" }).fill("Ocean");
  await dialog.getByRole("button", { name: "Rename" }).click();

  await expect(dialog).toBeHidden();
  await expect(rowOf(page, "Ocean")).toBeVisible();
});

test("undoes a tag rename and restores its series count", async ({ page }) => {
  await page.goto("/settings/library/tags");
  await rowOf(page, "Sea").getByRole("button", { name: "Rename Sea" }).click();
  const dialog = page.getByRole("dialog", { name: "Rename Sea" });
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
      undoLibraryChange: async (id) => {
        attempts += 1;
        if (tagRenamed !== undefined) {
          writes += 1;
        }
        const restored = await TAGS_BACKEND.undoLibraryChange(id);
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
    await rowOf(page, "Sea")
      .getByRole("button", { name: "Rename Sea" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Rename Sea" });
    await dialog.getByRole("textbox", { name: "Tag" }).fill("Ocean");
    await dialog.getByRole("button", { name: "Rename" }).click();
    await expect(rowOf(page, "Ocean")).toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();
    const failure = notices(page).filter({
      hasText: "Couldn't undo. Try again.",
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
    await rowOf(page, "Sea")
      .getByRole("button", { name: "Rename Sea" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Rename Sea" });
    const rename = dialog.getByRole("button", { name: "Rename" });
    await dialog.getByRole("textbox", { name: "Tag" }).fill("Ocean");
    await rename.click();
    await expect.poll(() => reports.offered.length).toBe(1);
    await page.getByRole("button", { name: "Don't send" }).click();
    await expect(
      notices(page).filter({ hasText: "Couldn't rename" }),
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
