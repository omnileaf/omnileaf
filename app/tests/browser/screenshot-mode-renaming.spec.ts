import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { ErrorReports, notices, refused } from "./failed-actions.ts";
import { expect, settle, test } from "./fixtures.ts";
import {
  backendOn,
  expectNothingReal,
  REAL_NAMES,
  REAL_TAGS,
  SCREENSHOT_MODE_SHORTCUT,
  turnOnScreenshotMode,
} from "./screenshot-mode-names.ts";
import { serveSampleArt, settleOnceAnswered } from "./screens.ts";

const NOTICE_WINDOW_MS = 5_000;
const RENAME = /^Rename/;
const SAMPLE_TAG = "Letters";
const SAMPLE_CATEGORY = "Sample Category reading";
const NAMES_AND_TAGS = [...REAL_NAMES, ...REAL_TAGS];

async function openTags(page: Page): Promise<void> {
  await page.goto("/settings/library/tags");
  await expect(page.getByText(/^\d+ series$/).first()).toBeVisible();
}

async function openTabs(page: Page): Promise<void> {
  await page.goto("/settings/library/tabs");
  await expect(page.getByText("New chapters").first()).toBeVisible();
}

function categoryMenu(page: Page, name: RegExp | string): Locator {
  return page.getByRole("button", {
    name: typeof name === "string" ? `More for ${name}` : name,
  });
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

    test("the tags in Settings offer no way to rename one", async ({
      page,
    }) => {
      await openTags(page);

      await expect(page.getByRole("button", { name: RENAME })).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^Delete / }),
      ).not.toHaveCount(0);
      await expectNothingReal(page, "the tags", NAMES_AND_TAGS);
    });

    test("a category's menu in Settings offers no way to rename it", async ({
      page,
    }) => {
      await openTabs(page);

      await categoryMenu(page, /^More for Category \d+$/)
        .first()
        .click();

      await expect(page.getByRole("menu")).toBeVisible();
      await expect(page.getByRole("menuitem", { name: RENAME })).toHaveCount(0);
      await expect(
        page.getByRole("menuitem", { name: /^Delete/ }),
      ).toBeVisible();
    });
  });

  test.describe("with a tag deletion still pending", () => {
    const reached = Promise.withResolvers<string>();
    const deleted = Promise.withResolvers<[]>();
    test.use({
      backend: {
        ...backendOn(platform),
        removeLibraryTag: (tag) => {
          reached.resolve(tag);
          return deleted.promise;
        },
      },
    });

    test("offers Undo under a stand-in if the deletion finishes in Screenshot mode", async ({
      page,
    }) => {
      await page.clock.install();
      await openTags(page);
      await page
        .getByRole("button", { name: `Delete ${SAMPLE_TAG}`, exact: true })
        .first()
        .click();
      expect(await reached.promise).toBe(SAMPLE_TAG);

      await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
      await expect(
        page.getByText("Screenshot mode is on", { exact: true }),
      ).toBeAttached();
      deleted.resolve([]);
      await settleOnceAnswered(page);
      await page.clock.fastForward(NOTICE_WINDOW_MS);

      await expect(page.getByText(/^Tag \d+ deleted$/)).toBeVisible();
      await expect(
        page.getByText(`${SAMPLE_TAG} deleted`, { exact: true }),
      ).toHaveCount(0);
    });
  });

  test.describe("with a rename still pending", () => {
    let started: PromiseWithResolvers<undefined>;
    let delivered: PromiseWithResolvers<undefined>;
    const chosenName = "Sample Private Name";

    test.beforeEach(() => {
      started = Promise.withResolvers();
      delivered = Promise.withResolvers();
    });

    test.use({
      backend: {
        ...backendOn(platform),
        renameLibraryTagUndoable: async () => {
          started.resolve(undefined);
          await delivered.promise;
          return 1;
        },
        renameLibraryCategoryUndoable: async () => {
          started.resolve(undefined);
          await delivered.promise;
          return { kind: "renamed", undo: 1 };
        },
      },
    });

    for (const kind of ["category", "tag"] as const) {
      test(`offers Undo with stand-ins when a ${kind} rename finishes in Screenshot mode`, async ({
        page,
      }) => {
        await page.clock.install();
        if (kind === "category") {
          await openTabs(page);
          await categoryMenu(page, SAMPLE_CATEGORY).click();
          await page.getByRole("menuitem", { name: RENAME }).click();
        } else {
          await openTags(page);
          await page
            .getByRole("button", { name: `Rename ${SAMPLE_TAG}`, exact: true })
            .first()
            .click();
        }
        const dialog = page.getByRole("dialog");
        await settle(dialog);
        await dialog
          .getByRole("textbox", { name: kind === "tag" ? "Tag" : "Name" })
          .fill(chosenName);
        await dialog
          .getByRole("button", { name: "Rename", exact: true })
          .click();
        await started.promise;

        await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
        await expect(
          page.getByText("Screenshot mode is on", { exact: true }),
        ).toBeAttached();
        delivered.resolve(undefined);
        await page.clock.fastForward(NOTICE_WINDOW_MS);

        const offer = notices(page).filter({
          has: page.getByRole("button", { name: "Undo" }),
        });
        await expect(offer).toContainText(
          kind === "tag" ? /Tag \d+/u : /Category \d+/u,
        );
        await expect(offer).not.toContainText(chosenName);
        await expect(offer).not.toContainText(
          kind === "tag" ? SAMPLE_TAG : SAMPLE_CATEGORY,
        );
      });
    }
  });

  test.describe("when a name change fails after Screenshot mode turns on", () => {
    const reports = new ErrorReports();
    const chosenName = "Sample Chosen Name";
    let operation: string[];
    let finish: PromiseWithResolvers<void>;

    async function failWhenReleased(...args: string[]): Promise<never> {
      operation = args;
      await finish.promise;
      return refused();
    }

    test.use({
      backend: {
        ...backendOn(platform),
        renameLibraryCategoryUndoable: failWhenReleased,
        removeLibraryCategory: failWhenReleased,
        renameLibraryTagUndoable: failWhenReleased,
        removeLibraryTag: failWhenReleased,
        offerInterfaceErrorReport: reports.offer,
      },
    });

    test.beforeEach(() => {
      reports.clear();
      operation = [];
      finish = Promise.withResolvers();
    });

    async function finishInScreenshotMode(page: Page): Promise<void> {
      await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
      const on = page.getByText("Screenshot mode is on", { exact: true });
      await expect(on).toBeAttached();
      finish.resolve();
      await expect(
        page.getByRole("alertdialog").or(page.getByRole("dialog")),
      ).toHaveCount(0);
      if (platform === "android") {
        await notices(page)
          .filter({ has: on })
          .getByRole("button", { name: "Dismiss" })
          .click();
      }
    }

    for (const action of ["rename", "delete"] as const) {
      test(`a category that cannot be ${action}d shows one failure notice with its stand-in`, async ({
        page,
      }) => {
        await openTabs(page);
        await categoryMenu(page, SAMPLE_CATEGORY).click();
        if (action === "rename") {
          await page.getByRole("menuitem", { name: RENAME }).click();
          const dialog = page.getByRole("dialog", { name: "Rename category" });
          await settle(dialog);
          await dialog.getByRole("textbox", { name: "Name" }).fill(chosenName);
          await dialog
            .getByRole("button", { name: "Rename", exact: true })
            .click();
        } else {
          await page.getByRole("menuitem", { name: /^Delete/ }).click();
          await page
            .getByRole("alertdialog")
            .getByRole("button", { name: "Delete", exact: true })
            .click();
        }
        await expect
          .poll(() => operation)
          .toEqual(action === "rename" ? ["reading", chosenName] : ["reading"]);

        await finishInScreenshotMode(page);

        await expect(
          notices(page).getByText(
            new RegExp(
              String.raw`^Couldn’t ${action} Category \d+\. Try again\.$`,
              "u",
            ),
          ),
        ).toHaveCount(1);
        await expect(
          notices(page).getByText(/^Couldn’t (rename|delete)/u),
        ).toHaveCount(1);
        await expectNothingReal(page, "the category failure", [
          ...REAL_NAMES,
          /Sample Chosen Name/u,
        ]);
        expect(reports.offered).toEqual([]);
      });

      test(`a tag that cannot be ${action}d shows one failure notice with its stand-in`, async ({
        page,
      }) => {
        await openTags(page);
        const button = action === "rename" ? "Rename" : "Delete";
        await page
          .getByRole("button", { name: `${button} ${SAMPLE_TAG}`, exact: true })
          .first()
          .click();
        if (action === "rename") {
          const dialog = page.getByRole("dialog", {
            name: `Rename ${SAMPLE_TAG}`,
          });
          await settle(dialog);
          await dialog.getByRole("textbox", { name: "Tag" }).fill(chosenName);
          await dialog
            .getByRole("button", { name: "Rename", exact: true })
            .click();
        }
        await expect
          .poll(() => operation)
          .toEqual(
            action === "rename" ? [SAMPLE_TAG, chosenName] : [SAMPLE_TAG],
          );

        await finishInScreenshotMode(page);

        await expect(
          notices(page).getByText(
            new RegExp(
              String.raw`^Couldn’t ${action} Tag \d+\. Try again\.$`,
              "u",
            ),
          ),
        ).toHaveCount(1);
        await expect(
          notices(page).getByText(/^Couldn’t (rename|delete)/u),
        ).toHaveCount(1);
        await expectNothingReal(page, "the tag failure", [
          ...NAMES_AND_TAGS,
          /Sample Chosen Name/u,
        ]);
        expect(reports.offered).toEqual([]);
      });
    }
  });

  test("renaming a tag closes as it's turned on", async ({ page }) => {
    await openTags(page);
    await page
      .getByRole("button", { name: `Rename ${SAMPLE_TAG}` })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectNothingReal(page, "the tags once turned on", NAMES_AND_TAGS);
  });

  test("a retained reorder announcement switches to a stand-in", async ({
    page,
  }) => {
    await openTabs(page);
    await categoryMenu(page, SAMPLE_CATEGORY).click();
    await page.getByRole("menuitem", { name: "Move up", exact: true }).click();
    const announcement = page
      .getByRole("status")
      .filter({ hasText: /moved up/ });
    await expect(announcement).toContainText(SAMPLE_CATEGORY);

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(announcement).toContainText(/Category \d+ moved up/);
  });

  test("an open delete dialog switches its category to a stand-in", async ({
    page,
  }) => {
    await openTabs(page);
    await categoryMenu(page, SAMPLE_CATEGORY).click();
    await page.getByRole("menuitem", { name: /^Delete/ }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(SAMPLE_CATEGORY);

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(dialog).toContainText(/Category \d+/);
    await expectNothingReal(page, "the delete dialog", REAL_NAMES);
  });

  test("renaming a category closes as it's turned on", async ({ page }) => {
    await openTabs(page);
    await categoryMenu(page, SAMPLE_CATEGORY).click();
    await page.getByRole("menuitem", { name: RENAME }).click();
    await expect(page.getByRole("dialog")).toBeVisible();

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectNothingReal(page, "the tabs once turned on", REAL_NAMES);
  });
}

test.describe(
  "Renaming in Screenshot mode on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android phone's look");
    });

    walkOn("android");
  },
);

test.describe("Renaming in Screenshot mode", () => {
  walkOn("linux");
});
