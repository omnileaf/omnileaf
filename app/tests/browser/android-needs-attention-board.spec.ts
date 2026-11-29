import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  MISSING_COMICS,
  test,
  tokenColour,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(6);

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: pagedSeries(() => LIBRARY),
    librarySeriesCount: () => LIBRARY.length,
    missingLibraryFolders: () => [MISSING_COMICS],
    libraryHiddenSeriesCount: () => MISSING_COMICS.hiddenSeries,
  },
});

const CARD_BELOW_BAR = 8;
const CARD_INSET = 16;
const ICON_SIZE = 24;
const WORDS_START = 56;
const BADGE_TYPE = { size: "11px", weight: "500", lineHeight: "16px" } as const;

function attentionCard(page: Page): Locator {
  return page.getByRole("button", { name: /^Needs attention/ });
}

async function expectBadgeType(badge: Locator): Promise<void> {
  await expect(badge).toHaveCSS("font-size", BADGE_TYPE.size);
  await expect(badge).toHaveCSS("font-weight", BADGE_TYPE.weight);
  await expect(badge).toHaveCSS("line-height", BADGE_TYPE.lineHeight);
}

test.describe(
  "the Needs attention card in Settings on an Android phone, as its board draws it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings card");
    });

    test("sits 8px under the top app bar", async ({ page }) => {
      await page.goto("/settings");
      const bar = await boxOf(
        page.getByRole("main").locator("[data-title-bar]"),
      );
      const card = await boxOf(attentionCard(page));

      expect(card.y - (bar.y + bar.height)).toBeCloseTo(CARD_BELOW_BAR, 0);
    });

    test("leads with a bare 24px warning triangle and no chevron", async ({
      page,
    }) => {
      await page.goto("/settings");
      const card = attentionCard(page);
      const icons = card.locator("svg");
      const cardBox = await boxOf(card);

      await expect(icons).toHaveCount(1);
      const icon = await boxOf(icons);
      expect(icon.width).toBeCloseTo(ICON_SIZE, 0);
      expect(icon.x - cardBox.x).toBeCloseTo(CARD_INSET, 0);
      await expect(icons.locator("xpath=..")).toHaveCSS(
        "background-color",
        "rgba(0, 0, 0, 0)",
      );
    });

    test("writes its words 56px in, in the warning container's text colour", async ({
      page,
    }) => {
      await page.goto("/settings");
      const card = attentionCard(page);
      const title = card.getByText("Needs attention", { exact: true });
      const count = card.getByText(/to fix$/);
      const onWarning = await tokenColour(page, "--color-on-warning");

      expect((await boxOf(title)).x - (await boxOf(card)).x).toBeCloseTo(
        WORDS_START,
        0,
      );
      await expect(title).toHaveCSS("font-weight", "400");
      await expect(title).toHaveCSS("color", onWarning);
      await expect(count).toHaveCSS("font-size", "14px");
      await expect(count).toHaveCSS("line-height", "20px");
      await expect(count).toHaveCSS("color", onWarning);
      await expect(card.locator("svg")).toHaveCSS("color", onWarning);
    });

    test("ends with the red count 16px in from its edge, in 11px type", async ({
      page,
    }) => {
      await page.goto("/settings");
      const card = attentionCard(page);
      const badge = card.locator("[data-slot=badge]");
      const cardBox = await boxOf(card);
      const badgeBox = await boxOf(badge);

      expect(
        cardBox.x + cardBox.width - (badgeBox.x + badgeBox.width),
      ).toBeCloseTo(CARD_INSET, 0);
      await expectBadgeType(badge);
    });
  },
);

test.describe(
  "the Needs attention card in Settings on an Android tablet, which keeps its own look",
  { tag: "@native" },
  () => {
    test.use({ viewport: { width: MEDIUM_MIN_WIDTH + 100, height: 1000 } });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's tablet look");
    });

    test("keeps its filled icon disc and its chevron", async ({ page }) => {
      await page.goto("/settings");

      await expect(attentionCard(page).locator("svg")).toHaveCount(2);
    });
  },
);
