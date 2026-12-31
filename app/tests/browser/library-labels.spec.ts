import type { Locator, Page } from "@playwright/test";

import type {
  LibraryCategory,
  SeriesLabels,
} from "../../src/lib/ipc/bindings.ts";
import { expectTheFailureSaidIn } from "./failed-actions.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  isUncovered,
  screenSizeOf,
  test,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(4);
const TAGS_CHANGED = "The tags changed. Check them and save again.";
const CATEGORIES = [
  { id: "reading", name: "Reading" },
  { id: "manga", name: "Manga" },
  { id: "comics", name: "Comics" },
] as LibraryCategory[];

function labelsFor(series: readonly string[]): SeriesLabels {
  const count = series.length;
  return {
    keepsLabels: true,
    categories: [
      { category: CATEGORIES[0] as LibraryCategory, holding: count },
      { category: CATEGORIES[1] as LibraryCategory, holding: 1 },
      { category: CATEGORIES[2] as LibraryCategory, holding: 0 },
    ],
    tags: [
      { tag: "Sea", holding: count },
      { tag: "Seinen", holding: 1 },
    ],
    suggestedTags: ["Slice of life", "Letters"],
  };
}

type WireChanges = Parameters<FakeBackend["labelSeries"]>[1];

let applied: { series: string[]; changes: WireChanges }[] = [];

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: [...LIBRARY], next: null }),
    librarySeriesCount: () => LIBRARY.length,
    libraryCategories: () => [...CATEGORIES],
    seriesLabels: (series) => labelsFor(series),
    labelSeries: (series, changes) => {
      applied = [...applied, { series: [...series], changes }];
      return null;
    },
  } satisfies FakeBackend,
});

test.beforeEach(() => {
  applied = [];
});

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

function dialogOf(page: Page): Locator {
  return page.getByRole("dialog", { name: "Categories and tags" });
}

async function pickTwo(page: Page): Promise<void> {
  await page.goto("/");
  await expect(seriesList(page).getByRole("listitem")).toHaveCount(
    LIBRARY.length,
  );
  const links = seriesList(page).getByRole("link");
  if (test.info().project.use.hasTouch === true) {
    const touch = { pointerType: "touch", pointerId: 3, isPrimary: true };
    await links.nth(0).dispatchEvent("pointerdown", touch);
    await page.waitForTimeout(600);
    const first = seriesList(page).getByRole("checkbox").nth(0);
    await first.dispatchEvent("pointerup", touch);
    await first.dispatchEvent("click", { detail: 1 });
  } else {
    await links.nth(0).click({ modifiers: ["ControlOrMeta"] });
  }
  await seriesList(page).getByRole("checkbox").nth(1).click();
}

async function openLabels(page: Page, from: "Categories" | "Tags") {
  await page
    .getByRole("group", { name: "Selected series" })
    .getByRole("button", { name: from })
    .click();
  await expect(dialogOf(page)).toBeVisible();
  return dialogOf(page);
}

async function done(page: Page): Promise<void> {
  await dialogOf(page).getByRole("button", { name: "Done" }).click();
  await expect(dialogOf(page)).toBeHidden();
}

test("shows each category ticked, half-ticked or not for the series picked", async ({
  page,
}) => {
  await pickTwo(page);

  const dialog = await openLabels(page, "Categories");

  await expect(dialog.getByRole("checkbox", { name: "Reading" })).toBeChecked();
  await expect(
    dialog.getByRole("checkbox", { name: /^Manga/ }),
  ).toHaveAttribute("aria-checked", "mixed");
  await expect(dialog.getByText("1 of the 2 are in it")).toBeVisible();
  await expect(
    dialog.getByRole("checkbox", { name: "Comics" }),
  ).not.toBeChecked();
});

test("puts every series picked in a category ticked, and takes them out of one unticked", async ({
  page,
}) => {
  await pickTwo(page);
  const dialog = await openLabels(page, "Categories");

  await dialog.getByRole("checkbox", { name: "Comics" }).click();
  await dialog.getByRole("checkbox", { name: /^Manga/ }).click();
  await dialog.getByRole("checkbox", { name: /^Manga/ }).click();
  await done(page);

  expect(applied).toHaveLength(1);
  expect(applied[0]?.series).toHaveLength(2);
  expect(applied[0]?.changes).toEqual({
    categoriesAdded: ["comics"],
    categoriesRemoved: ["manga"],
    categoriesCreated: [],
    tagsAdded: [],
    tagsRemoved: [],
  });
});

test("makes a new category for the series picked", async ({ page }) => {
  await pickTwo(page);
  const dialog = await openLabels(page, "Categories");

  await dialog.getByRole("textbox", { name: "New category" }).fill("Holiday");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("checkbox", { name: "Holiday" })).toBeChecked();
  await done(page);

  expect(applied[0]?.changes.categoriesCreated).toEqual(["Holiday"]);
});

test("saves both unfinished names for every series picked", async ({
  page,
}) => {
  await pickTwo(page);
  const dialog = await openLabels(page, "Categories");
  await dialog.getByRole("button", { name: "Add Letters" }).click();

  await dialog.getByRole("textbox", { name: "New category" }).fill(" Holiday ");
  await dialog.getByRole("textbox", { name: "Add a tag" }).fill(" letters ");
  await done(page);

  expect(applied).toEqual([
    {
      series: LIBRARY.slice(0, 2).map(({ id }) => id),
      changes: {
        categoriesAdded: [],
        categoriesRemoved: [],
        categoriesCreated: ["Holiday"],
        tagsAdded: ["Letters"],
        tagsRemoved: [],
      },
    },
  ]);
});

test("adds a tag typed and one suggested, and takes one off every series", async ({
  page,
}) => {
  await pickTwo(page);
  const dialog = await openLabels(page, "Tags");

  await expect(dialog.getByText("Seinen · 1 of 2")).toBeVisible();
  await dialog.getByRole("textbox", { name: "Add a tag" }).fill("Winter");
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Add Letters" }).click();
  await dialog.getByRole("button", { name: "Remove Sea" }).click();
  await done(page);

  expect(applied[0]?.changes).toEqual({
    categoriesAdded: [],
    categoriesRemoved: [],
    categoriesCreated: [],
    tagsAdded: ["Winter", "Letters"],
    tagsRemoved: ["Sea"],
  });
});

for (const from of ["Categories", "Tags"] as const) {
  test(`opens from ${from} with no field focused while there is something to pick`, async ({
    page,
  }) => {
    await pickTwo(page);

    const dialog = await openLabels(page, from);

    await expect(
      dialog.getByRole("checkbox", { name: "Reading" }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Add Letters" }),
    ).toBeVisible();
    await framesPassed(page);
    await expect(dialog).toBeFocused();
  });
}

test.describe("while the library has no category or tag yet", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: [...LIBRARY], next: null }),
      librarySeriesCount: () => LIBRARY.length,
      seriesLabels: () => ({
        keepsLabels: true,
        categories: [],
        tags: [],
        suggestedTags: [],
      }),
    } satisfies FakeBackend,
  });

  test("focuses New category when opened from Categories", async ({ page }) => {
    await pickTwo(page);

    const dialog = await openLabels(page, "Categories");

    await expect(
      dialog.getByRole("textbox", { name: "New category" }),
    ).toBeFocused();
  });

  test("focuses Add a tag when opened from Tags", async ({ page }) => {
    await pickTwo(page);

    const dialog = await openLabels(page, "Tags");

    await expect(
      dialog.getByRole("textbox", { name: "Add a tag" }),
    ).toBeFocused();
  });
});

function selectionBar(page: Page): Locator {
  return page.getByRole("group", { name: "Selected series" });
}

test("stops choosing once Done has applied the labels", async ({ page }) => {
  await pickTwo(page);
  const dialog = await openLabels(page, "Categories");

  await dialog.getByRole("checkbox", { name: "Comics" }).click();
  await done(page);

  await expect(selectionBar(page)).toBeHidden();
  await expect(seriesList(page).getByRole("checkbox")).toHaveCount(0);
});

test("keeps the series chosen when the dialog is closed without Done", async ({
  page,
}) => {
  await pickTwo(page);
  await openLabels(page, "Categories");

  await page.keyboard.press("Escape");

  await expect(dialogOf(page)).toBeHidden();
  await expect(selectionBar(page)).toBeVisible();
  await expect(
    seriesList(page).getByRole("checkbox", { checked: true }),
  ).toHaveCount(2);
});

test.describe("when the labels can't be saved", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: [...LIBRARY], next: null }),
      librarySeriesCount: () => LIBRARY.length,
      libraryCategories: () => [...CATEGORIES],
      seriesLabels: (series) => labelsFor(series),
      labelSeries: () => {
        throw new CommandFailure({
          code: "internal",
          message: "the catalog couldn't be written",
        });
      },
    } satisfies FakeBackend,
  });

  test("says so, keeping the dialog open and the series chosen", async ({
    page,
  }) => {
    await pickTwo(page);
    const dialog = await openLabels(page, "Categories");
    await dialog.getByRole("checkbox", { name: "Comics" }).click();

    await dialog.getByRole("button", { name: "Done" }).click();

    await expectTheFailureSaidIn(
      page,
      dialog,
      "Couldn’t change the categories and tags. Try again.",
    );
    await expect(dialog).toBeVisible();
    await expect(selectionBar(page)).toBeVisible();
    await expect(
      seriesList(page).getByRole("checkbox", { checked: true }),
    ).toHaveCount(2);
  });
});

test.describe("when the tags change before a save", () => {
  let saves = 0;
  test.beforeEach(() => {
    saves = 0;
  });
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: [...LIBRARY], next: null }),
      librarySeriesCount: () => LIBRARY.length,
      libraryCategories: () => [...CATEGORIES],
      seriesLabels: (series) => labelsFor(series),
      labelSeries: () => {
        saves += 1;
        if (saves === 1) {
          throw new CommandFailure({
            code: "tagsChanged",
            message: "the series' tags changed since they were read",
          });
        }
        return null;
      },
    } satisfies FakeBackend,
  });

  test("says so inside the dialog where a person sees it, keeping the series chosen", async ({
    page,
  }) => {
    await pickTwo(page);
    const dialog = await openLabels(page, "Categories");
    await dialog.getByRole("checkbox", { name: "Comics" }).click();

    await dialog.getByRole("button", { name: "Done" }).click();

    const alert = dialog.getByRole("alert");
    await expect(alert).toHaveText(TAGS_CHANGED);
    await expect(alert).toBeInViewport();
    await framesPassed(page);
    expect(await isUncovered(alert)).toBe(true);
    await expect(page.getByText(TAGS_CHANGED)).toHaveCount(1);
    await expect(
      seriesList(page).getByRole("checkbox", { checked: true }),
    ).toHaveCount(2);
  });
});

test("the dialog has no accessibility violations", async ({ page }) => {
  await pickTwo(page);
  await openLabels(page, "Categories");

  const violations = await accessibilityViolations(page);

  expect(violations).toEqual([]);
});

test.describe("while the library keeps no categories or tags", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: [...LIBRARY], next: null }),
      librarySeriesCount: () => LIBRARY.length,
    },
  });

  test("offers only Mark as read for the series picked", async ({ page }) => {
    await pickTwo(page);

    const bar = page.getByRole("group", { name: "Selected series" });

    await expect(
      bar.getByRole("button", { name: "Mark as read" }),
    ).toBeVisible();
    await expect(bar.getByRole("button", { name: "Categories" })).toHaveCount(
      0,
    );
    await expect(bar.getByRole("button", { name: "Tags" })).toHaveCount(0);
  });
});

interface FieldLook {
  readonly height: number;
  readonly corner: string;
  readonly inset: string;
  readonly above: string;
  readonly iconSize: string | null;
  readonly textSize: string;
  readonly ownLabels: number;
}

function fieldLookOf(field: Locator): Promise<FieldLook> {
  return field.evaluate((input) => {
    if (!(input instanceof HTMLInputElement) || input.parentElement === null) {
      throw new Error("the field has no box around it");
    }
    const box = input.parentElement;
    const style = getComputedStyle(box);
    return {
      height: Math.round(box.getBoundingClientRect().height),
      corner: style.borderTopLeftRadius,
      inset: style.paddingInlineStart,
      above: style.marginBlockStart,
      iconSize: box.querySelector("svg")?.getAttribute("width") ?? null,
      textSize: getComputedStyle(input).fontSize,
      ownLabels: input.labels?.length ?? 0,
    };
  });
}

const SHARED_FIELD_LOOK = {
  height: 36,
  corner: "10px",
  inset: "12px",
  iconSize: "16",
  textSize: "14px",
  ownLabels: 0,
} as const;

const IPAD_FIELD_LOOK = {
  ...SHARED_FIELD_LOOK,
  height: 44,
  corner: "0px",
  inset: "0px",
  iconSize: "20",
  textSize: "17px",
} as const;

async function expectSharedFields(
  page: Page,
  look: Omit<FieldLook, "above">,
  aboveNewCategory: string,
): Promise<void> {
  await pickTwo(page);
  const dialog = await openLabels(page, "Tags");

  expect(
    await fieldLookOf(dialog.getByRole("textbox", { name: "New category" })),
  ).toEqual({ ...look, above: aboveNewCategory });
  expect(
    await fieldLookOf(dialog.getByRole("textbox", { name: "Add a tag" })),
  ).toEqual({ ...look, above: "0px" });
}

test("keeps New category and Add a tag as boxes with an icon before the words and no label of their own away from Android", async ({
  page,
}) => {
  await expectSharedFields(page, SHARED_FIELD_LOOK, "8px");
});

test.describe("on an iPad", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: [...LIBRARY], next: null }),
      librarySeriesCount: () => LIBRARY.length,
      libraryCategories: () => [...CATEGORIES],
      seriesLabels: (series) => labelsFor(series),
      appInfo: () => fakeAppInfo("ios"),
    },
  });
  test.beforeEach(({ browserName, page }) => {
    test.skip(
      browserName !== "webkit" || screenSizeOf(page) !== "tablet",
      "an iPad is WebKit at a tablet's size",
    );
  });

  test("sets New category and Add a tag as rows of their plates, an icon before the words and no label of their own", async ({
    page,
  }) => {
    await expectSharedFields(page, IPAD_FIELD_LOOK, "0px");
  });
});
