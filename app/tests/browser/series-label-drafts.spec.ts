import type { Locator, Page } from "@playwright/test";

import { commandsAsked, type FakeBackend } from "./fake-backend.ts";
import { expect, test } from "./fixtures.ts";
import {
  expectNothingReal,
  SCREENSHOT_MODE_SHORTCUT,
} from "./screenshot-mode-names.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const PRIVATE_CATEGORY = "Sample Draft Category";
const PRIVATE_TAG = "Sample Draft Tag";
const PRIVATE_TEXT = "Sample Unfinished Tag";
const FILE_TAG = "Sample Shore";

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
    test.use({
      backend: {
        ...shelf,
        seriesOverview: async (id) => {
          const overview = await shelf.seriesOverview(SERIES_ID);
          return id === related.id
            ? { ...overview, id, title: related.title }
            : { ...overview, related: [related] };
        },
        seriesBooks: (_id, listing, after) =>
          shelf.seriesBooks(SERIES_ID, listing, after),
        seriesLabels: () => LABELS,
        labelSeries: (series, change) => write(series, change),
      },
    });

    test("keeps the related series draft open and saves each tag to its own series", async ({
      page,
    }) => {
      const firstSave = Promise.withResolvers<null>();
      const writes: { series: string[]; added: string[] }[] = [];
      write = (series, change) => {
        writes.push({ series, added: change.tagsAdded });
        return series.includes(SERIES_ID) ? firstSave.promise : null;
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
      await page.getByRole("link", { name: new RegExp(related.title) }).click();
      await expect(
        page.getByRole("heading", { name: related.title, level: 1 }),
      ).toBeVisible();
      const second = await openLabels(page);
      const field = second.getByRole("textbox", { name: "Add a tag" });
      await expect(second.getByRole("button", { name: "Done" })).toBeEnabled();
      await field.fill("Sample Meadow");
      await field.press("Enter");
      const chip = second.getByRole("button", { name: "Remove Sample Meadow" });
      await expect(chip).toBeVisible();

      firstSave.resolve(null);
      await expect
        .poll(async () => (await commandsAsked(page)).unanswered)
        .toBe(0);
      await expect(chip).toBeVisible();
      await second.getByRole("button", { name: "Done" }).press("Enter");
      await expect(second).toBeHidden();
      expect(writes).toEqual([
        { series: [SERIES_ID], added: [PRIVATE_TAG] },
        { series: [related.id], added: ["Sample Meadow"] },
      ]);
    });
  },
);
