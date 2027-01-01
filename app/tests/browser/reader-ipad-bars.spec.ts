import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  NOT_STARTED,
  readerBackend,
  readerBook,
  READER_MORE,
  servePages,
} from "./reader-book.ts";
import { sampleLibraryOn } from "./screens.ts";
import { sampleBookId } from "../../src/lib/sample-library/sample-library.ts";

const UPRIGHT = { width: 834, height: 1194 };
const ON_ITS_SIDE = { width: 1180, height: 820 };
const STATUS_BAR = 24;
const GAP = 8;
const SHORTCUTS = "Keyboard shortcuts";
const SIDE_PANELS = [
  { panel: "Reading settings", opener: "Reading settings" },
  { panel: "Jump to a book", opener: /Jump to a book/ },
] as const;

const IPAD = onPlatform("ios").backend.appInfo;

test.use({
  platform: "ios",
  hasTouch: true,
  isMobile: true,
  backend: {
    ...readerBackend(DEFAULT_BACKEND),
    appInfo: IPAD,
    openBook: () => readerBook(NOT_STARTED),
  },
});

testOnlyInItsWebview("ios");

test.beforeEach(async ({ page }) => {
  await servePages(page);
});

async function openReader(page: Page): Promise<Locator> {
  await page.goto(`/read/${BOOK_ID}`);
  const more = page.getByRole("button", { name: READER_MORE });
  await expect(more).toBeVisible();
  return more;
}

for (const [held, viewport] of [
  ["upright", UPRIGHT],
  ["on its side", ON_ITS_SIDE],
] as const) {
  test.describe(`the reader's bars on an iPad ${held}`, () => {
    test.use({ viewport, screen: viewport });

    test("keeps the shortcuts in More and hands the focus back to it", async ({
      page,
    }) => {
      const more = await openReader(page);
      await expect(page.getByRole("button", { name: SHORTCUTS })).toBeHidden();

      await more.tap();
      await page.getByRole("menuitem", { name: SHORTCUTS }).tap();
      const sheet = page.getByRole("dialog", { name: SHORTCUTS });
      await expect(sheet).toBeVisible();
      await page.keyboard.press("Escape");

      await expect(sheet).toBeHidden();
      await expect(more).toBeFocused();
    });

    test("opens the shortcuts with the question mark", async ({ page }) => {
      await openReader(page);

      await page.keyboard.press("?");

      await expect(page.getByRole("dialog", { name: SHORTCUTS })).toBeVisible();
    });

    test("leads to the series from More", async ({ page }) => {
      const more = await openReader(page);
      await more.tap();

      await expect(
        page.getByRole("menuitem", { name: "Open series" }),
      ).toHaveAttribute("href", `/series/${BOOK_SERIES_ID}`);
    });

    test("has no accessibility violations", async ({ page }) => {
      await openReader(page);

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  });
}

test.describe("a panel beside the page on an iPad", () => {
  test.use({ viewport: ON_ITS_SIDE, screen: ON_ITS_SIDE });

  for (const { panel, opener } of SIDE_PANELS) {
    test(`keeps ${panel} clear of the buttons over it`, async ({ page }) => {
      await openReader(page);
      await page.addStyleTag({
        content: `:root { --system-inset-top: ${String(STATUS_BAR)}px; }`,
      });
      await page.getByRole("button", { name: opener }).first().tap();
      const beside = page.getByRole("complementary", { name: panel });
      await expect(beside).toBeVisible();
      await settle(beside);
      const actions = await boxOf(
        page.getByRole("group", { name: "Reader actions" }),
      );

      expect((await boxOf(beside)).y).toBeGreaterThanOrEqual(
        actions.y + actions.height + GAP,
      );
    });
  }
});

test.describe("a book that couldn't be opened on an iPad", () => {
  test.use({
    backend: sampleLibraryOn("ios", { reader: "open-fails" }),
    viewport: UPRIGHT,
    screen: UPRIGHT,
  });

  test("keeps its series' name clear of Back", async ({ page }) => {
    await page.goto(`/read/${sampleBookId(4, 3)}`);
    const place = page.getByRole("navigation", { name: "Breadcrumb" });
    const name = place.getByText("Sample Series 04").filter({ visible: true });
    await expect(name).toBeVisible();

    const back = await boxOf(place.getByRole("link").first());

    expect((await boxOf(name)).x).toBeGreaterThanOrEqual(
      back.x + back.width + GAP,
    );
  });
});

test.describe("guided panels on an iPad", () => {
  test.use({ viewport: UPRIGHT, screen: UPRIGHT });

  test("hands the focus to the capsule's way out", async ({ page }) => {
    const more = await openReader(page);
    await more.tap();
    await page.getByRole("menuitem", { name: "Guided panels" }).tap();

    await expect(
      page
        .getByRole("group", { name: "Guided panels" })
        .getByRole("button", { name: "Full page" }),
    ).toBeFocused();
  });
});
