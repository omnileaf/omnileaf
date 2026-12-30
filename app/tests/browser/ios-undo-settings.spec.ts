import type { Page } from "@playwright/test";

import { brokenWords } from "./broken-words.ts";
import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  onPlatform,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { drawInTheStandIn } from "./stand-in-font.ts";
import { type Finger, fingerOn } from "./touch-finger.ts";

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

async function restFingerOnNotice(
  page: Page,
  browserName: string,
): Promise<Finger> {
  const words = page.getByText("Sea deleted");
  await settle(page.locator("[data-sonner-toast]"));
  const { x, y, height } = await boxOf(words);
  const middle = { x: x + height, y: y + height / 2 };
  return fingerOn(page, browserName, middle, { steps: 1 });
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

    test("keep a notice past its time while a finger rests on it", async ({
      page,
      browserName,
    }) => {
      await deleteATag(page);

      const finger = await restFingerOnNotice(page, browserName);
      await page.clock.runFor(PAST_THE_WINDOW_MS);
      await expect(page.getByText("Sea deleted")).toBeVisible();
      await finger.release();
      await page.clock.runFor(PAST_THE_WINDOW_MS);

      await expect(page.getByText("Sea deleted")).toHaveCount(0);
    });

    test("let a touched notice go in its time once told not to pause", async ({
      page,
      browserName,
    }) => {
      await page.goto("/settings/advanced");
      await page.getByRole("switch", { name: PAUSES }).click();
      await deleteATag(page);

      await restFingerOnNotice(page, browserName);
      await page.clock.runFor(PAST_THE_WINDOW_MS);

      await expect(page.getByText("Sea deleted")).toHaveCount(0);
    });
  });
});
