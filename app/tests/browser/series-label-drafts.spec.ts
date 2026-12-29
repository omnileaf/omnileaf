import type { Locator, Page } from "@playwright/test";

import { crossTo, NARROW_WINDOW, WIDE_WINDOW } from "./cross-width.ts";
import {
  expectTheFailureSaidIn,
  notices,
  refused,
  WRITE_REFUSED,
} from "./failed-actions.ts";
import {
  CommandFailure,
  commandsAsked,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  expect,
  framesPassed,
  isUncovered,
  LARGEST_TEXT_SCALE,
  setTextScale,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import {
  expectNothingReal,
  SCREENSHOT_MODE_SHORTCUT,
} from "./screenshot-mode-names.ts";
import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { freshSampleLibraryOn } from "./screens.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const PRIVATE_CATEGORY = "Sample Draft Category";
const PRIVATE_TAG = "Sample Draft Tag";
const PRIVATE_TEXT = "Sample Unfinished Tag";
const FILE_TAG = "Sample Shore";
const SAVE_FAILED = "Couldn’t change the categories and tags. Try again.";
const TAGS_CHANGED = "The tags changed. Check them and save again.";
const CHANGED_FILE_TAG = "Sample Squall";
const GONE_TAG = "Sample Gale";
const STAGED_TAG = "Sample Swell";

type Labels = Awaited<ReturnType<FakeBackend["seriesLabels"]>>;
const LABELS: Labels = {
  keepsLabels: true,
  categories: [],
  tags: [{ tag: FILE_TAG, holding: 1 }],
  suggestedTags: [],
};

let loadLabels: FakeBackend["seriesLabels"];
let saveLabels: FakeBackend["labelSeries"];
let applied: Parameters<FakeBackend["labelSeries"]>[1][];

test.use({
  backend: {
    ...new FakeShelf([{ state: "notStarted" }]).backend(),
    seriesLabels: (series) => (series.length > 0 ? loadLabels(series) : LABELS),
    labelSeries: (series, changes) => saveLabels(series, changes),
  },
});

test.beforeEach(() => {
  loadLabels = () => LABELS;
  saveLabels = (_series, changes) => {
    applied.push(changes);
    return null;
  };
  applied = [];
});

function tagAction(page: Page): Locator {
  return page
    .getByRole("region", { name: "About this series" })
    .getByRole("button", { name: /^Tags( for .+)?$/ });
}

async function openLabels(page: Page): Promise<Locator> {
  const action = tagAction(page);
  await expect(action).toBeEnabled();
  await action.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Categories and tags" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function stageTag(dialog: Locator): Promise<void> {
  const tag = dialog.getByRole("textbox", { name: "Add a tag" });
  await tag.fill(PRIVATE_TAG);
  await tag.press("Enter");
  await expect(
    dialog.getByRole("button", { name: `Remove ${PRIVATE_TAG}` }),
  ).toBeVisible();
}

for (const motion of [
  "enabled",
  "unsupported easing",
  "reduced",
  "sheets disabled",
] as const) {
  test(
    `confirms accepted labels in place with motion ${motion}`,
    { tag: "@native" },
    async ({ page }) => {
      if (motion === "reduced") {
        await page.emulateMedia({ reducedMotion: "reduce" });
      }
      if (motion === "sheets disabled") {
        await page.addInitScript((key) => {
          localStorage.setItem(key, "sheets");
        }, ANIMATIONS_PREFERENCE_KEY);
      }
      const suggestion = "Sample Letters";
      loadLabels = () => ({ ...LABELS, suggestedTags: [suggestion] });
      saveLabels = (_series, changes) => {
        applied.push(changes);
        return applied.length === 1 ? refused() : null;
      };
      await page.goto(`/series/${SERIES_ID}`);
      if (motion === "unsupported easing") {
        await page.addStyleTag({
          content:
            '[role="dialog"] * { --ease-effects: unsupported(0, 1) !important; }',
        });
      }
      const confirmed = await page.evaluateHandle(() => {
        const labels: string[] = [];
        const prototype: {
          animate: (
            this: Element,
            ...args: Parameters<Element["animate"]>
          ) => Animation;
        } = Element.prototype;
        const { animate } = prototype;
        Element.prototype.animate = function (this: Element, ...args) {
          const animation = animate.apply(this, args);
          if (this.closest('[role="dialog"]') !== null) {
            labels.push(this.textContent.trim());
          }
          return animation;
        };
        return labels;
      });
      const dialog = await openLabels(page);
      const category = dialog.getByRole("textbox", { name: "New category" });
      const tag = dialog.getByRole("textbox", { name: "Add a tag" });
      const done = dialog.getByRole("button", { name: "Done" });
      await expect(
        dialog.getByRole("button", { name: `Remove ${FILE_TAG}` }),
      ).toBeVisible();

      await category.fill(PRIVATE_CATEGORY);
      await tag.fill(PRIVATE_TAG);
      expect(await confirmed.jsonValue()).toEqual([]);
      await category.press("Enter");
      await expect(category).toBeFocused();
      await tag.press("Enter");
      await expect(tag).toBeFocused();
      await dialog.getByRole("button", { name: `Add ${suggestion}` }).click();
      await expect(
        dialog.getByRole("button", { name: `Remove ${suggestion}` }),
      ).toBeVisible();

      const expected =
        motion === "enabled" || motion === "unsupported easing"
          ? [PRIVATE_CATEGORY, PRIVATE_TAG, suggestion]
          : [];
      expect(await confirmed.jsonValue()).toEqual(expected);
      await tag.fill(PRIVATE_TAG);
      await tag.press("Enter");
      await tag.fill(PRIVATE_TEXT);
      await done.click();
      await expectTheFailureSaidIn(page, dialog, SAVE_FAILED);
      expect(await confirmed.jsonValue()).toEqual(expected);
      await done.click();
      await expect(dialog).toBeHidden();
      expect(applied[0]).toMatchObject({
        categoriesCreated: [PRIVATE_CATEGORY],
        tagsAdded: [PRIVATE_TAG, suggestion, PRIVATE_TEXT],
      });
      expect(applied[1]).toEqual(applied[0]);
    },
  );
}

test.describe("saving a pending tag in the sample library", () => {
  const sample = freshSampleLibraryOn("android");
  const series = sampleSeriesId(1);
  test.use({
    backend: {
      ...sample.backend,
      labelSeries: (selected, changes) => {
        applied.push(changes);
        return sample.backend.labelSeries(selected, changes);
      },
    },
  });
  test.beforeEach(() => {
    sample.startAfresh();
  });

  test(
    "saves Aurora once on Done without pressing Enter on a series with no tags",
    { tag: "@native" },
    async ({ page }) => {
      await page.goto(`/series/${series}`);
      const dialog = await openLabels(page);
      const tag = dialog.getByRole("textbox", { name: "Add a tag" });
      await expect(tag).toBeEnabled();
      await expect(
        dialog.getByRole("button", { name: /^Remove / }),
      ).toHaveCount(0);

      await tag.fill("Aurora");
      await dialog.getByRole("button", { name: "Done" }).click();

      await expect(dialog).toBeHidden();
      expect(applied.map(({ tagsAdded }) => tagsAdded)).toEqual([["Aurora"]]);
      await openLabels(page);
      await expect(
        dialog.getByRole("button", { name: "Remove Aurora", exact: true }),
      ).toHaveCount(1);
    },
  );
});

for (const [field, applies] of [
  ["New category", "categoriesCreated"],
  ["Add a tag", "tagsAdded"],
] as const) {
  test(
    `goes on typing in ${field} while the window crosses a width`,
    { tag: "@native" },
    async ({ page }) => {
      await page.setViewportSize(NARROW_WINDOW);
      await page.goto(`/series/${SERIES_ID}`);
      const dialog = await openLabels(page);
      const typed = dialog.getByRole("textbox", { name: field });
      await typed.click();
      await page.keyboard.type("Night");

      await crossTo(page, WIDE_WINDOW, dialog);
      await expect(typed).toBeFocused();
      await page.keyboard.type(" at");
      await crossTo(page, NARROW_WINDOW, dialog);
      await expect(typed).toBeFocused();
      await page.keyboard.type(" sea");
      await expect(typed).toHaveValue("Night at sea");
      await dialog.getByRole("button", { name: "Done" }).click();

      await expect(dialog).toBeHidden();
      expect(applied).toMatchObject([{ [applies]: ["Night at sea"] }]);
    },
  );
}

test(
  "retries a failed save with the same pending category and tag",
  { tag: "@native" },
  async ({ page }) => {
    saveLabels = (_series, changes) => {
      applied.push(changes);
      return applied.length === 1 ? refused() : null;
    };
    await page.goto(`/series/${SERIES_ID}`);
    const dialog = await openLabels(page);
    const category = dialog.getByRole("textbox", { name: "New category" });
    const tag = dialog.getByRole("textbox", { name: "Add a tag" });
    const done = dialog.getByRole("button", { name: "Done" });

    await category.fill(PRIVATE_CATEGORY);
    await tag.fill(PRIVATE_TAG);
    await done.click();
    await expectTheFailureSaidIn(page, dialog, SAVE_FAILED);
    await done.click();

    await expect(dialog).toBeHidden();
    expect(applied).toHaveLength(2);
    expect(applied[0]).toMatchObject({
      categoriesCreated: [PRIVATE_CATEGORY],
      tagsAdded: [PRIVATE_TAG],
    });
    expect(applied[1]).toEqual(applied[0]);
  },
);

test(
  "lets the user correct an invalid pending tag and save a suggested name",
  { tag: "@native" },
  async ({ page }) => {
    const tooLong = "Aurora".repeat(100);
    loadLabels = () => ({ ...LABELS, suggestedTags: ["Aurora"] });
    saveLabels = (_series, changes) => {
      applied.push(changes);
      if (changes.tagsAdded.includes(tooLong)) {
        throw new CommandFailure({
          code: "nameTooLong",
          message: "the tag name is too long",
        });
      }
      return null;
    };
    await page.goto(`/series/${SERIES_ID}`);
    const dialog = await openLabels(page);
    const tag = dialog.getByRole("textbox", { name: "Add a tag" });
    const done = dialog.getByRole("button", { name: "Done" });

    await tag.fill(tooLong);
    await done.click();

    await expectTheFailureSaidIn(page, dialog, SAVE_FAILED);
    await expect(tag).toHaveValue(tooLong);
    await tag.fill(" Aurora ");
    await done.click();

    await expect(dialog).toBeHidden();
    expect(applied.map(({ tagsAdded }) => tagsAdded)).toEqual([
      [tooLong],
      ["Aurora"],
    ]);
  },
);

test(
  "saves a removal with the tag sources from when the Series editor opened",
  { tag: "@native" },
  async ({ page }) => {
    const tagSources = { metadata: "shared at opening", personal: {} };
    loadLabels = () => ({ ...LABELS, tagSources });
    await page.goto(`/series/${SERIES_ID}`);
    const dialog = await openLabels(page);

    await dialog.getByRole("button", { name: `Remove ${FILE_TAG}` }).click();
    await dialog.getByRole("button", { name: "Done" }).press("Enter");

    await expect(dialog).toBeHidden();
    expect(applied).toEqual([
      {
        categoriesAdded: [],
        categoriesRemoved: [],
        categoriesCreated: [],
        tagsAdded: [],
        tagsRemoved: [FILE_TAG],
        tagSources,
      },
    ]);
  },
);

const OPENED_BEFORE_THE_CHANGE: Labels = {
  ...LABELS,
  categories: [
    { category: { id: "reading", name: "Reading" }, holding: 0 },
  ] as Labels["categories"],
  tags: [...LABELS.tags, { tag: GONE_TAG, holding: 1 }],
};
const CHANGED_SINCE_OPENING: Labels = {
  ...OPENED_BEFORE_THE_CHANGE,
  tags: [
    { tag: FILE_TAG, holding: 1 },
    { tag: CHANGED_FILE_TAG, holding: 1 },
    { tag: STAGED_TAG, holding: 1 },
  ],
  tagSources: { metadata: "after the change", personal: {} },
};

function changeTheTagsBeforeTheFirstSave(): { readonly loads: () => number } {
  let loads = 0;
  loadLabels = () => {
    loads += 1;
    return loads === 1 ? OPENED_BEFORE_THE_CHANGE : CHANGED_SINCE_OPENING;
  };
  saveLabels = (_series, changes) => {
    applied.push(changes);
    if (applied.length === 1) {
      throw new CommandFailure({
        code: "tagsChanged",
        message: "the series' tags changed since they were read",
      });
    }
    return null;
  };
  return { loads: () => loads };
}

async function stageThenSave(page: Page): Promise<Locator> {
  await page.goto(`/series/${SERIES_ID}`);
  const dialog = await openLabels(page);
  await dialog.getByRole("checkbox", { name: "Reading" }).check();
  await dialog.getByRole("button", { name: `Remove ${FILE_TAG}` }).click();
  await dialog.getByRole("button", { name: `Remove ${GONE_TAG}` }).click();
  const tag = dialog.getByRole("textbox", { name: "Add a tag" });
  for (const added of [STAGED_TAG, PRIVATE_TAG]) {
    await tag.fill(added);
    await tag.press("Enter");
  }
  await dialog.getByRole("button", { name: "Done" }).press("Enter");
  return dialog;
}

test(
  "keeps the Series editor open with the reloaded tags and what was staged when they changed before a save",
  { tag: "@native" },
  async ({ page }) => {
    const changing = changeTheTagsBeforeTheFirstSave();
    const dialog = await stageThenSave(page);

    await expect(dialog.getByRole("alert")).toHaveText(TAGS_CHANGED);
    await expect(dialog).toBeVisible();
    for (const shown of [CHANGED_FILE_TAG, STAGED_TAG, PRIVATE_TAG]) {
      await expect(
        dialog.getByRole("button", { name: `Remove ${shown}` }),
      ).toBeVisible();
    }
    for (const hidden of [FILE_TAG, GONE_TAG]) {
      await expect(
        dialog.getByRole("button", { name: `Remove ${hidden}` }),
      ).toHaveCount(0);
    }
    await expect(
      dialog.getByRole("checkbox", { name: "Reading" }),
    ).toBeChecked();
    await expect(notices(page).filter({ hasText: SAVE_FAILED })).toHaveCount(0);
    expect(changing.loads()).toBe(2);

    await dialog.getByRole("button", { name: "Done" }).press("Enter");

    await expect(dialog).toBeHidden();
    expect(applied.at(-1)).toEqual({
      categoriesAdded: ["reading"],
      categoriesRemoved: [],
      categoriesCreated: [],
      tagsAdded: [PRIVATE_TAG],
      tagsRemoved: [FILE_TAG],
      tagSources: CHANGED_SINCE_OPENING.tagSources,
    });
  },
);

test(
  "says the tags changed inside the Series editor, where a person sees it, and nowhere else",
  { tag: "@native" },
  async ({ page }) => {
    changeTheTagsBeforeTheFirstSave();
    const dialog = await stageThenSave(page);

    const alert = dialog.getByRole("alert");
    await expect(alert).toHaveText(TAGS_CHANGED);
    await expect(alert).toBeInViewport();
    await framesPassed(page);
    expect(await isUncovered(alert)).toBe(true);
    await expect(notices(page).filter({ hasText: TAGS_CHANGED })).toHaveCount(
      0,
    );
    await expect(page.getByText(TAGS_CHANGED)).toHaveCount(1);
  },
);

test(
  "says a failed save inside the Series editor, where a person sees it, and nowhere else",
  { tag: "@native" },
  async ({ page }) => {
    saveLabels = refused;
    await page.goto(`/series/${SERIES_ID}`);
    const dialog = await openLabels(page);
    await stageTag(dialog);

    await dialog.getByRole("button", { name: "Done" }).press("Enter");

    await expectTheFailureSaidIn(page, dialog, SAVE_FAILED);
    await expect(
      dialog.getByRole("button", { name: `Remove ${PRIVATE_TAG}` }),
    ).toBeVisible();
  },
);

test(
  "clears the failed-save line at the next change in the Series editor",
  { tag: "@native" },
  async ({ page }) => {
    saveLabels = refused;
    await page.goto(`/series/${SERIES_ID}`);
    const dialog = await openLabels(page);
    await stageTag(dialog);
    await dialog.getByRole("button", { name: "Done" }).press("Enter");
    const alert = dialog.getByRole("alert");
    await expect(alert).toHaveText(SAVE_FAILED);

    await dialog.getByRole("button", { name: `Remove ${PRIVATE_TAG}` }).click();

    await expect(alert).toHaveCount(0);
  },
);

test(
  "clears the tags-changed line at the next change in the Series editor",
  { tag: "@native" },
  async ({ page }) => {
    changeTheTagsBeforeTheFirstSave();
    const dialog = await stageThenSave(page);
    const alert = dialog.getByRole("alert");
    await expect(alert).toHaveText(TAGS_CHANGED);

    await dialog.getByRole("button", { name: `Remove ${PRIVATE_TAG}` }).click();

    await expect(alert).toHaveCount(0);
    await expect(page.getByText(TAGS_CHANGED)).toHaveCount(0);
  },
);

test.describe("on a short screen at the largest text", () => {
  test.use({ viewport: { width: 390, height: 560 } });

  test(
    "keeps the tags-changed line and Done in view, the line's words whole",
    { tag: "@native" },
    async ({ page }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      changeTheTagsBeforeTheFirstSave();
      const dialog = await stageThenSave(page);

      const alert = dialog.getByRole("alert");
      await expect(alert).toHaveText(TAGS_CHANGED);
      await expect(alert).toBeInViewport();
      await expect(
        dialog.getByRole("button", { name: "Done" }),
      ).toBeInViewport();
      await framesPassed(page);
      expect(await isUncovered(alert)).toBe(true);
      expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
      expect(await textClippedUnmarked(page)).toEqual([]);
    },
  );
});

test(
  "an asynchronously loaded empty draft leaves the Close button focused",
  { tag: "@native" },
  async ({ page, platform }) => {
    test.skip(platform !== "ios", "the iPhone sheet has a Close button");
    const opened = Promise.withResolvers<Labels>();
    loadLabels = () => opened.promise;
    await page.goto(`/series/${SERIES_ID}`);
    const dialog = await openLabels(page);
    const close = dialog.getByRole("button", { name: "Close" });
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();

    opened.resolve({ ...LABELS, tags: [] });
    await expect(dialog.getByRole("button", { name: "Done" })).toBeEnabled();
    await framesPassed(page);

    await expect(close).toBeFocused();
  },
);

test(
  "a reopened Series tags sheet cannot save a cancelled draft while its labels load",
  { tag: "@native" },
  async ({ page }) => {
    await page.goto(`/series/${SERIES_ID}`);
    const dialog = await openLabels(page);
    await stageTag(dialog);
    const category = dialog.getByRole("textbox", { name: "New category" });
    const tag = dialog.getByRole("textbox", { name: "Add a tag" });
    await category.fill(PRIVATE_CATEGORY);
    await tag.fill(PRIVATE_TEXT);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    const reload = Promise.withResolvers<Labels>();
    loadLabels = () => reload.promise;

    await openLabels(page);
    const done = dialog.getByRole("button", { name: "Done" });

    await expect(done).toBeDisabled();
    await done.press("Enter");
    expect(applied).toEqual([]);
    await expect(
      dialog.getByRole("button", { name: `Remove ${PRIVATE_TAG}` }),
    ).toHaveCount(0);
    reload.resolve(LABELS);
    await expect(done).toBeEnabled();
    await expect(category).toHaveValue("");
    await expect(tag).toHaveValue("");
    await expect(
      dialog.getByRole("button", { name: `Remove ${FILE_TAG}` }),
    ).toBeVisible();
  },
);

test(
  "Screenshot mode masks draft labels and clears unfinished names in a Series tags sheet",
  { tag: "@native" },
  async ({ page, platform }) => {
    const shortcut =
      platform === "ios" ? "Meta+Shift+H" : SCREENSHOT_MODE_SHORTCUT;
    await page.goto(`/series/${SERIES_ID}`);
    const dialog = await openLabels(page);
    const category = dialog.getByRole("textbox", { name: "New category" });
    await category.fill(PRIVATE_CATEGORY);
    await category.press("Enter");
    await stageTag(dialog);
    const tag = dialog.getByRole("textbox", { name: "Add a tag" });
    await tag.fill(PRIVATE_TEXT);

    await page.keyboard.press(shortcut);

    await expect(
      page.getByText("Screenshot mode is on", { exact: true }),
    ).toBeAttached();
    await expect(
      dialog.getByRole("checkbox", { name: "Category", exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: /^Remove Tag \d+$/ }),
    ).toHaveCount(2);
    await expect(tag).toHaveCount(0);
    await expectNothingReal(page, "the open Series tags draft", [
      /Sample Draft Category/,
      /Sample Draft Tag/,
      /Sample Unfinished Tag/,
    ]);
    await page.keyboard.press(shortcut);
    await expect(tag).toHaveValue("");
  },
);

test.describe(
  "when a label save finishes after leaving its series",
  { tag: "@native" },
  () => {
    const shelf = new FakeShelf([{ state: "notStarted" }]).backend();
    const librarySeries = sampleSeries(1);
    const related = {
      id: "0190a3e4-0000-8000-8000-0000000000a1",
      localNumber: 1,
      title: "Sample Series 01",
      cover: null,
      bookCount: 1,
      readCount: 0,
      isAdult: false,
      reason: { kind: "sameWriter" },
    } as const;
    let write: FakeBackend["labelSeries"];
    const saved = new Map<string, string[]>();
    test.beforeEach(() => {
      saved.clear();
    });
    test.use({
      backend: {
        ...shelf,
        librarySeries: () => ({ series: librarySeries, next: null }),
        librarySeriesCount: () => librarySeries.length,
        seriesOverview: async (id) => {
          const overview = await shelf.seriesOverview(SERIES_ID);
          return id === related.id
            ? { ...overview, id, title: related.title }
            : { ...overview, related: [related] };
        },
        seriesBooks: (_id, listing, after) =>
          shelf.seriesBooks(SERIES_ID, listing, after),
        seriesLabels: ([id]) => ({
          ...LABELS,
          tags: [
            ...(id === related.id
              ? [{ tag: "Sample Brook", holding: 1 }]
              : LABELS.tags),
            ...(saved.get(id ?? "") ?? []).map((tag) => ({ tag, holding: 1 })),
          ],
        }),
        labelSeries: (series, change) => write(series, change),
      },
    });

    for (const outcome of ["succeeds", "fails"] as const) {
      test(`keeps the related series draft open when the earlier save ${outcome}`, async ({
        page,
      }) => {
        const firstSave = Promise.withResolvers<null>();
        const writes: { series: string[]; added: string[] }[] = [];
        write = async (series, change) => {
          writes.push({ series, added: change.tagsAdded });
          if (series.includes(SERIES_ID)) {
            await firstSave.promise;
          }
          for (const id of series) {
            saved.set(id, change.tagsAdded);
          }
          return null;
        };
        await page.goto(`/series/${SERIES_ID}`);
        const first = await openLabels(page);
        await stageTag(first);
        await first.getByRole("button", { name: "Done" }).press("Enter");
        await expect
          .poll(() => writes)
          .toEqual([{ series: [SERIES_ID], added: [PRIVATE_TAG] }]);
        await page.keyboard.press("Escape");
        await expect(first).toBeHidden();
        await page
          .getByRole("link", { name: new RegExp(related.title) })
          .click();
        await expect(
          page.getByRole("heading", { name: related.title, level: 1 }),
        ).toBeVisible();
        const second = await openLabels(page);
        const field = second.getByRole("textbox", { name: "Add a tag" });
        await expect(
          second.getByRole("button", { name: "Done" }),
        ).toBeEnabled();
        await expect(
          second.getByRole("button", { name: "Remove Sample Brook" }),
        ).toBeVisible();
        await expect(
          second.getByRole("button", { name: `Remove ${FILE_TAG}` }),
        ).toHaveCount(0);
        await field.fill("Sample Meadow");
        await field.press("Enter");
        const chip = second.getByRole("button", {
          name: "Remove Sample Meadow",
        });
        await expect(chip).toBeVisible();

        if (outcome === "succeeds") {
          firstSave.resolve(null);
        } else {
          firstSave.reject(WRITE_REFUSED);
        }
        await expect
          .poll(async () => (await commandsAsked(page)).unanswered)
          .toBe(0);
        await framesPassed(page);
        await expect(
          notices(page).filter({ hasText: SAVE_FAILED }),
        ).toHaveCount(0);
        await expect(chip).toBeVisible();
        await second.getByRole("button", { name: "Done" }).press("Enter");
        await expect(second).toBeHidden();
        expect(writes).toEqual([
          { series: [SERIES_ID], added: [PRIVATE_TAG] },
          { series: [related.id], added: ["Sample Meadow"] },
        ]);
        if (outcome === "fails") {
          await expect(
            notices(page).filter({ hasText: SAVE_FAILED }),
          ).toHaveCount(1);
        }
        await page.goto(`/series/${SERIES_ID}`);
        await openLabels(page);
        await expect(
          first.getByRole("button", { name: `Remove ${FILE_TAG}` }),
        ).toBeVisible();
        await expect(
          first.getByRole("button", { name: `Remove ${PRIVATE_TAG}` }),
        ).toHaveCount(outcome === "succeeds" ? 1 : 0);
        await expect(
          first.getByRole("button", { name: "Remove Sample Meadow" }),
        ).toHaveCount(0);
      });
    }

    test("keeps the current draft available for retry when its save fails", async ({
      page,
    }) => {
      const pending = Promise.withResolvers<null>();
      let attempts = 0;
      write = () => {
        attempts += 1;
        return attempts === 1 ? pending.promise : null;
      };
      await page.goto(`/series/${SERIES_ID}`);
      const dialog = await openLabels(page);
      await stageTag(dialog);
      const done = dialog.getByRole("button", { name: "Done" });

      await done.press("Enter");
      await expect(done).toBeDisabled();
      await expect(
        dialog.getByRole("textbox", { name: "Add a tag" }),
      ).toBeDisabled();
      await expect(
        dialog.getByRole("textbox", { name: "New category" }),
      ).toBeDisabled();
      await expect(
        dialog.getByRole("button", { name: `Remove ${PRIVATE_TAG}` }),
      ).toBeDisabled();
      pending.reject(WRITE_REFUSED);

      await expectTheFailureSaidIn(page, dialog, SAVE_FAILED);
      await expect(
        dialog.getByRole("button", { name: `Remove ${PRIVATE_TAG}` }),
      ).toBeVisible();
      await expect(done).toBeEnabled();
      await done.press("Enter");
      await expect(dialog).toBeHidden();
      expect(attempts).toBe(2);
    });

    test("reports a dismissed save failure when no later editor is open", async ({
      page,
    }) => {
      const pending = Promise.withResolvers<null>();
      write = () => pending.promise;
      await page.goto(`/series/${SERIES_ID}`);
      const dialog = await openLabels(page);
      await stageTag(dialog);
      const done = dialog.getByRole("button", { name: "Done" });
      await done.press("Enter");
      await expect(done).toBeDisabled();

      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      pending.reject(WRITE_REFUSED);

      await expect(notices(page).filter({ hasText: SAVE_FAILED })).toHaveCount(
        1,
      );
      await expect(dialog).toBeHidden();
    });

    test("waits for the Library editor to close before reporting the dismissed Series save", async ({
      page,
    }) => {
      test.skip(
        test.info().project.use.hasTouch === true,
        "the Library card is picked with a modifier click",
      );
      const pending = Promise.withResolvers<null>();
      write = () => pending.promise;
      await page.goto(`/series/${SERIES_ID}`);
      const dialog = await openLabels(page);
      await stageTag(dialog);
      const done = dialog.getByRole("button", { name: "Done" });
      await done.press("Enter");
      await expect(done).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      await page
        .getByRole("link", { name: "Library", exact: true })
        .first()
        .click();
      await page
        .getByRole("list", { name: "Series" })
        .getByRole("link")
        .first()
        .click({ modifiers: ["ControlOrMeta"] });
      await page
        .getByRole("group", { name: "Selected series" })
        .getByRole("button", { name: "Tags" })
        .click();
      await expect(done).toBeEnabled();
      pending.reject(WRITE_REFUSED);
      await expect
        .poll(async () => (await commandsAsked(page)).unanswered)
        .toBe(0);
      await framesPassed(page);

      await expect(notices(page).filter({ hasText: SAVE_FAILED })).toHaveCount(
        0,
      );
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(notices(page).filter({ hasText: SAVE_FAILED })).toHaveCount(
        1,
      );
    });
  },
);

test(
  "does not let matching input undo a removal on Done",
  { tag: "@native" },
  async ({ page }) => {
    loadLabels = () => ({ ...LABELS, suggestedTags: ["Letters"] });
    await page.goto(`/series/${SERIES_ID}`);
    const dialog = await openLabels(page);
    const category = dialog.getByRole("textbox", { name: "New category" });
    await category.fill("Later");
    await category.press("Enter");
    await category.fill(" later ");
    await dialog.getByRole("checkbox", { name: "Later", exact: true }).click();
    await dialog.getByRole("textbox", { name: "Add a tag" }).fill("letters");
    await dialog
      .getByRole("button", { name: "Add Letters", exact: true })
      .click();
    await dialog
      .getByRole("button", { name: "Remove Letters", exact: true })
      .click();
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(applied).toHaveLength(1);
    expect(applied[0]).toMatchObject({ tagsAdded: [], categoriesCreated: [] });
  },
);
