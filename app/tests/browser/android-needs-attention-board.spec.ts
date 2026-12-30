import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  MISSING_COMICS,
  TABLET_ON_ITS_SIDE,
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
      const icons = card.locator("svg, [data-icon]");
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
      await expect(card.locator("svg, [data-icon]")).toHaveCSS(
        "color",
        onWarning,
      );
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

      await expect(attentionCard(page).locator("svg, [data-icon]")).toHaveCount(
        2,
      );
    });
  },
);

const NAVIGATION_BAR = 24;
const SHEET_ROW_START = 16;
const SHEET_ROW_END = 24;
const TITLE_UNDER_HANDLE = 22;
const LIST_UNDER_TITLE = 16;

async function openSheet(page: Page): Promise<Locator> {
  await page.addInitScript((bottom) => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.setProperty(
        "--system-inset-bottom",
        `${String(bottom)}px`,
      );
    });
  }, NAVIGATION_BAR);
  await page.goto("/");
  await page.getByRole("button", { name: /need.*attention/i }).click();
  const sheet = page.getByRole("dialog", { name: "Needs attention" });
  await expect(sheet).toBeVisible();
  await expect
    .poll(async () => (await boxOf(sheet)).y + (await boxOf(sheet)).height)
    .toBeCloseTo(page.viewportSize()?.height ?? 0, 0);
  return sheet;
}

test.describe(
  "the Needs attention sheet on an Android phone, as its board draws it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's sheet");
    });

    test("sets its title in 22px type 16px in", async ({ page }) => {
      const sheet = await openSheet(page);
      const title = sheet.getByRole("heading", { name: "Needs attention" });

      await expect(title).toHaveCSS("font-size", "22px");
      await expect(title).toHaveCSS("line-height", "28px");
      expect((await boxOf(title)).x - (await boxOf(sheet)).x).toBeCloseTo(
        SHEET_ROW_START,
        0,
      );
    });

    test("leaves 22px under the handle and 16px between the title and the list", async ({
      page,
    }) => {
      const sheet = await openSheet(page);
      const handle = await boxOf(sheet.locator("[data-sheet-handle]"));
      const title = await boxOf(
        sheet.getByRole("heading", { name: "Needs attention" }),
      );
      const list = await boxOf(sheet.getByRole("list"));

      expect(title.y - (handle.y + handle.height)).toBeCloseTo(
        TITLE_UNDER_HANDLE,
        0,
      );
      expect(list.y - (title.y + title.height)).toBeCloseTo(
        LIST_UNDER_TITLE,
        0,
      );
    });

    test("lays a problem's row out 16px in with a 24px icon, its fix 24px from the end", async ({
      page,
    }) => {
      const sheet = await openSheet(page);
      const sheetBox = await boxOf(sheet);
      const row = sheet.getByRole("listitem").first();
      const icon = await boxOf(row.locator("[data-icon]").first());
      const words = await boxOf(row.getByText("Comics isn’t there"));
      const fix = await boxOf(row.getByRole("button", { name: "Find it" }));

      expect(icon.width).toBeCloseTo(ICON_SIZE, 0);
      expect(icon.x - sheetBox.x).toBeCloseTo(SHEET_ROW_START, 0);
      expect(words.x - sheetBox.x).toBeCloseTo(WORDS_START, 0);
      expect(sheetBox.x + sheetBox.width - (fix.x + fix.width)).toBeCloseTo(
        SHEET_ROW_END,
        0,
      );
    });

    test("marks a missing folder with the icon set's plug with a slash", async ({
      page,
    }) => {
      const sheet = await openSheet(page);
      const row = sheet.getByRole("listitem").first();

      await expect(row.locator('[data-icon="unplug"]')).toBeVisible();
      await expect(row.locator("svg")).toHaveCount(0);
    });

    test("sets a problem's title in the row title's type, 16px with 0.5px tracking", async ({
      page,
    }) => {
      const sheet = await openSheet(page);
      const title = sheet.getByText("Comics isn’t there", { exact: true });

      await expect(title).toHaveCSS("font-size", "16px");
      await expect(title).toHaveCSS("line-height", "24px");
      await expect(title).toHaveCSS("letter-spacing", "0.5px");
    });

    test("ends right above the navigation bar's inset", async ({ page }) => {
      const sheet = await openSheet(page);
      const sheetBox = await boxOf(sheet);
      const list = await boxOf(sheet.getByRole("list"));

      expect(sheetBox.y + sheetBox.height - (list.y + list.height)).toBeCloseTo(
        NAVIGATION_BAR,
        0,
      );
    });
  },
);

test.describe(
  "the Needs attention list on an Android tablet on its side, which keeps its own look",
  { tag: "@native" },
  () => {
    test.use({ viewport: TABLET_ON_ITS_SIDE });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's tablet look");
    });

    test("keeps its 16px problem icons", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("button", { name: /need.*attention/i }).click();
      const row = page
        .getByRole("dialog", { name: "Needs attention" })
        .getByRole("listitem")
        .first();

      expect(
        (await boxOf(row.locator("svg, [data-icon]").first())).width,
      ).toBeCloseTo(16, 0);
    });
  },
);

const BADGE_OFFSET = { x: 20, y: 6 } as const;

function barButton(page: Page): Locator {
  return page.getByRole("button", { name: /need.*attention/i });
}

test.describe(
  "Needs attention in the Library's top app bar on an Android phone, as its board draws it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's top app bar");
    });

    test("draws a 24px warning icon", async ({ page }) => {
      await page.goto("/");

      expect(
        (await boxOf(barButton(page).locator("svg, [data-icon]"))).width,
      ).toBeCloseTo(ICON_SIZE, 0);
    });

    test("lays its count over the icon's top end, in 11px type", async ({
      page,
    }) => {
      await page.goto("/");
      const button = await boxOf(barButton(page));
      const badge = barButton(page).locator("[data-slot=badge]");
      const badgeBox = await boxOf(badge);

      expect(badgeBox.x - button.x).toBeCloseTo(BADGE_OFFSET.x, 0);
      expect(badgeBox.y - button.y).toBeCloseTo(BADGE_OFFSET.y, 0);
      await expectBadgeType(badge);
    });
  },
);

const BADGED_COUNTS = [9, 12, 100] as const;

function missingFolders(count: number): (typeof MISSING_COMICS)[] {
  return Array.from({ length: count }, (_, index) => ({
    ...MISSING_COMICS,
    folder: {
      ...MISSING_COMICS.folder,
      id: `5a4d1e00-0000-4000-8002-${String(index).padStart(12, "0")}`,
      name: `Folder ${String(index + 1)}`,
    },
  }));
}

for (const count of BADGED_COUNTS) {
  test.describe(
    `Needs attention's count of ${String(count)} in the Library's top app bar on an Android phone`,
    { tag: "@native" },
    () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          librarySeries: pagedSeries(() => LIBRARY),
          librarySeriesCount: () => LIBRARY.length,
          missingLibraryFolders: () => missingFolders(count),
          libraryHiddenSeriesCount: () => MISSING_COMICS.hiddenSeries,
        },
      });

      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's top app bar");
      });

      test("stays inside the button, starting at the icon's centre while it fits", async ({
        page,
      }) => {
        await page.goto("/");
        const button = await boxOf(barButton(page));
        const badge = barButton(page).locator("[data-slot=badge]");
        await expect(badge).toHaveText(String(count));
        const badgeBox = await boxOf(badge);

        expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(
          button.x + button.width + 0.5,
        );
        expect(badgeBox.x - button.x).toBeCloseTo(
          Math.min(BADGE_OFFSET.x, button.width - badgeBox.width),
          0,
        );
      });
    },
  );
}

test.describe(
  "Needs attention beside the Library's title on an Android tablet",
  { tag: "@native" },
  () => {
    test.use({ viewport: { width: MEDIUM_MIN_WIDTH + 100, height: 1000 } });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's tablet look");
    });

    test("lays its count over the top end of a 24px warning icon, as on a phone", async ({
      page,
    }) => {
      await page.goto("/");
      const icon = await boxOf(barButton(page).locator("svg, [data-icon]"));
      const badge = barButton(page).locator("[data-slot=badge]");
      const badgeBox = await boxOf(badge);

      expect(icon.width).toBeCloseTo(ICON_SIZE, 0);
      expect(badgeBox.x - icon.x).toBeCloseTo(ICON_SIZE / 2, 0);
      expect(badgeBox.y - icon.y).toBeCloseTo(-2, 0);
      await expectBadgeType(badge);
    });
  },
);
