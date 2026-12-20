import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type AdultContent,
  type TextZoomPercent,
} from "../../src/lib/ipc/bindings.ts";
import { NEW_ADULT_CONTENT } from "../../src/lib/library/adult-content.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, fakeAppInfo, test } from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(6).map((series, index) => ({
  ...series,
  isAdult: index === 1,
}));
const ADULT_TITLE = LIBRARY[1]?.title ?? "";
const BLURRED: AdultContent = { ...NEW_ADULT_CONTENT, treatment: "blur" };

let stored: AdultContent = BLURRED;

function backendOn(platform: "linux" | "android"): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo(platform),
    librarySeries: pagedSeries(() => LIBRARY),
    librarySeriesCount: () => LIBRARY.length,
    libraryAdultContent: () => stored,
  };
}

test.use({ backend: backendOn("linux") });

test.beforeEach(() => {
  stored = BLURRED;
});

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

function showCover(page: Page): Locator {
  return seriesList(page).getByRole("button", {
    name: `Show the 18+ cover of ${ADULT_TITLE}`,
  });
}

test("blurs an 18+ series' cover until it's clicked, then shows it in place", async ({
  page,
}) => {
  await page.goto("/");
  await expect(showCover(page)).toBeVisible();
  await expect(showCover(page)).toContainText("18+");

  await showCover(page).click();

  await expect(showCover(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await expect(
    seriesList(page).getByRole("link", { name: new RegExp(ADULT_TITLE) }),
  ).toBeVisible();
});

test("says Click to show under a mouse", async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, "touch says Tap");
  await page.goto("/");

  await expect(showCover(page)).toContainText("Click to show");
});

test("leaves the 18+ series' badges off its blurred cover", async ({
  page,
}) => {
  await page.goto("/");

  await expect(
    showCover(page).getByRole("img", { name: /unread/ }),
  ).toHaveCount(0);
});

test("shows every cover while 18+ content is shown", async ({ page }) => {
  stored = NEW_ADULT_CONTENT;
  await page.goto("/");
  await expect(seriesList(page).getByRole("link").first()).toBeVisible();

  await expect(showCover(page)).toHaveCount(0);
});

test("still starts selecting from a blurred cover with Ctrl-click", async ({
  page,
}) => {
  await page.goto("/");

  await showCover(page).click({ modifiers: ["ControlOrMeta"] });

  await expect(
    seriesList(page).getByRole("checkbox", { name: ADULT_TITLE }),
  ).toBeChecked();
});

test.describe("on a phone", () => {
  test.use({ backend: backendOn("android") });

  test("says Tap to show", async ({ page }, testInfo) => {
    test.skip(testInfo.project.use.hasTouch !== true, "a mouse says Click");
    await page.goto("/");

    await expect(showCover(page)).toContainText("Tap to show");
  });
});

test.describe(
  "blurred Library covers at Android's font size",
  { tag: "@native" },
  () => {
    const LARGE_FONT = 130;
    const DEFAULT_FONT = 100;
    let fonts: FakeChannel<TextZoomPercent> | undefined;

    test.use({
      backend: {
        ...backendOn("android"),
        libraryView: () => ({
          ...DEFAULT_LIBRARY_VIEW,
          fitsCoversToWidth: false,
          coversPerRow: { ...DEFAULT_LIBRARY_VIEW.coversPerRow, phone: 2 },
        }),
        watchSystemFontScale: (channel) => {
          fonts = channel;
          return null;
        },
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's font size");
      fonts = undefined;
    });

    test("drops the reveal hint at large text and restores it when the font size goes back", async ({
      page,
    }) => {
      await page.goto("/");
      const cover = showCover(page);
      const hint = cover.getByText("Tap to show");
      await expect(hint).toBeVisible();
      await expect.poll(() => fonts).toBeDefined();

      await fonts?.send(LARGE_FONT);

      await expect(hint).toBeHidden();
      await expect(cover.getByText("18+")).toBeVisible();

      await fonts?.send(DEFAULT_FONT);

      await expect(hint).toBeVisible();
      await cover.tap();
      await expect(cover).toHaveCount(0);
      await expect(page).toHaveURL(/\/$/);
    });
  },
);
