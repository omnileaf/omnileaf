import type { Locator, Page } from "@playwright/test";

import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const AWAY_COUNT = 2;
const CONNECTED = sampleSeries(4, AWAY_COUNT + 1);
const AWAY = sampleSeries(AWAY_COUNT).map((series) => ({
  ...series,
  bookCount: 4,
  unreadCount: 3,
  isConnected: false,
}));
const LISTED = [...CONNECTED.slice(0, 1), ...AWAY, ...CONNECTED.slice(1)];
const AWAY_TITLE = AWAY[0]?.title ?? "";
const CONNECTED_TITLE = CONNECTED[0]?.title ?? "";
const NOT_CONNECTED_OPACITY = "0.45";
const SUBPIXEL = 1;
const IOS_MARK_HEIGHT = 20;
const IOS_MARK_INSET_START = 4;
const IOS_MARK_INSET_END = 6;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: [...LISTED], next: null }),
    librarySeriesCount: () => LISTED.length,
  },
});

function tileOf(page: Page, title: string): Locator {
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem")
    .filter({ hasText: title });
}

async function colourOf(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, token);
}

test.describe("a series whose folder is not there on an iPhone", () => {
  test.use({ platform: "ios", viewport: { width: 390, height: 844 } });

  test("is tagged Not connected on its dimmed cover", async ({ page }) => {
    await page.goto("/");
    const tile = tileOf(page, AWAY_TITLE);

    await expect(tile.getByText("Not connected")).toBeVisible();
    await expect(tile.locator("[data-slot=cover-dim]")).toHaveCSS(
      "opacity",
      NOT_CONNECTED_OPACITY,
    );
    await expect(tile.locator("[data-slot=not-connected]")).not.toHaveCSS(
      "opacity",
      NOT_CONNECTED_OPACITY,
    );
  });

  test("draws the tag as a 20px capsule 4px in and 6px up from the cover's foot", async ({
    page,
  }) => {
    await page.goto("/");
    const tile = tileOf(page, AWAY_TITLE);
    const cover = await boxOf(tile.locator("[data-slot=cover-dim]"));
    const mark = await boxOf(tile.locator("[data-slot=not-connected]"));

    expect(mark.height).toBeCloseTo(IOS_MARK_HEIGHT, 0);
    expect(mark.x).toBeCloseTo(cover.x + IOS_MARK_INSET_START, 0);
    expect(mark.y + mark.height).toBeCloseTo(
      cover.y + cover.height - IOS_MARK_INSET_END,
      0,
    );
  });

  test("writes the tag in dark words on a white capsule that stays on the cover", async ({
    page,
  }) => {
    await page.goto("/");
    const tile = tileOf(page, AWAY_TITLE);
    const mark = tile.locator("[data-slot=not-connected]");
    const cover = await boxOf(tile.locator("[data-slot=cover-dim]"));
    const box = await boxOf(mark);

    await expect(mark).toHaveCSS(
      "background-color",
      await colourOf(page, "--native-color-cover-badge"),
    );
    await expect(mark).toHaveCSS(
      "color",
      await colourOf(page, "--native-color-on-cover-badge"),
    );
    expect(box.x + box.width).toBeLessThanOrEqual(
      cover.x + cover.width - IOS_MARK_INSET_START,
    );
  });

  for (const { name, width, perRow, scale, language } of [
    {
      name: "three covers a row",
      width: 390,
      perRow: 3,
      scale: 1,
      language: "en",
    },
    {
      name: "four covers a row",
      width: 390,
      perRow: 4,
      scale: 1,
      language: "en",
    },
    {
      name: "the smallest iPhone",
      width: 320,
      perRow: 3,
      scale: 1,
      language: "en",
    },
    {
      name: "the largest text",
      width: 390,
      perRow: 3,
      scale: LARGEST_TEXT_SCALE,
      language: "en",
    },
    {
      name: "a longer language",
      width: 320,
      perRow: 3,
      scale: 1,
      language: "en-XA",
    },
  ] as const) {
    test.describe(name, () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          librarySeries: () => ({ series: [...LISTED], next: null }),
          librarySeriesCount: () => LISTED.length,
          libraryView: () => ({
            ...DEFAULT_LIBRARY_VIEW,
            coversPerRow: {
              ...DEFAULT_LIBRARY_VIEW.coversPerRow,
              phone: perRow,
            },
          }),
        },
      });

      test("writes the tag's words whole on the cover", async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await setTextScale(page, scale);
        await page.addInitScript((tag) => {
          window.localStorage.setItem("omnileaf.language", tag);
        }, language);
        await page.goto("/");
        const tile = page.locator(`[data-series-id="${AWAY[0]?.id ?? ""}"]`);
        const mark = tile.locator("[data-slot=not-connected]");
        const cover = await boxOf(tile.locator("[data-slot=cover-dim]"));
        const box = await boxOf(mark);

        expect(
          await mark.evaluate(
            (tag, subpixel) =>
              [tag, ...tag.querySelectorAll("*")].filter(
                (part) =>
                  part.textContent.trim() !== "" &&
                  part.scrollWidth > part.clientWidth + subpixel,
              ).length,
            SUBPIXEL,
          ),
        ).toBe(0);
        expect(box.x + box.width).toBeLessThanOrEqual(
          cover.x + cover.width - IOS_MARK_INSET_START + SUBPIXEL,
        );
        expect(box.y).toBeGreaterThanOrEqual(cover.y);

        const icon = await boxOf(mark.locator("[data-icon]"));
        const room = await boxOf(mark.locator(":scope > span").first());
        expect([0, icon.height]).toContain(Math.min(room.height, icon.height));
      });
    });
  }

  test("turns its books line red and cannot be opened", async ({ page }) => {
    await page.goto("/");
    const tile = tileOf(page, AWAY_TITLE);

    await expect(tile.getByText("4 books", { exact: true })).toHaveCSS(
      "color",
      await colourOf(page, "--color-danger"),
    );
    await expect(tile.getByRole("link")).toHaveCount(0);
  });

  test("leaves a series from a folder that is there as it was", async ({
    page,
  }) => {
    await page.goto("/");
    const tile = tileOf(page, CONNECTED_TITLE);

    await expect(tile.getByText("Not connected")).toHaveCount(0);
    await expect(tile.getByRole("link")).toHaveCount(1);
  });
});

test.describe("a series whose folder is not there in an iPhone's list", () => {
  test.use({
    platform: "ios",
    viewport: { width: 390, height: 844 },
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: [...LISTED], next: null }),
      librarySeriesCount: () => LISTED.length,
      libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, display: "list" }),
    },
  });

  test("says Not connected in a red capsule at the end of its second line", async ({
    page,
  }) => {
    await page.goto("/");
    const row = tileOf(page, AWAY_TITLE);
    const tag = row.locator("[data-slot=not-connected-tag]");
    const books = row.getByText("4 books", { exact: true });
    const danger = await colourOf(page, "--color-danger");

    await expect(tag).toHaveText("Not connected");
    await expect(tag).toHaveCSS(
      "color",
      await colourOf(page, "--native-color-on-button-destructive"),
    );
    await expect(tag).toHaveCSS(
      "background-color",
      await colourOf(page, "--color-danger-soft"),
    );
    await expect(books).toHaveCSS("color", danger);
    const tagBox = await boxOf(tag);
    const booksBox = await boxOf(books);
    const line = await boxOf(row.locator("[data-slot=item-subtitle]"));
    expect(tagBox.y + tagBox.height / 2).toBeCloseTo(
      booksBox.y + booksBox.height / 2,
      0,
    );
    expect(tagBox.x + tagBox.width).toBeCloseTo(line.x + line.width, 0);
    expect(line.x + line.width).toBeGreaterThan(350);
  });

  test("keeps the capsule whole inside a narrow row at the largest text", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 693 });
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.goto("/");
    const row = tileOf(page, AWAY_TITLE);
    const tag = await boxOf(row.locator("[data-slot=not-connected-tag]"));
    const line = await boxOf(row.locator("[data-slot=item-subtitle]"));

    expect(tag.x).toBeGreaterThanOrEqual(line.x);
    expect(tag.x + tag.width).toBeLessThanOrEqual(line.x + line.width + 0.5);
    expect(await sidewaysOverflow(page)).toEqual([]);
  });

  test("leaves the row of a folder that is there as it was", async ({
    page,
  }) => {
    await page.goto("/");
    const row = tileOf(page, CONNECTED_TITLE);

    await expect(row.locator("[data-slot=item-subtitle]")).toBeVisible();
    await expect(row.locator("[data-slot=not-connected-tag]")).toHaveCount(0);
    await expect(row.getByText(/\d+ books?/).last()).not.toHaveCSS(
      "color",
      await colourOf(page, "--color-danger"),
    );
  });
});

test.describe("a series whose folder is not there on a Mac", () => {
  testOnlyInItsWebview("macos");
  test.use({ platform: "macos", viewport: { width: 1280, height: 800 } });

  test("is marked Not connected, grayed and dimmed", async ({ page }) => {
    await page.goto("/");
    const tile = tileOf(page, AWAY_TITLE);

    await expect(tile.getByText("Not connected")).toBeVisible();
    const cover = tile.locator("[data-slot=cover-dim]");
    await expect(cover).toHaveCSS("opacity", NOT_CONNECTED_OPACITY);
    await expect(cover).toHaveCSS("filter", "grayscale(1)");
  });

  test("turns its books line red and cannot be opened", async ({ page }) => {
    await page.goto("/");
    const tile = tileOf(page, AWAY_TITLE);

    await expect(tile.getByText("4 books", { exact: true })).toHaveCSS(
      "color",
      await colourOf(page, "--color-danger"),
    );
    await expect(tile.getByRole("link")).toHaveCount(0);
  });

  test("leaves a series from a folder that is there as it was", async ({
    page,
  }) => {
    await page.goto("/");
    const tile = tileOf(page, CONNECTED_TITLE);

    await expect(tile.getByText("Not connected")).toHaveCount(0);
    await expect(tile.getByRole("link")).toHaveCount(1);
  });
});
