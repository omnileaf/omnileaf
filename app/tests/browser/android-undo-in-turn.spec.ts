import type { Locator, Page } from "@playwright/test";

import type { LibraryTag } from "../../src/lib/ipc/bindings.ts";
import { DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import { stopTheClock } from "./stopped-clock.ts";

const UNDO_WINDOW_MS = 10_000;
const PAUSED_AHEAD_MS = 1_000;
const TAGS: readonly LibraryTag[] = [
  { name: "Letters", seriesCount: 1 },
  { name: "Harbour", seriesCount: 2 },
  { name: "Lighthouse", seriesCount: 3 },
];

let putBack: string[] = [];

test.beforeEach(() => {
  putBack = [];
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    libraryTags: () => [...TAGS],
    labelSeries: (_series, changes) => {
      putBack = [...putBack, ...changes.tagsAdded];
      return null;
    },
  },
});

function showing(page: Page, tag: string): Locator {
  return page
    .locator("[data-sonner-toast][data-removed='false']")
    .filter({ hasText: `${tag} deleted` });
}

/** Presses both buttons in one go, as two fingers do, so both changes land while the snackbar on screen is still on its way out. */
async function deleteTogether(page: Page, tags: readonly string[]) {
  await page.evaluate(
    (labels) => {
      for (const label of labels) {
        document
          .querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
          ?.click();
      }
    },
    tags.map((tag) => `Delete ${tag}`),
  );
}

test.describe(
  "Undo offers that arrive together on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's snackbar");
      await page.clock.install();
      await page.goto("/settings/library/tags");
      await page.getByRole("button", { name: "Delete Letters" }).click();
      await expect(showing(page, "Letters")).toBeVisible();
      await settle(showing(page, "Letters"));
      await stopTheClock(page, PAUSED_AHEAD_MS);
      await deleteTogether(page, ["Harbour", "Lighthouse"]);
    });

    test("shows each in turn, the second once the first has had its time", async ({
      page,
    }) => {
      await expect(showing(page, "Harbour")).toBeVisible();
      await expect(showing(page, "Lighthouse")).toHaveCount(0);

      await page.clock.runFor(UNDO_WINDOW_MS);

      await expect(showing(page, "Lighthouse")).toBeVisible();
      await showing(page, "Lighthouse")
        .getByRole("button", { name: "Undo" })
        .click();
      await expect.poll(() => putBack).toEqual(["Lighthouse"]);
    });

    test("puts back the tag each one names", async ({ page }) => {
      await showing(page, "Harbour")
        .getByRole("button", { name: "Undo" })
        .click();
      await expect.poll(() => putBack).toEqual(["Harbour"]);

      await showing(page, "Lighthouse")
        .getByRole("button", { name: "Undo" })
        .click();

      await expect.poll(() => putBack).toEqual(["Harbour", "Lighthouse"]);
    });
  },
);
