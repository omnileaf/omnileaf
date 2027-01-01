import type { Page } from "@playwright/test";

import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  settle,
  test,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  openLongStrip,
  pressControl,
  tallStripBackend,
} from "./reader-book.ts";

test.use({ backend: tallStripBackend(DEFAULT_BACKEND) });

async function openStripSettings(page: Page): Promise<void> {
  await openLongStrip(page);
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
}

test.describe(
  "A long strip's Reading settings on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's rows");
    });

    test("offers every reading mode in a menu under its row", async ({
      page,
    }) => {
      await openStripSettings(page);
      const sheet = page.getByRole("dialog", { name: "Reading settings" });
      const mode = sheet.getByRole("combobox", { name: "Reading mode" });

      await expect(mode).toHaveText("Automatic (long strip)");
      await mode.tap();
      await page.getByRole("option", { name: "Long strip", exact: true }).tap();
      await expect(mode).toHaveText("Long strip");
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`has no accessibility violations with its mode menu open in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await openStripSettings(page);
        await page.getByRole("combobox", { name: "Reading mode" }).tap();
        const menu = page.getByRole("listbox", { name: "Reading mode" });
        await expect(menu).toBeVisible();
        await settle(menu);

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);
