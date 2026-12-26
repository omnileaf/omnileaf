import type { Locator, Page } from "@playwright/test";

import type { LibraryTag, StorageUse } from "../../src/lib/ipc/bindings.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import { stopTheClock } from "./stopped-clock.ts";

const UNDO_WINDOW_MS = 10_000;
const PAUSED_AHEAD_MS = 1_000;
const TAGS: readonly LibraryTag[] = [
  { name: "Letters", seriesCount: 1 },
  { name: "Harbour", seriesCount: 2 },
  { name: "Lighthouse", seriesCount: 3 },
];

const LOW: StorageUse = {
  omnileafBytes: 1_440_000_000,
  cachedPagesBytes: 1_200_000_000,
  coversBytes: 210_000_000,
  freeBytes: 1_100_000_000,
  totalBytes: 128_000_000_000,
  isLow: true,
};
const LOW_SPACE = "Almost out of space";
const UNDO_FAILED = "Couldn’t undo. Try again.";

let putBack: string[] = [];

test.beforeEach(() => {
  putBack = [];
});

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  libraryTags: () => [...TAGS],
  labelSeries: (_series, changes) => {
    putBack = [...putBack, ...changes.tagsAdded];
    return null;
  },
};

test.use({ backend: BACKEND });

function snackbars(page: Page): Locator {
  return page.locator("[data-sonner-toast][data-removed='false']");
}

function showing(page: Page, tag: string): Locator {
  return snackbars(page).filter({ hasText: `${tag} deleted` });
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

test.describe(
  "an Undo offer made while an Android phone shows a warning",
  { tag: "@native" },
  () => {
    test.use({ backend: { ...BACKEND, checkStorage: () => LOW } });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's snackbar");
      await page.clock.install();
      await page.goto("/settings/library/tags");
      const warning = snackbars(page).filter({ hasText: LOW_SPACE });
      await expect(warning).toBeVisible();
      await settle(warning);
      await stopTheClock(page, PAUSED_AHEAD_MS);
      await page.getByRole("button", { name: "Delete Harbour" }).click();
      await expect(
        page.getByRole("button", { name: "Delete Harbour" }),
      ).toHaveCount(0);
    });

    test("waits until the warning could be read, then takes its place", async ({
      page,
    }) => {
      await expect(snackbars(page)).toHaveCount(1);
      await expect(snackbars(page)).toContainText(LOW_SPACE);

      await page.clock.runFor(UNDO_WINDOW_MS);

      await expect(snackbars(page)).toHaveCount(1);
      await showing(page, "Harbour")
        .getByRole("button", { name: "Undo" })
        .click();
      await expect.poll(() => putBack).toEqual(["Harbour"]);
    });

    test("comes in as soon as the warning is closed, which Needs attention still lists", async ({
      page,
    }) => {
      await snackbars(page).getByRole("button", { name: "Dismiss" }).click();

      await expect(showing(page, "Harbour")).toBeVisible();
      await expect(snackbars(page)).toHaveCount(1);
      await page.clock.resume();
      await page.goto("/");
      await page.getByRole("button", { name: /^Needs attention/u }).click();
      await expect(
        page.getByRole("dialog", { name: "Needs attention" }),
      ).toContainText(LOW_SPACE);
    });
  },
);

test.describe(
  "an Undo offer made while an Android phone shows a warning said nowhere else",
  { tag: "@native" },
  () => {
    let failsToPutBack = true;

    test.use({
      backend: {
        ...BACKEND,
        labelSeries: (_series, changes) => {
          if (failsToPutBack) {
            failsToPutBack = false;
            throw new CommandFailure({
              code: "internal",
              message: "the tags are locked",
            });
          }
          putBack = [...putBack, ...changes.tagsAdded];
          return null;
        },
      },
    });

    test("takes the warning's place, which then comes back unspoken with its button still working", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's snackbar");
      failsToPutBack = true;
      const warning = snackbars(page).filter({ hasText: UNDO_FAILED });
      const undo = page.getByRole("button", { name: "Undo" });
      await page.clock.install();
      await page.goto("/settings/library/tags");
      await page.getByRole("button", { name: "Delete Letters" }).click();
      await showing(page, "Letters").locator(undo).click();
      await expect(warning).toHaveAttribute("aria-live", "assertive");
      await settle(warning);
      await stopTheClock(page, PAUSED_AHEAD_MS);
      await page.getByRole("button", { name: "Delete Harbour" }).click();
      await expect(
        page.getByRole("button", { name: "Delete Harbour" }),
      ).toHaveCount(0);

      await page.clock.runFor(UNDO_WINDOW_MS);
      await expect(showing(page, "Harbour")).toBeVisible();
      await expect(snackbars(page)).toHaveCount(1);
      await page.clock.runFor(UNDO_WINDOW_MS);

      await expect(warning).toHaveAttribute("aria-live", "off");
      await expect(snackbars(page)).toHaveCount(1);
      await warning.locator(undo).click();
      await expect.poll(() => putBack).toEqual(["Letters"]);
    });
  },
);
