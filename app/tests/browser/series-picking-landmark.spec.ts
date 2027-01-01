import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  isUncovered,
  selectByLongPress,
  settle,
  test,
} from "./fixtures.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const PHONES = [
  { held: "upright", viewport: { width: 412, height: 915 } },
  { held: "sideways", viewport: { width: 844, height: 390 } },
] as const;
const covers = new SectionShelf(
  volumes(...Array.from({ length: 12 }, (_, index) => index + 1)),
);
const rows = new FakeShelf(
  Array.from({ length: 12 }, () => ({ state: "notStarted" }) as const),
);

const PICKED = [
  {
    what: "covers",
    backend: { ...DEFAULT_BACKEND, ...covers.backend() },
    pick: async (page: Page) => {
      const shown = page.getByRole("list", { name: "Volumes" });
      await shown.scrollIntoViewIfNeeded();
      await selectByLongPress(page, shown.getByRole("listitem").first());
    },
  },
  {
    what: "rows",
    backend: { ...DEFAULT_BACKEND, ...rows.backend() },
    pick: async (page: Page, isTable: boolean) => {
      await page
        .getByRole("heading", { name: "12 books" })
        .scrollIntoViewIfNeeded();
      if (isTable) {
        await page
          .getByRole("checkbox", { name: `Select ${rows.titleOf(0)}` })
          .check();
        return;
      }
      await page
        .getByRole("button", { name: `More for ${rows.titleOf(0)}` })
        .click();
      await page
        .getByRole("dialog", { name: rows.titleOf(0) })
        .getByRole("button", { name: "Select", exact: true })
        .or(page.getByRole("menuitem", { name: "Select", exact: true }))
        .click();
    },
  },
] as const;

function actionsIn(within: Page | Locator): Locator {
  return within.getByRole("group", { name: "Selected books" });
}

test.describe("the actions for a series' picked books", () => {
  test.beforeEach(({ platform, isMobile }) => {
    test.skip(
      (platform !== "android" && platform !== "ios") || !isMobile,
      "a phone's own bar",
    );
  });

  for (const { held, viewport } of PHONES) {
    for (const { what, backend, pick } of PICKED) {
      test.describe(`with ${what} picked on a phone held ${held}`, () => {
        test.use({ viewport, backend });

        test(
          "are in the page's main landmark and stay over its end as it scrolls",
          { tag: "@native" },
          async ({ page, platform }) => {
            await page.goto(`/series/${SERIES_ID}`);
            await pick(page, platform === "android" && held === "sideways");
            const actions = actionsIn(page.getByRole("main"));
            await expect(actions).toBeVisible();
            await settle(actions);
            const box = await boxOf(actions);
            expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);

            await page.getByRole("main").evaluate((main) => {
              main.scrollTop = main.scrollHeight;
            });

            expect(await boxOf(actions)).toEqual(box);
            for (const action of await actions.getByRole("button").all()) {
              expect(await isUncovered(action)).toBe(true);
            }
            expect(await accessibilityViolations(page)).toEqual([]);
          },
        );
      });
    }
  }
});
