import type { Locator, Page } from "@playwright/test";

import type { LibraryCategory } from "../../src/lib/ipc/bindings.ts";
import {
  expect,
  fakeAppInfo,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const THEMES = ["light", "dark"] as const;
const LEAST_ON_TO_OFF_RATIO = 3;
let savedOrders = 0;

test.describe("a turned-off menu item on iOS", { tag: "@native" }, () => {
  testOnlyInItsWebview("ios");
  test.skip(({ hasTouch }) => !hasTouch, "iPhones and iPads have touch");
  test.use({
    backend: {
      ...new FakeShelf([{ state: "notStarted" }]).backend(),
      appInfo: () => fakeAppInfo("ios"),
      libraryCategories: () =>
        [{ id: "reading", name: "Reading" }] as LibraryCategory[],
      categorySeriesCount: () => 6,
      setLibraryTabs: () => {
        savedOrders += 1;
        return null;
      },
      seriesLabels: () => ({
        keepsLabels: true,
        categories: [],
        tags: [],
        suggestedTags: [],
      }),
    },
  });

  test.beforeEach(() => {
    savedOrders = 0;
  });

  async function openFirstTabsMenu(page: Page): Promise<Locator> {
    await page.goto("/settings/library/tabs");
    await page.getByRole("button", { name: "More for All" }).tap();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    return menu;
  }

  for (const colorScheme of THEMES) {
    test.describe(`in the ${colorScheme} theme`, () => {
      test.use({ colorScheme });

      test("is drawn in the turned-off ink, well apart from one that works", async ({
        page,
      }) => {
        const menu = await openFirstTabsMenu(page);
        const off = menu.getByRole("menuitem", { name: "Move up" });
        const on = menu.getByRole("menuitem", { name: "Move down" });

        await expect(off).toHaveCSS(
          "color",
          await tokenColour(page, "--native-color-on-menu-disabled"),
        );
        await expect(off.locator("svg, [data-icon]").first()).toHaveCSS(
          "color",
          await tokenColour(page, "--native-color-on-menu-disabled"),
        );
        expect(await onToOffRatio(menu, on, off)).toBeGreaterThanOrEqual(
          LEAST_ON_TO_OFF_RATIO,
        );
      });
    });
  }

  test("is drawn in the turned-off ink in a series' own menu", async ({
    page,
  }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await page
      .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
      .tap();

    const off = page.getByRole("menuitem", { name: /coming soon/i });

    await expect(off).toHaveAttribute("aria-disabled", "true");
    await expect(off).toHaveCSS(
      "color",
      await tokenColour(page, "--native-color-on-menu-disabled"),
    );
  });

  test("is announced as dimmed and does nothing when tapped", async ({
    page,
  }) => {
    const menu = await openFirstTabsMenu(page);
    const off = menu.getByRole("menuitem", { name: "Move up" });

    await expect(off).toHaveAttribute("aria-disabled", "true");
    await off.tap({ force: true });

    await expect(menu).toBeVisible();
    expect(savedOrders).toBe(0);
    await menu.getByRole("menuitem", { name: "Move down" }).tap();
    await expect.poll(() => savedOrders).toBe(1);
  });
});

async function onToOffRatio(
  menu: Locator,
  on: Locator,
  off: Locator,
): Promise<number> {
  const [ground, onInk, offInk] = await Promise.all([
    menu.evaluate((element) => getComputedStyle(element).backgroundColor),
    on.evaluate((element) => getComputedStyle(element).color),
    off.evaluate((element) => getComputedStyle(element).color),
  ]);
  return menu.evaluate(
    (_, [under, first, second]) => {
      const luminanceOf = (ink: string) => {
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const paint = canvas.getContext("2d");
        if (paint === null) {
          throw new Error("the browser draws no canvas");
        }
        const isDark = matchMedia("(prefers-color-scheme: dark)").matches;
        for (const layer of [isDark ? "black" : "white", under, ink]) {
          paint.fillStyle = layer;
          paint.fillRect(0, 0, 1, 1);
        }
        const [red = 0, green = 0, blue = 0] = [
          ...paint.getImageData(0, 0, 1, 1).data,
        ].map((channel) => {
          const share = channel / 255;
          return share <= 0.04045
            ? share / 12.92
            : ((share + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      };
      const [one, other] = [luminanceOf(first), luminanceOf(second)];
      return (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
    },
    [ground, onInk, offInk] as const,
  );
}
