import type { Locator, Page } from "@playwright/test";

import { WRITE_REFUSED, notices } from "./failed-actions.ts";
import { commandsAsked, type FakeBackend } from "./fake-backend.ts";
import { expect, framesPassed, test } from "./fixtures.ts";
import {
  expectNothingReal,
  SCREENSHOT_MODE_SHORTCUT,
} from "./screenshot-mode-names.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const PRIVATE_CATEGORY = "Sample Draft Category";
const PRIVATE_TAG = "Sample Draft Tag";
const PRIVATE_TEXT = "Sample Unfinished Tag";
const FILE_TAG = "Sample Shore";
const SAVE_FAILED = "Couldn’t change the categories and tags. Try again.";

type Labels = Awaited<ReturnType<FakeBackend["seriesLabels"]>>;
const LABELS: Labels = {
  keepsLabels: true,
  categories: [],
  tags: [{ tag: FILE_TAG, holding: 1 }],
  suggestedTags: [],
};

let loadLabels: FakeBackend["seriesLabels"];
let applied: Parameters<FakeBackend["labelSeries"]>[1][];

test.use({
  backend: {
    ...new FakeShelf([{ state: "notStarted" }]).backend(),
    seriesLabels: (series) => (series.length > 0 ? loadLabels(series) : LABELS),
    labelSeries: (_series, changes) => {
      applied.push(changes);
      return null;
    },
  },
});

test.beforeEach(() => {
  loadLabels = () => LABELS;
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
      dialog.getByRole("checkbox", { name: /^Category \d+$/ }),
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

      await expect(notices(page).filter({ hasText: SAVE_FAILED })).toHaveCount(
        1,
      );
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
