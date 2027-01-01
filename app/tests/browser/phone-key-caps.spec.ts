import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import { pickIpadRow } from "./ipad-series-rows.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID } from "./series-shelf.ts";

const shelf = new SectionShelf([...volumes(1, 2), ...chapters(99)]);

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
  },
});

const IOS_HAS_NO_CAPS = "iOS's picking bars for books have no key caps";

function selectionBar(page: Page): Locator {
  return page.getByRole("group", { name: "Selected books" });
}

function escapeKeyCap(page: Page): Locator {
  return selectionBar(page).locator("kbd:visible");
}

function isIphone(page: Page, isMobile: boolean): boolean {
  return isMobile && viewportOf(page).width < MEDIUM_MIN_WIDTH;
}

function isIpad(page: Page, isMobile: boolean): boolean {
  return isMobile && !isIphone(page, isMobile);
}

async function startPicking(page: Page, isMobile: boolean): Promise<void> {
  if (isIpad(page, isMobile)) {
    await pickIpadRow(page, "Volume 1");
    return;
  }
  const first = page
    .getByRole("list", { name: "Volumes" })
    .getByRole("listitem")
    .first()
    .getByRole("link")
    .first();
  await first.focus();
  await page.keyboard.press("Space");
}

async function pickFirstVolume(page: Page, isMobile: boolean): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await startPicking(page, isMobile);
  await expect(selectionBar(page)).toBeVisible();
}

test.describe("the Escape key cap in a series' selection bar", () => {
  test.use({
    platform: async ({ isMobile }, use) => {
      await use(isMobile ? "ios" : "linux");
    },
  });

  test.describe("with only touch", () => {
    test.use({ hasTouch: true });

    test("shows no key cap", async ({ page, isMobile }) => {
      await pickFirstVolume(page, isMobile);

      await expect(escapeKeyCap(page)).toHaveCount(0);
      await expect(
        isIphone(page, isMobile)
          ? page.getByRole("button", { name: "Done", exact: true })
          : page.getByRole("button", {
              name: "Clear the selection",
              exact: true,
            }),
      ).toBeVisible();
    });
  });

  test.describe("with a mouse or trackpad", () => {
    test.use({ hasTouch: false });

    test("shows the Esc key cap", async ({ page, isMobile }) => {
      test.skip(isMobile, IOS_HAS_NO_CAPS);
      await pickFirstVolume(page, isMobile);

      await expect(escapeKeyCap(page)).toHaveText("Esc");
    });

    test("drops the key cap once only touch is left", async ({
      page,
      browserName,
      isMobile,
    }) => {
      test.skip(browserName !== "chromium", "touch through DevTools");
      test.skip(isMobile, IOS_HAS_NO_CAPS);
      await pickFirstVolume(page, isMobile);
      await expect(escapeKeyCap(page)).toHaveText("Esc");
      const session = await page.context().newCDPSession(page);

      await session.send("Emulation.setTouchEmulationEnabled", {
        enabled: true,
        maxTouchPoints: 1,
      });

      await expect(escapeKeyCap(page)).toHaveCount(0);
    });
  });
});
