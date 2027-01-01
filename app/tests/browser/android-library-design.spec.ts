import type { Locator, Page } from "@playwright/test";

import { boxOfBefore, designsOnAndroid } from "./android-design-screens.ts";
import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  pixelAt,
  screenshotPixels,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { serveSampleArt } from "./screens.ts";

const TILE_INSET = 2;
const COVER_TO_PROGRESS = 8;
const PICKED_ROOM_BELOW = 4;
const SCREEN_SCALE = 3;
const EVEN_WITHIN = 24;
const WRAPPED_SEGMENT_CORNER = "24px";
const CHIP_TO_WORDS = 4;
const CHECK_CENTRE_FROM_END = 44;
const CHIP_REMOVE = 24;
const THREE_LINE_ROW = 88;
const ROW_ROOM = 12;

function tiles(page: Page): Locator {
  return page.getByRole("list", { name: "Series" }).getByRole("listitem");
}

async function openLibrary(page: Page): Promise<void> {
  await serveSampleArt(page);
  await page.goto("/");
  await expect(tiles(page).first()).toBeVisible();
}

test.describe("the library as designed", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "the Android phone’s designs");
  });

  test.describe("search", () => {
    test.use({
      backend: designsOnAndroid({
        content: "designs-harbour-search",
        search: "harbour",
      }),
    });

    for (const scale of [1, LARGEST_TEXT_SCALE]) {
      test(`lines a found series’ cover up with its title at ${String(scale)} times the text`, async ({
        page,
      }) => {
        await setTextScale(page, scale);
        await serveSampleArt(page);
        await page.goto("/search");
        await page.getByRole("searchbox").fill("harbour");
        const found = page
          .getByRole("list", { name: "Series found" })
          .getByRole("listitem");
        await expect(found).toHaveCount(3);

        for (const row of await found.all()) {
          const cover = await boxOf(row.locator('[data-slot="list-cover"]'));
          const title = await boxOf(row.locator("p").first());
          expect(cover.y).toBeCloseTo(title.y, 1);
        }
      });
    }
  });

  test.describe("search with a filter", () => {
    test.use({ backend: designsOnAndroid({ search: "harbour" }) });

    test("starts the words 4 px after the filter’s chip", async ({ page }) => {
      await serveSampleArt(page);
      await page.goto("/search");
      const field = page.getByRole("searchbox");
      await field.fill("unread harbour");
      const chip = page
        .getByRole("list", { name: "Filters" })
        .getByRole("listitem");
      await expect(chip).toHaveCount(1);

      const { x, width } = await boxOf(chip);
      expect((await boxOf(field)).x - (x + width)).toBeCloseTo(
        CHIP_TO_WORDS,
        1,
      );
    });
  });

  test.describe("search with a folder away", () => {
    test.use({
      backend: designsOnAndroid({
        content: "designs-not-connected-search",
        missing: "drive",
        search: "harbour",
        shownmissing: "anyway",
      }),
    });

    test("lines up the cover of a series that is not connected too", async ({
      page,
    }) => {
      await serveSampleArt(page);
      await page.goto("/search");
      await page.getByRole("searchbox").fill("harbour");
      const away = page
        .getByRole("list", { name: "Series found" })
        .getByRole("listitem")
        .filter({ hasText: "Not connected" })
        .first();

      const cover = await boxOf(away.locator('[data-slot="list-cover"]'));
      const title = await boxOf(
        away.getByText("The Harbour Letters", { exact: true }),
      );
      expect(cover.y).toBeCloseTo(title.y, 1);
    });
  });

  test.describe("covers", () => {
    test.use({ backend: designsOnAndroid({ content: "designs-128-series" }) });

    test("draws a selected tile’s highlight on the tile itself, with the cover 2 px inside", async ({
      page,
    }) => {
      await openLibrary(page);
      const tile = tiles(page).nth(1);
      const before = await boxOf(tile);
      await page.getByRole("button", { name: "More for the library" }).click();
      await page.getByRole("menuitem", { name: "Select series" }).click();
      const picked = tile.getByRole("checkbox");
      await picked.click();
      await expect(picked).toBeChecked();
      await settle(tile);

      const cell = await boxOf(tile);
      expect(cell.height).toBe(before.height);
      const highlight = await boxOfBefore(picked);
      expect(highlight).toEqual(cell);
      const cover = await boxOf(picked.locator("> div").first());
      expect(cover.x - cell.x).toBeCloseTo(TILE_INSET, 1);
      expect(cover.y - cell.y).toBeCloseTo(TILE_INSET, 1);
      expect(cover.width).toBeCloseTo(cell.width - 2 * TILE_INSET, 1);
      const progress = await boxOf(picked.locator("> div").nth(1));
      expect(progress.y).toBeCloseTo(
        cover.y + cover.height + COVER_TO_PROGRESS,
        1,
      );
      const title = await boxOf(picked.locator("p").first());
      expect(cell.y + cell.height - (title.y + title.height)).toBeCloseTo(
        PICKED_ROOM_BELOW,
        1,
      );
    });

    test("announces how many series are selected", async ({ page }) => {
      await openLibrary(page);
      await page.getByRole("button", { name: "More for the library" }).click();
      await page.getByRole("menuitem", { name: "Select series" }).click();
      await tiles(page).nth(1).getByRole("checkbox").click();

      await expect(
        page.getByRole("status").filter({ hasText: "1 selected" }),
      ).toBeVisible();
    });

    test("shades the title on a compact cover the way the designs do", async ({
      page,
    }) => {
      await openLibrary(page);
      await page.getByRole("button", { name: "View options" }).click();
      await page.getByRole("radio", { name: "Compact" }).click();
      await page.keyboard.press("Escape");

      const shade = tiles(page)
        .first()
        .locator("p", { hasText: "Sample Series 01" })
        .locator("..");
      await expect(shade).toHaveCSS(
        "background-image",
        "linear-gradient(rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.88) 40%)",
      );
    });

    test("tints a pressed cover without tinting its count", async ({
      page,
    }) => {
      await openLibrary(page);
      const tile = tiles(page).nth(3);
      const count = tile.locator('[data-slot="badge"]').first();
      const { x, y, height } = await boxOf(count);
      const cover = await boxOf(tile.locator("a > div").first());
      const coloursNow = async () => ({
        count: pixelAt(
          await screenshotPixels(page, { x, y, width: height, height }),
          3 * SCREEN_SCALE,
          Math.round((height / 2) * SCREEN_SCALE),
        ),
        cover: pixelAt(
          await screenshotPixels(page, cover),
          Math.round((cover.width / 2) * SCREEN_SCALE),
          Math.round((cover.height / 2) * SCREEN_SCALE),
        ),
      });
      const atRest = await coloursNow();

      await page.mouse.move(
        cover.x + cover.width / 2,
        cover.y + cover.height / 2,
      );
      await page.mouse.down();
      await expect(tile.locator("a[data-ripple]")).toHaveAttribute(
        "data-ripple",
        "held",
      );

      const pressed = await coloursNow();
      expect(pressed.count).toEqual(atRest.count);
      expect(pressed.cover).not.toEqual(atRest.cover);
    });

    test("centres Continue in a row without a progress bar and keeps it at the top beside one", async ({
      page,
    }) => {
      await openLibrary(page);
      await page.getByRole("button", { name: "View options" }).click();
      await page.getByRole("radio", { name: "List" }).click();
      await page
        .getByRole("switch", { name: "Continue reading button" })
        .click();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      const rows = tiles(page).filter({
        has: page.getByRole("link", { name: /^Continue/ }),
      });
      const offsets = async (row: Locator): Promise<[number, number]> => {
        const whole = await boxOf(row);
        const button = await boxOf(
          row.getByRole("link", { name: /^Continue/ }),
        );
        return [
          button.y - whole.y,
          whole.y + whole.height - (button.y + button.height),
        ];
      };
      const progress = page.getByRole("progressbar");
      const [above, below] = await offsets(
        rows.filter({ hasNot: progress }).first(),
      );
      expect(above).toBeCloseTo(below, 0);
      const [top] = await offsets(rows.filter({ has: progress }).first());
      expect(top).toBe(0);
    });

    test("rounds the chosen way to group fully when the ways wrap", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openLibrary(page);
      await page.getByRole("button", { name: "View options" }).click();

      await expect(
        page
          .getByRole("radiogroup", { name: "Group by" })
          .getByRole("radio", { checked: true }),
      ).toHaveCSS("border-radius", WRAPPED_SEGMENT_CORNER);
    });

    test("starts the line under a switch’s name right below it", async ({
      page,
    }) => {
      await openLibrary(page);
      await page.getByRole("button", { name: "View options" }).click();
      const row = page.getByRole("switch", { name: "Category tabs" });
      await expect(row).toBeVisible();

      const gap = await row.evaluate((element) => {
        const name = element.querySelector('[data-slot="item-title"]');
        const line = element.querySelector('[data-slot="item-description"]');
        return (
          (line?.getBoundingClientRect().top ?? 0) -
          (name?.getBoundingClientRect().bottom ?? 0)
        );
      });
      expect(gap).toBeCloseTo(0, 1);
    });

    test("starts a switch’s row of three lines 12 px down, with its switch", async ({
      page,
    }) => {
      await openLibrary(page);
      await page.getByRole("button", { name: "Sort and filter" }).click();
      const row = page.getByRole("switch", { name: "Quick reads" });
      await expect(row).toBeVisible();
      await expect
        .poll(() =>
          row.evaluate((element) => {
            const { top, height } = element.getBoundingClientRect();
            return {
              height,
              parts: [
                element.querySelector('[data-slot="item-title"]'),
                element.lastElementChild,
              ].map((part) => (part?.getBoundingClientRect().top ?? 0) - top),
            };
          }),
        )
        .toEqual({ height: THREE_LINE_ROW, parts: [ROW_ROOM, ROW_ROOM] });
    });

    test("blurs an 18+ cover evenly up to its edges", async ({ page }) => {
      await serveSampleArt(page);
      await page.goto("/settings/library/adult-content");
      await page.getByRole("radio", { name: /^Blur covers/ }).click();
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Library" })
        .click();
      const cover = page
        .getByRole("button", { name: /^Show the 18\+ cover/ })
        .first();
      await expect(cover).toBeVisible();
      const { width, height, ...at } = await boxOf(cover);

      const pixels = await screenshotPixels(page, { ...at, width, height });
      const middle = Math.round((height / 2) * SCREEN_SCALE);
      const inside = pixelAt(pixels, 12 * SCREEN_SCALE, middle);
      const edge = pixelAt(pixels, 1 * SCREEN_SCALE, middle);
      for (const [channel, value] of edge.entries()) {
        expect(Math.abs(value - (inside[channel] ?? 0))).toBeLessThan(
          EVEN_WITHIN,
        );
      }
    });
  });

  test.describe("covers with a folder away", () => {
    test.use({
      backend: designsOnAndroid({
        content: "designs-128-series",
        missing: "folder",
        shownmissing: "anyway",
      }),
    });

    test("fades a cover that is not connected into the page", async ({
      page,
    }) => {
      await openLibrary(page);
      const cover = page
        .locator('[data-slot="cover-dim"]:has(> img)')
        .first()
        .locator("..");
      await expect(cover).toBeVisible();

      const [behind, ground] = await cover.evaluate((box) => [
        getComputedStyle(box).backgroundColor,
        getComputedStyle(document.body).backgroundColor,
      ]);
      expect(behind).toBe(ground);
    });
  });

  test.describe("categories", () => {
    test.use({
      backend: designsOnAndroid({ content: "designs-more-categories" }),
    });

    test("centres the check of the category shown on its name", async ({
      page,
    }) => {
      await openLibrary(page);
      await page.getByRole("button", { name: "Every category" }).click();
      const chosen = page.getByRole("dialog").getByRole("radio", {
        checked: true,
      });
      await expect(chosen).toBeVisible();

      const offCentre = await chosen.evaluate((row) => {
        const middleOf = (element: Element): number => {
          const { top, height } = element.getBoundingClientRect();
          return top + height / 2;
        };
        const check = row.querySelector('[data-icon="check"]') ?? row;
        return check === row ? undefined : middleOf(check) - middleOf(row);
      });
      expect(offCentre).toBeCloseTo(0, 0);
    });
  });

  test.describe("the categories and tags of selected series", () => {
    test.use({ backend: designsOnAndroid() });

    test.beforeEach(async ({ page }) => {
      await openLibrary(page);
      await page.getByRole("button", { name: "More for the library" }).click();
      await page.getByRole("menuitem", { name: "Select series" }).click();
      for (const at of [1, 3, 6]) {
        await tiles(page).nth(at).getByRole("checkbox").click();
      }
      await page
        .getByRole("button", { name: /categories/i })
        .last()
        .click();
      await expect(
        page.getByRole("dialog").getByRole("checkbox").first(),
      ).toBeVisible();
    });

    test("keeps 40 px for each check box at the end of its row", async ({
      page,
    }) => {
      const width = page.viewportSize()?.width ?? 0;
      for (const box of await page
        .getByRole("dialog")
        .getByRole("checkbox")
        .all()) {
        const place = await boxOf(box);
        expect(width - (place.x + place.width / 2)).toBeCloseTo(
          CHECK_CENTRE_FROM_END,
          1,
        );
      }
    });

    test("draws the marks in the boxes as 2 px lines", async ({ page }) => {
      const mark = page
        .getByRole("dialog")
        .locator('[role="checkbox"] svg')
        .first();

      await expect(mark).toHaveAttribute("stroke-width", "2");
      await expect(mark).toHaveCSS("stroke-linecap", "butt");
    });

    test("gives a tag every series has the tonal ink, and each tag a 24 px cross", async ({
      page,
    }) => {
      const shared = page
        .getByRole("dialog")
        .getByRole("listitem")
        .filter({ hasNotText: / of 3$/ })
        .filter({ hasText: "Sea" })
        .first();
      const cross = shared.getByRole("button");

      await expect(shared).toHaveCSS("color", "rgb(65, 87, 73)");
      await expect(cross).toHaveCSS("color", "rgb(65, 87, 73)");
      const { width, height } = await boxOf(cross);
      expect([width, height]).toEqual([CHIP_REMOVE, CHIP_REMOVE]);
    });
  });

  test.describe("stacked covers", () => {
    test.use({ backend: designsOnAndroid({ content: "designs-webtoon" }) });

    test("rounds the covers behind a stack like the cover in front", async ({
      page,
    }) => {
      await openLibrary(page);
      await page.getByRole("button", { name: "View options" }).click();
      await page.getByRole("switch", { name: /^Stack series covers/ }).click();
      await page.keyboard.press("Escape");

      const sheets = tiles(page).first().locator('[data-slot="cover-sheet"]');
      await expect(sheets).toHaveCount(2);
      for (const sheet of await sheets.all()) {
        await expect(sheet).toHaveCSS("border-start-start-radius", "4px");
        await expect(sheet).toHaveCSS("border-start-end-radius", "4px");
      }
    });
  });
});
