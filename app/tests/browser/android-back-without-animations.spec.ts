import type { Page } from "@playwright/test";

import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { BackSwipes, moved, started } from "./back-swipe.ts";
import type { FakeChannel } from "./fake-backend.ts";
import {
  EXPANDED_MIN_WIDTH,
  expect,
  framesOrAMomentPassed,
  test,
  viewportOf,
} from "./fixtures.ts";
import { followInApp } from "./follow-in-app.ts";
import { sampleLibraryOn } from "./screens.ts";

const SERIES = `/series/${sampleSeriesId(21)}`;
const SETTINGS = "/settings";
const PRIVACY = "/settings/privacy";
const ANIMATIONS = "/settings/advanced/animations";
const LEAVING = "[data-leaving-screen]";

const SWIPED_PAGES = [
  { name: "a series", from: "/", path: SERIES },
  { name: "a volume", from: SERIES, path: `${SERIES}/volume/2` },
  { name: "Edit details", from: SERIES, path: `${SERIES}/edit` },
  { name: "Search", from: "/", path: "/search?q=Sample" },
  { name: "History", from: "/", path: "/history" },
  { name: "a section of Settings", from: SETTINGS, path: PRIVACY },
  { name: "Permissions", from: PRIVACY, path: `${PRIVACY}/permissions` },
] as const;

const backSwipes = new BackSwipes();
let systemReducedMotions: FakeChannel<boolean> | undefined;

test.use({
  platform: "android",
  backend: {
    ...sampleLibraryOn("android"),
    watchBackSwipes: backSwipes.watch,
    watchSystemReducedMotion: (channel) => {
      systemReducedMotions = channel;
      return null;
    },
  },
});

test.beforeEach(({ page }) => {
  backSwipes.forget();
  systemReducedMotions = undefined;
  test.skip(
    viewportOf(page).width >= EXPANDED_MIN_WIDTH,
    "Settings and Edit details open beside or over the page on a wide screen",
  );
});

async function removeAnimations(page: Page): Promise<void> {
  await expect.poll(() => systemReducedMotions).toBeDefined();
  await systemReducedMotions?.send(true);
  await expect(page.locator("html")).toHaveAttribute(
    "data-system-motion",
    "removed",
  );
}

/** Notes how each page that leaves is drawn, as one may be gone again before a test looks. */
async function noteLeavingPages(page: Page): Promise<void> {
  await page.evaluate((leaving) => {
    document.documentElement.dataset.leavingFades = "";
    new MutationObserver(() => {
      const shown = document.querySelector(`${leaving} > div:last-child`);
      if (shown !== null) {
        document.documentElement.dataset.leavingFades =
          getComputedStyle(shown).transition;
      }
    }).observe(document.body, { childList: true, subtree: true });
  }, LEAVING);
}

async function swipeBack(page: Page, to: string): Promise<void> {
  await noteLeavingPages(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(1));
  await expect(page.locator("[data-previous-screen]")).toBeAttached();
  await page.goBack();
  await expect(page).toHaveURL(to);
  await expect(page.getByRole("main")).toBeVisible();
  await framesOrAMomentPassed(page);
}

for (const { name, from, path } of SWIPED_PAGES) {
  test(`takes ${name} away at once after a back swipe when the phone removes animations`, async ({
    page,
  }) => {
    await page.goto(from);
    await expect(page.getByRole("main")).toBeVisible();
    await followInApp(page, path);
    await removeAnimations(page);

    await swipeBack(page, from);

    await expect(page.locator("html")).toHaveAttribute(
      "data-leaving-fades",
      "",
    );
    await expect(page.locator(LEAVING)).toHaveCount(0);
    await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
  });
}

test("takes the page away at once with Navigation turned off in the app", async ({
  page,
}) => {
  await page.goto(SETTINGS);
  await expect(page.getByRole("main")).toBeVisible();
  await followInApp(page, ANIMATIONS);
  const navigation = page.getByRole("switch", { name: "Navigation" });
  await navigation.click();
  await expect(navigation).not.toBeChecked();

  await swipeBack(page, SETTINGS);

  await expect(page.locator("html")).toHaveAttribute("data-leaving-fades", "");
  await expect(page.locator(LEAVING)).toHaveCount(0);
});

test("still fades the page out over 90 ms with reduced motion alone", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(SETTINGS);
  await expect(page.getByRole("main")).toBeVisible();
  await followInApp(page, PRIVACY);

  await swipeBack(page, SETTINGS);

  await expect(page.locator("html")).toHaveAttribute(
    "data-leaving-fades",
    /opacity 0\.09s linear/,
  );
  await expect(page.locator(LEAVING)).toHaveCount(0);
});
