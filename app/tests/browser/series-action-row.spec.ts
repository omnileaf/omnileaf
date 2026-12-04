import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  EXPANDED_MIN_WIDTH,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  expectNothingReal,
  turnOnScreenshotMode,
} from "./screenshot-mode-names.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const FILE_TAG = "Sample Shore";
const SUGGESTED_TAG = "Sample Letters";
const TYPED_TAG = "Sample Winter";
const CATEGORY = { id: "holiday", name: "Sample Holiday" };
const READING_STATE_NOTICE = "Reading state · set with Trackers, coming soon";

let shelf: FakeShelf;
let fileTags: string[];
let personalTags: string[];
let labelled: string[][];
let readLabelsFor: string[][];
let changes: Parameters<FakeBackend["labelSeries"]>[1] | undefined;
let keepsLabels: boolean;

test.describe("the Series action row", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      seriesOverview: async (id) => ({
        ...(await shelf.backend().seriesOverview(id)),
        tags: [...fileTags, ...personalTags],
      }),
      seriesBooks: (...args) => shelf.backend().seriesBooks(...args),
      markBooks: (...args) => shelf.backend().markBooks(...args),
      keepsDetailEdits: () => true,
      seriesLabels: (series) => {
        readLabelsFor.push([...series]);
        const hasSeries = series.includes(SERIES_ID);
        return {
          keepsLabels,
          categories: [{ category: CATEGORY, holding: 0 }],
          tags: hasSeries
            ? [...fileTags, ...personalTags].map((tag) => ({ tag, holding: 1 }))
            : [],
          suggestedTags: hasSeries ? [SUGGESTED_TAG] : [],
        };
      },
      labelSeries: (series, applied) => {
        labelled.push([...series]);
        changes = applied;
        fileTags = fileTags.filter((tag) => !applied.tagsRemoved.includes(tag));
        personalTags = [
          ...personalTags.filter((tag) => !applied.tagsRemoved.includes(tag)),
          ...applied.tagsAdded,
        ];
        return null;
      },
    },
  });

  test.beforeEach(() => {
    shelf = new FakeShelf([{ state: "notStarted" }, { state: "notStarted" }]);
    fileTags = [FILE_TAG];
    personalTags = [];
    labelled = [];
    readLabelsFor = [];
    changes = undefined;
    keepsLabels = true;
  });

  function about(page: Page): Locator {
    return page.getByRole("region", { name: "About this series" });
  }

  function tagButton(page: Page): Locator {
    return about(page).getByRole("button", { name: /^Tags( for .+)?$/ });
  }

  function sheet(page: Page): Locator {
    return page.getByRole("dialog", { name: "Categories and tags" });
  }

  function more(page: Page): Locator {
    return page.getByRole("button", {
      name: `More for ${SERIES_TITLE}`,
      exact: true,
    });
  }

  async function openTags(page: Page): Promise<void> {
    const button = tagButton(page);
    await expect(button).toBeEnabled();
    if (test.info().project.use.hasTouch === true) {
      await button.tap();
    } else {
      await button.press("Enter");
    }
    await expect(sheet(page)).toBeVisible();
  }

  test("saves category and tag edits for this series and refreshes its tags", async ({
    page,
  }) => {
    const retainedTag = "Sample Lake";
    fileTags.push(retainedTag);
    await page.goto(`/series/${SERIES_ID}`);
    const title =
      viewportOf(page).width >= EXPANDED_MIN_WIDTH
        ? "Tags"
        : `Tags for ${SERIES_TITLE}`;
    await expect(tagButton(page)).toHaveAccessibleName(title);
    await expect(
      about(page).getByRole("link", { name: FILE_TAG }),
    ).toBeVisible();

    await openTags(page);
    const dialog = sheet(page);
    await expect(dialog).toHaveAccessibleDescription("For 1 series");
    const category = dialog.getByRole("checkbox", { name: CATEGORY.name });
    await expect(category).not.toBeChecked();
    await category.press("Space");
    await expect(category).toBeChecked();
    const field = dialog.getByRole("textbox", { name: "Add a tag" });
    await field.fill(TYPED_TAG);
    await field.press("Enter");
    await dialog
      .getByRole("button", { name: `Add ${SUGGESTED_TAG}` })
      .press("Enter");
    await dialog
      .getByRole("button", { name: `Remove ${FILE_TAG}` })
      .press("Enter");
    await dialog.getByRole("button", { name: "Done" }).press("Enter");

    await expect(dialog).toBeHidden();
    expect(readLabelsFor.filter((series) => series.length > 0)).toEqual([
      [SERIES_ID],
    ]);
    expect(labelled).toEqual([[SERIES_ID]]);
    expect(changes).toEqual({
      categoriesAdded: [CATEGORY.id],
      categoriesRemoved: [],
      categoriesCreated: [],
      tagsAdded: [TYPED_TAG, SUGGESTED_TAG],
      tagsRemoved: [FILE_TAG],
    });
    expect(personalTags).toEqual([TYPED_TAG, SUGGESTED_TAG]);
    await expect(
      about(page).getByRole("link", { name: retainedTag }),
    ).toBeVisible();
    await expect(about(page).getByRole("link", { name: FILE_TAG })).toHaveCount(
      0,
    );
    await expect(
      about(page).getByRole("link", { name: TYPED_TAG }),
    ).toBeVisible();
    await expect(
      about(page).getByRole("link", { name: SUGGESTED_TAG }),
    ).toBeVisible();
  });

  test("discards a draft tag when the sheet is cancelled", async ({ page }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await openTags(page);
    const dialog = sheet(page);
    const field = dialog.getByRole("textbox", { name: "Add a tag" });
    await field.fill(TYPED_TAG);
    await field.press("Enter");
    await expect(
      dialog.getByRole("button", { name: `Remove ${TYPED_TAG}` }),
    ).toBeVisible();

    if (viewportOf(page).width >= MEDIUM_MIN_WIDTH) {
      await dialog.getByRole("button", { name: "Cancel" }).press("Enter");
    } else {
      await page.keyboard.press("Escape");
    }

    await expect(dialog).toBeHidden();
    expect(labelled).toEqual([]);
    if (test.info().project.use.hasTouch !== true) {
      await expect(tagButton(page)).toBeFocused();
    }
    if (viewportOf(page).width < EXPANDED_MIN_WIDTH) {
      await more(page).press("Enter");
      await page
        .getByRole("menuitem", { name: "Categories and tags…" })
        .press("Enter");
      await expect(dialog).toBeVisible();
    } else {
      await openTags(page);
    }
    await expect(
      dialog.getByRole("button", { name: `Remove ${FILE_TAG}` }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: `Remove ${TYPED_TAG}` }),
    ).toHaveCount(0);
  });

  test("keeps the unavailable Tags control inert when the library cannot keep labels", async ({
    page,
  }) => {
    keepsLabels = false;
    await page.goto(`/series/${SERIES_ID}`);
    const button = tagButton(page);

    await expect(button).toBeDisabled();
    await button.press("Enter");

    await expect(sheet(page)).toBeHidden();
    if (viewportOf(page).width < EXPANDED_MIN_WIDTH) {
      await more(page).press("Enter");
      await expect(page.getByRole("menu")).toBeVisible();
      await expect(
        page.getByRole("menuitem", { name: "Categories and tags…" }),
      ).toHaveCount(0);
    }
    await expect.poll(() => readLabelsFor).toEqual([[]]);
    expect(labelled).toEqual([]);
  });

  test("uses stand-in names when opening Tags in Screenshot mode", async ({
    page,
  }) => {
    await turnOnScreenshotMode(page);
    await page.goto(`/series/${SERIES_ID}`);

    await expect(
      about(page).getByRole("button", { name: /^Edit details/ }),
    ).toHaveCount(0);
    await openTags(page);

    const dialog = sheet(page);
    await expect(
      dialog.getByRole("checkbox", { name: /^Category \d+$/ }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: /^Remove Tag \d+$/ }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: /^Add Tag \d+$/ }),
    ).toBeVisible();
    await expectNothingReal(page, "the Series Tags sheet", [
      /Sample Series 04/,
      /Sample Shore/,
      /Sample Letters/,
      /Sample Holiday/,
    ]);
  });

  test("explains Reading state and updates it only as reading progress changes", async ({
    page,
  }) => {
    await page.goto(`/series/${SERIES_ID}`);
    const unread = about(page).getByRole("button", {
      name: "Reading state: Unread",
    });
    await expect(unread).toBeDisabled();

    if (test.info().project.use.hasTouch === true) {
      await unread.tap({ force: true });
    } else {
      await unread.press("Enter");
    }

    await expect(
      page.getByText(READING_STATE_NOTICE, { exact: true }),
    ).toBeVisible();
    await expect(unread).toHaveAccessibleDescription(READING_STATE_NOTICE);
    await expect(unread).toBeVisible();
    if (test.info().project.use.hasTouch !== true) {
      await page.keyboard.press("Escape");
      await expect(
        page.getByText(READING_STATE_NOTICE, { exact: true }),
      ).toBeHidden();
      await expect(unread).toBeFocused();
    }
    expect(shelf.marked).toEqual([]);

    await about(page)
      .getByRole("button", { name: /^Mark (.+ )?read$/ })
      .click();
    await expect(
      about(page).getByRole("button", { name: "Reading state: Read" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(unread).toBeDisabled();

    shelf.readTo(0, 1);
    await page.reload();
    await expect(
      about(page).getByRole("button", { name: "Reading state: Reading" }),
    ).toBeDisabled();
  });
});
