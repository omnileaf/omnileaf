import type { Page } from "@playwright/test";

import type { MissingFolder, Platform } from "../../src/lib/ipc/bindings.ts";
import { expect, onPlatform, test, testOnlyInItsWebview } from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const MANY = 456;
const LIBRARY = sampleSeries(40);
const WINDOWS = {
  phone: { width: 412, height: 915 },
  wide: { width: 1280, height: 800 },
};

function missingFolder(at: number) {
  return {
    folder: {
      id: `5a4d1e00-0000-4000-8002-${String(at).padStart(12, "0")}`,
      kind: "linked",
      name: `Folder ${String(at)}`,
      location: `/media/Folder ${String(at)}`,
      isAvailable: false,
    },
    problem: { kind: "missing" },
    hiddenSeries: 3,
    isShownAnyway: false,
  } as MissingFolder;
}

function elementsIn(page: Page): Promise<number> {
  return page.evaluate(() => document.querySelectorAll("*").length);
}

for (const [platform, size] of [
  ["android", "phone"],
  ["android", "wide"],
  ["ios", "phone"],
  ["macos", "wide"],
  ["windows", "wide"],
] satisfies [Platform, keyof typeof WINDOWS][]) {
  test.describe(`with ${String(MANY)} folders missing on ${platform}, ${size}`, () => {
    testOnlyInItsWebview(platform);
    let missing: MissingFolder[] = [];
    test.use({
      viewport: WINDOWS[size],
      ...onPlatform(platform),
      backend: {
        ...onPlatform(platform).backend,
        librarySeries: pagedSeries(() => LIBRARY),
        librarySeriesCount: () => LIBRARY.length,
        missingLibraryFolders: () => missing,
        libraryHiddenSeriesCount: () => missing.length * 3,
      },
    });

    test("draws one notice, whose button opens Needs attention with every folder in reach", async ({
      page,
    }) => {
      const notices = page.locator("[data-folder-notice-id]");
      const covers = page.getByRole("list", { name: "Series" });
      missing = [missingFolder(1)];
      await page.goto("/");
      await expect(covers).toBeVisible();
      await expect(notices).toHaveCount(1);
      const withOne = await elementsIn(page);

      missing = Array.from({ length: MANY }, (_, at) => missingFolder(at + 1));
      await page.reload();
      await expect(covers).toBeVisible();
      await expect(notices).toHaveText(/456 folders need attention/u);

      expect(await elementsIn(page)).toBeLessThan(withOne + MANY);

      await notices.getByRole("button", { name: "See which" }).click();
      const rows = page.getByRole("dialog").getByRole("listitem");
      await expect(rows.first()).toContainText("Folder 1");
      expect(await rows.count()).toBeLessThan(MANY / 2);

      for (let drawn = await rows.count(); drawn < MANY;) {
        await rows.last().scrollIntoViewIfNeeded();
        await expect(rows).not.toHaveCount(drawn);
        drawn = await rows.count();
      }
      await expect(rows).toHaveCount(MANY);
    });
  });
}
