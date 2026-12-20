import type { Locator, Page } from "@playwright/test";

import { expect, test, tokenColour } from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const BOOK_SIZE = 24;
const SCREENSHOT_MODE_ON = JSON.stringify({ activity: { kind: "on" } });

interface StandInTile {
  readonly well: string;
  readonly book: string;
  readonly size: readonly [number, number];
  readonly offCentre: readonly [number, number];
}

function standInTileOf(tile: Element): StandInTile | undefined {
  const book = tile.querySelector<HTMLElement>("[data-icon=book]");
  let well = book?.parentElement ?? null;
  while (
    well !== null &&
    getComputedStyle(well).backgroundColor === "rgba(0, 0, 0, 0)"
  ) {
    well = well.parentElement;
  }
  if (book === null || well === null) {
    return undefined;
  }
  const drawn = book.getBoundingClientRect();
  const behind = well.getBoundingClientRect();
  return {
    well: getComputedStyle(well).backgroundColor,
    book: getComputedStyle(book).color,
    size: [drawn.width, drawn.height],
    offCentre: [
      Math.round(drawn.x + drawn.width / 2 - (behind.x + behind.width / 2)),
      Math.round(drawn.y + drawn.height / 2 - (behind.y + behind.height / 2)),
    ],
  };
}

function firstTile(page: Page): Locator {
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem")
    .first();
}

async function openLibraryInScreenshotMode(page: Page): Promise<void> {
  await serveSampleArt(page);
  await page.addInitScript((stored) => {
    window.localStorage.setItem("omnileaf.screenshotMode", stored);
  }, SCREENSHOT_MODE_ON);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeVisible();
}

test.describe("Screenshot mode on an Android phone", { tag: "@native" }, () => {
  test.use({ backend: sampleLibraryOn("android") });

  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "the Android phone's look");
  });

  test("sets a library tile's stand-in book in the middle of its cover well, as 3.15 draws", async ({
    page,
  }) => {
    await openLibraryInScreenshotMode(page);
    const chip = await tokenColour(page, "--color-chip");
    const muted = await tokenColour(page, "--color-muted");

    await expect
      .poll(() => firstTile(page).evaluate(standInTileOf))
      .toEqual({
        well: chip,
        book: muted,
        size: [BOOK_SIZE, BOOK_SIZE],
        offCentre: [0, 0],
      });
  });
});
