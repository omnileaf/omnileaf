import type { Locator, Page } from "@playwright/test";

import { boxOf, DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeRemoval } from "./series-removal.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";
import {
  dropNativeContextMenus,
  type HeldWith,
  holdStill,
} from "./still-hold.ts";

const LIBRARY = sampleSeries(6).map((series) => ({
  ...series,
  unreadCount: 2,
}));
const HOLDS = ["pen", "finger"] as const satisfies readonly HeldWith[];
const TABLE_WIDTHS = [1280, 900] as const;
/** Where a long press outlasts Bits UI's own wait, a menu it opens by itself is there before the cover is picked. */
const COVERS_HELD_ON = [
  { platform: "linux", longPress: "long" },
  { platform: "windows", longPress: "long" },
  { platform: "macos", longPress: "medium" },
] as const;
/** Tall enough for the rows below a series' details in the narrower window. */
const TALL = 1_300;

const removal = new FakeRemoval();
let shelf = new FakeShelf([]);

test.beforeEach(() => {
  removal.reset();
  shelf = new FakeShelf(
    Array.from({ length: 5 }, () => ({ state: "notStarted" }) as const),
  );
});

test.use({
  viewport: { width: 1280, height: 800 },
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: [...LIBRARY], next: null }),
    librarySeriesCount: () => LIBRARY.length,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    ...removal.backend(),
  },
});

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "a real pen and finger need Chromium's own input",
);

function menuOf(page: Page): Locator {
  return page.getByRole("menu");
}

async function openThenLeaveMenu(target: Locator): Promise<void> {
  const page = target.page();
  await target.click({ button: "right" });
  await expect(menuOf(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menuOf(page)).toHaveCount(0);
}

async function expectNoMenuOpen(page: Page): Promise<void> {
  await expect(menuOf(page)).toHaveCount(0);
  await expect(page.locator("[data-context-menu-trigger]")).toHaveAttribute(
    "data-state",
    "closed",
  );
}

test.describe("a book's row held on Linux", () => {
  test.use({ platform: "linux" });

  function cellOf(page: Page, index: number): Locator {
    return page
      .getByRole("row")
      .filter({ hasText: shelf.titleOf(index) })
      .getByRole("cell")
      .nth(2);
  }

  for (const width of TABLE_WIDTHS) {
    for (const heldWith of HOLDS) {
      test(`deletes the book held with a ${heldWith}, not the one whose menu was open before, ${String(width)} pixels wide`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: TALL });
        await page.goto(`/series/${SERIES_ID}`);
        await openThenLeaveMenu(cellOf(page, 0));
        await dropNativeContextMenus(page);

        await holdStill(cellOf(page, 3), heldWith);
        await page.getByRole("menuitem", { name: "Delete" }).click();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Remove" })
          .click();

        await expect
          .poll(() => removal.asked.map(({ targets }) => targets))
          .toEqual([[{ kind: "book", id: shelf.idOf(3) }]]);
      });
    }
  }

  test("opens the menu of the first book held", async ({ page }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await expect(cellOf(page, 2)).toBeVisible();

    await holdStill(cellOf(page, 2), "pen");

    await expect(menuOf(page)).toHaveAccessibleName(
      new RegExp(shelf.titleOf(2)),
    );
  });

  test("keeps the menu closed on the column headings", async ({ page }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await openThenLeaveMenu(cellOf(page, 0));
    const heading = page.getByRole("columnheader", { name: "Pages" });

    await holdStill(heading, "pen");
    await expectNoMenuOpen(page);
    await heading.click({ button: "right" });

    await expectNoMenuOpen(page);
  });
});

for (const { platform, longPress } of COVERS_HELD_ON) {
  test.describe(`a series' cover held on ${platform}`, () => {
    test.use({ platform });

    for (const heldWith of HOLDS) {
      test(`picks the series held with a ${heldWith} and opens no menu`, async ({
        page,
      }) => {
        await page.addInitScript((length) => {
          localStorage.setItem("omnileaf.longPress", length);
        }, longPress);
        await page.goto("/");
        const covers = page.locator("[data-pickable-link]");
        await expect(covers).toHaveCount(LIBRARY.length);
        await openThenLeaveMenu(covers.nth(0));
        await page.keyboard.press("Escape");
        await dropNativeContextMenus(page);

        await holdStill(covers.nth(3), heldWith);

        await expectNoMenuOpen(page);
        await expect(
          page.getByRole("checkbox", { checked: true }),
        ).toHaveAccessibleName(LIBRARY[3]?.title ?? "");
      });
    }

    test("keeps the menu closed between the covers", async ({ page }) => {
      await page.goto("/");
      const list = page.getByRole("list", { name: "Series" });
      await openThenLeaveMenu(list.getByRole("link").first());

      const cells = list.locator("[data-series-id]");
      const one = await boxOf(cells.nth(0));
      const next = await boxOf(cells.nth(1));
      expect(next.x).toBeGreaterThan(one.x + one.width);

      await page.mouse.click(
        (one.x + one.width + next.x) / 2,
        one.y + one.height / 2,
        { button: "right" },
      );

      await expectNoMenuOpen(page);
    });
  });
}
