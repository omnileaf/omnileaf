import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
  tokenColour,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const BOOK = "5a4d1e00-0000-4000-8001-000004000003";
const LIBRARY = sampleSeries(4).map((series, index) => ({
  ...series,
  bookCount: 6,
  unreadCount: index === 0 ? 3 : 0,
  language: index < 2 ? "ja" : null,
  hasDownloads: index === 0,
  isConnected: true,
  continuesFrom: index === 0 ? BOOK : null,
}));
const VIEW: LibraryView = {
  ...DEFAULT_LIBRARY_VIEW,
  display: "list",
  onCovers: {
    ...DEFAULT_LIBRARY_VIEW.onCovers,
    showsContinueButton: true,
    showsLanguage: true,
    showsDownloaded: true,
    showsUnreadCount: true,
  },
};

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
    libraryView: () => VIEW,
  },
});

test.describe("the library as a list on an iPhone", { tag: "@native" }, () => {
  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "ios", "iOS's plain list");
    await page.goto("/");
    await expect(page.locator("[data-series-id]")).toHaveCount(LIBRARY.length);
  });

  test("sets books, language and unread on one subtitle line, with no downloaded mark", async ({
    page,
  }) => {
    const row = page.locator("[data-series-id]").first();

    const subtitle = row.locator("[data-slot='item-subtitle']");

    await expect(subtitle).toHaveText(/^6 books · JA\s+· 3 unread$/);
    await expect(subtitle.locator("[data-icon='download']")).toHaveCount(0);
  });

  test("sets the unread count as green text and draws no pill", async ({
    page,
  }) => {
    const row = page.locator("[data-series-id]").first();

    await expect(row.getByText("3 unread")).toHaveCSS(
      "color",
      await tokenColour(page, "--native-color-button-primary"),
    );
    await expect(row.locator("[data-slot='badge']")).toHaveCount(0);
  });

  test("draws a short bar under a started series only, without a taller row", async ({
    page,
  }) => {
    const rows = page.locator("[data-series-id]");
    const bar = rows.first().getByRole("progressbar");
    const words = rows.first().locator("[data-slot='item-subtitle']");

    const barBox = await boxOf(bar);
    const wordsBox = await boxOf(words);
    expect(barBox.width).toBe(120);
    expect(barBox.x).toBe(wordsBox.x);
    expect(barBox.y).toBeGreaterThanOrEqual(wordsBox.y + wordsBox.height);
    await expect(rows.nth(1).getByRole("progressbar")).toHaveCount(0);
  });

  test("offers to continue from a grey circle with a green triangle at the row's end", async ({
    page,
  }) => {
    const row = page.locator("[data-series-id]").first();
    const button = row.getByRole("link", { name: /^Continue/ });
    const box = await boxOf(button);

    expect(box.width).toBe(34);
    expect(box.height).toBe(34);
    await expect(button).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-button-secondary"),
    );
    await expect(button.locator("[data-icon=play]:visible")).toHaveCSS(
      "color",
      await tokenColour(page, "--color-accent"),
    );
  });

  test("draws each cover 48 by 72 and a one-line row 92 high", async ({
    page,
  }) => {
    const row = page.locator("[data-series-id]").first();
    const cover = row.locator("[data-slot='list-cover']");

    const coverBox = await cover.boundingBox();
    const rowBox = await row.boundingBox();

    expect(coverBox).toMatchObject({ width: 48, height: 72 });
    expect(rowBox?.height).toBe(92);
  });

  test("leaves out what a series has none of", async ({ page }) => {
    const row = page.locator("[data-series-id]").nth(3);

    await expect(row.locator("[data-slot='item-subtitle']")).toHaveText(
      "6 books",
    );
  });
});
