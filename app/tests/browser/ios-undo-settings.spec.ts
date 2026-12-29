import type { Page } from "@playwright/test";

import { brokenWords } from "./broken-words.ts";
import {
  expect,
  LARGEST_TEXT_SCALE,
  onPlatform,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { drawInTheStandIn } from "./stand-in-font.ts";

const NARROW_PHONE = { width: 320, height: 640 };
const PAST_THE_WINDOW_MS = 60_000;
const PAUSES = "Pause while you touch it";
const WAITS = "Wait for VoiceOver";

async function deleteATag(page: Page): Promise<void> {
  await page.clock.install();
  await page.goto("/settings/library/tags");
  await page.getByRole("button", { name: "Delete Sea" }).dispatchEvent("click");
  await expect(page.getByText("Sea deleted")).toBeVisible();
}

test.describe("Undo's settings on an iPhone", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...onPlatform("ios").backend,
      libraryTags: () => [{ name: "Sea", seriesCount: 1 }],
      removeLibraryTag: () => [],
    },
  });
  testOnlyInItsWebview("ios");

  test("speak of touch and VoiceOver, and remember what is turned off", async ({
    page,
  }) => {
    await page.goto("/settings/advanced");
    const pauses = page.getByRole("switch", { name: PAUSES, exact: true });
    const waits = page.getByRole("switch", { name: WAITS, exact: true });
    await expect(pauses).toBeChecked();
    await expect(waits).toBeChecked();
    await expect(waits).toHaveAccessibleDescription(
      "Stays until it has been read aloud.",
    );
    await expect(page.getByText(/hovered|screen reader/)).toHaveCount(0);

    await pauses.click();
    await waits.click();
    await page.reload();

    await expect(pauses).not.toBeChecked();
    await expect(waits).not.toBeChecked();
  });

  test("cut no word at the largest text on a narrow phone", async ({
    page,
  }) => {
    await page.setViewportSize(NARROW_PHONE);
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.goto("/settings/advanced");
    await drawInTheStandIn(page);
    await expect(page.getByText(WAITS)).toBeVisible();

    expect(await sidewaysOverflow(page)).toEqual([]);
    expect(await brokenWords(page.getByRole("main"))).toEqual([]);
  });

  test.describe("under a finger", () => {
    test.skip(({ hasTouch }) => !hasTouch, "an iPhone has a touch screen");

    test("keep a touched notice past its time", async ({ page }) => {
      await deleteATag(page);

      await page.getByText("Sea deleted").tap();
      await page.clock.runFor(PAST_THE_WINDOW_MS);

      await expect(page.getByText("Sea deleted")).toBeVisible();
    });

    test("let a touched notice go in its time once told not to pause", async ({
      page,
    }) => {
      await page.goto("/settings/advanced");
      await page.getByRole("switch", { name: PAUSES }).click();
      await deleteATag(page);

      await page.getByText("Sea deleted").tap();
      await page.clock.runFor(PAST_THE_WINDOW_MS);

      await expect(page.getByText("Sea deleted")).toHaveCount(0);
    });
  });
});
