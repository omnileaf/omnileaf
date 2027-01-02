import type { Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import { accessibilityViolations, expect, test } from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";
import {
  historyMovesDuring,
  historyPlaceOf,
  libraryShown,
  mainOf,
  openSeriesFromTheLibrary,
  pathOf,
  placeAfterAPlainBack,
  scrollLibraryDown,
  scrollTopsAfterTheTap,
  STORED_KEY,
  tabOf,
} from "./tap-open-tab.ts";

const TABLETS = [
  { name: "upright", viewport: { width: 800, height: 900 } },
  { name: "sideways", viewport: { width: 1280, height: 600 } },
] as const;

async function openScrolledLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await libraryShown(page);
  await scrollLibraryDown(page);
}

async function tapLibrary(page: Page): Promise<void> {
  await tabOf(page, "Library").tap();
}

for (const { name, viewport } of TABLETS) {
  test.describe(
    `tapping the open tab on an Android tablet held ${name}`,
    { tag: "@native" },
    () => {
      test.use({
        platform: "android",
        viewport,
        hasTouch: true,
        backend: sampleLibraryOn("android"),
      });

      test("glides the scrolled Library to its top without opening it again", async ({
        page,
      }) => {
        await openScrolledLibrary(page);
        const before = await historyPlaceOf(page);

        const tops = await scrollTopsAfterTheTap(page, () => tapLibrary(page));

        const start = tops[0] ?? 0;
        const onTheWay = tops.filter((top) => top > 0 && top < start);
        expect(onTheWay).not.toEqual([]);
        expect(await historyPlaceOf(page)).toEqual(before);
      });

      test("is at the top at once with reduced motion", async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await openScrolledLibrary(page);

        const tops = await scrollTopsAfterTheTap(page, () => tapLibrary(page));

        expect(tops).toEqual([0]);
      });

      test("changes nothing at the top of the Library", async ({ page }) => {
        await page.goto("/");
        await libraryShown(page);

        const moves = await historyMovesDuring(page, () => tapLibrary(page));

        expect(moves).toEqual([]);
        expect(await mainOf(page).evaluate((main) => main.scrollTop)).toBe(0);
      });

      test("goes back to the Library from a series opened in it, as a plain back does", async ({
        page,
      }) => {
        await page.goto("/");
        await libraryShown(page);
        const library = await historyPlaceOf(page);
        await openSeriesFromTheLibrary(page);
        const afterABack = placeAfterAPlainBack(
          await historyPlaceOf(page),
          library,
        );

        await tapLibrary(page);

        await expect.poll(() => pathOf(page)).toBe("/");
        await libraryShown(page);
        expect(await historyPlaceOf(page)).toEqual(afterABack);
      });

      test("does nothing once the switch in Settings › Advanced is off", async ({
        page,
      }) => {
        await page.goto("/settings/advanced");
        const choice = page.getByRole("switch", { name: english.tap_open_tab });
        await expect(choice).toBeChecked();
        await expect(choice).toHaveAccessibleDescription(
          english.tap_open_tab_on_note,
        );
        expect(await accessibilityViolations(page)).toEqual([]);

        await choice.tap();

        await expect(choice).toHaveAccessibleDescription(
          english.tap_open_tab_off_note,
        );
        expect(
          await page.evaluate((key) => localStorage.getItem(key), STORED_KEY),
        ).toBe("off");
        await openScrolledLibrary(page);
        const scrolled = await mainOf(page).evaluate((main) => main.scrollTop);

        const moves = await historyMovesDuring(page, () => tapLibrary(page));

        expect(moves).toEqual([]);
        expect(await mainOf(page).evaluate((main) => main.scrollTop)).toBe(
          scrolled,
        );
      });
    },
  );
}
