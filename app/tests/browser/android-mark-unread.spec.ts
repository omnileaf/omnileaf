import type { Locator, Page } from "@playwright/test";

import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import {
  expect,
  MEDIUM_MIN_WIDTH,
  selectByLongPress,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const VOLUMES = 8;
const LEFT_AS_THEY_WERE = [
  /Read/,
  /Read/,
  /Page 14 of/,
  /Unread/,
  /Page 31 of/,
  /Unread/,
  /Unread/,
  /Unread/,
];

testOnlyInItsWebview("android");

test.use({ backend: sampleLibraryOn("android") });

function covers(page: Page): Locator {
  return page
    .getByRole("list", { name: "Volumes", exact: true })
    .getByRole("listitem");
}

async function pickEveryVolume(page: Page): Promise<void> {
  await selectByLongPress(page, covers(page).first());
  if (viewportOf(page).width < MEDIUM_MIN_WIDTH) {
    await page.getByRole("button", { name: "Select all" }).click();
  } else {
    for (let volume = 1; volume < VOLUMES; volume += 1) {
      await covers(page).nth(volume).getByRole("checkbox").check();
    }
  }
  await expect(
    covers(page).getByRole("checkbox", { checked: true }),
  ).toHaveCount(VOLUMES);
}

test.beforeEach(async ({ page }) => {
  await serveSampleArt(page);
});

test(
  "turns every volume picked unread, those in progress too, and Undo puts their pages back",
  { tag: "@native" },
  async ({ page }) => {
    await page.goto(`/series/${sampleSeriesId(4)}`);
    await expect(covers(page)).toHaveText(LEFT_AS_THEY_WERE);
    await pickEveryVolume(page);
    await page
      .getByRole("group", { name: "Selected books" })
      .getByRole("button", { name: "Mark unread" })
      .click();

    const marked = page
      .getByRole("region", { name: /^Notifications/u })
      .getByRole("listitem")
      .filter({ hasText: "Marked 8 books unread" });
    await expect(marked).toBeVisible();
    await expect(covers(page)).toHaveText(
      Array.from({ length: VOLUMES }, () => /Unread/),
    );
    await expect(covers(page).getByRole("checkbox")).toHaveCount(0);
    await marked.getByRole("button", { name: "Undo" }).click();
    await expect(covers(page)).toHaveText(LEFT_AS_THEY_WERE);
  },
);
