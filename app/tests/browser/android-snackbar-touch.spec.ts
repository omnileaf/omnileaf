import type { Locator, Page } from "@playwright/test";

import { boxOf, DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import { devToolsFinger, type Finger } from "./touch-finger.ts";

const UNDO_WINDOW_MS = 10_000;
const HELD_LONG_MS = 30_000;
const TOUCHED_AFTER_MS = 6_000;
const LIFT_MARGIN_MS = 1_000;
const SWIPE_PX = 200;
const SWIPE_STEPS = 10;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    libraryTags: () => [{ name: "Letters", seriesCount: 1 }],
  },
});

function snackbar(page: Page): Locator {
  return page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Letters deleted" });
}

function showing(page: Page): Locator {
  return page
    .locator("[data-sonner-toast][data-removed='false']")
    .filter({ hasText: "Letters deleted" });
}

async function showSnackbar(page: Page): Promise<Locator> {
  await page.goto("/settings/library/tags");
  await page.getByRole("button", { name: "Delete Letters" }).click();
  const shown = snackbar(page);
  await expect(shown).toBeVisible();
  await settle(shown);
  return shown;
}

async function fingerOnWords(page: Page, shown: Locator): Promise<Finger> {
  const { x, y, height } = await boxOf(shown.getByText("Letters deleted"));
  return devToolsFinger(
    page,
    { x: x + height, y: y + height / 2 },
    { steps: SWIPE_STEPS },
  );
}

function sidewaysOf(shown: Locator): Promise<number> {
  return shown.evaluate(
    (element) => new DOMMatrix(getComputedStyle(element).transform).m41,
  );
}

test.describe(
  "touching an Android phone's snackbar",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's snackbar");
    });

    for (const [side, by] of [
      ["right", SWIPE_PX],
      ["left", -SWIPE_PX],
    ] as const) {
      test(`follows a finger swiping it to the ${side} and goes`, async ({
        page,
      }) => {
        const shown = await showSnackbar(page);
        const finger = await fingerOnWords(page, shown);

        await finger.to(by / 2);
        const followed = await sidewaysOf(shown);
        await finger.to(by);
        await finger.release();

        expect(followed).toBe(by / 2);
        await expect(shown).toHaveCount(0);
      });
    }

    test("keeps a snackbar while a finger rests on it, then gives it a whole window again once the finger lifts", async ({
      page,
    }) => {
      await page.clock.install();
      const shown = await showSnackbar(page);
      await page.clock.runFor(TOUCHED_AFTER_MS);
      const finger = await fingerOnWords(page, shown);

      await page.clock.runFor(HELD_LONG_MS);
      await expect(showing(page)).toHaveCount(1);
      await finger.release();
      await page.clock.runFor(UNDO_WINDOW_MS - LIFT_MARGIN_MS);
      await expect(showing(page)).toHaveCount(1);
      await page.clock.runFor(2 * LIFT_MARGIN_MS);

      await expect(showing(page)).toHaveCount(0);
    });

    test("lets a snackbar a finger has tapped go on its own", async ({
      page,
    }) => {
      await page.clock.install();
      const shown = await showSnackbar(page);
      const finger = await fingerOnWords(page, shown);
      await finger.release();

      await page.clock.runFor(UNDO_WINDOW_MS);

      await expect(showing(page)).toHaveCount(0);
    });
  },
);
