import type { Locator, Page } from "@playwright/test";

import type { TextZoomPercent } from "../../src/lib/ipc/bindings.ts";
import type { FakeChannel } from "./fake-backend.ts";
import { boxOf, DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(6);
const LARGE_TEXT_ZOOM = 130;
const DEFAULT_TEXT_ZOOM = 100;
const SETTINGS = ["Display", "Covers per row"] as const;

let systemFontScales: FakeChannel<TextZoomPercent> | undefined;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
    watchSystemFontScale: (channel) => {
      systemFontScales = channel;
      return null;
    },
  },
});

async function reportSystemFontScale(textZoom: TextZoomPercent): Promise<void> {
  await expect.poll(() => systemFontScales).toBeDefined();
  await systemFontScales?.send(textZoom);
}

async function openViewOptions(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "View options" }).click();
  const sheet = page.getByRole("dialog", { name: "View options" });
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

async function gapsUnderNames(sheet: Locator): Promise<number[]> {
  return Promise.all(
    SETTINGS.map(async (name) => {
      const group = await boxOf(sheet.getByRole("radiogroup", { name }));
      const label = await boxOf(sheet.getByText(name, { exact: true }));
      return group.y - (label.y + label.height);
    }),
  );
}

async function expectGroupsUnderNames(sheet: Locator): Promise<void> {
  await expect
    .poll(async () => Math.min(...(await gapsUnderNames(sheet))))
    .toBeGreaterThanOrEqual(0);
}

async function expectGroupsBesideNames(sheet: Locator): Promise<void> {
  await expect
    .poll(async () => Math.max(...(await gapsUnderNames(sheet))))
    .toBeLessThan(0);
}

test.describe("View options at Android's font size", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's font size");
    systemFontScales = undefined;
  });

  test("moves Display and Covers per row under their names when Android's font size is 130%", async ({
    page,
  }) => {
    await page.goto("/");
    await reportSystemFontScale(LARGE_TEXT_ZOOM);

    const sheet = await openViewOptions(page);

    await expectGroupsUnderNames(sheet);
  });

  test("keeps Display and Covers per row beside their names at Android's default font size", async ({
    page,
  }) => {
    await page.goto("/");
    await reportSystemFontScale(DEFAULT_TEXT_ZOOM);

    const sheet = await openViewOptions(page);

    await expectGroupsBesideNames(sheet);
  });

  test("moves the groups as Android's font size changes, keeping View options open", async ({
    page,
  }) => {
    await page.goto("/");
    await reportSystemFontScale(DEFAULT_TEXT_ZOOM);
    const sheet = await openViewOptions(page);
    await expectGroupsBesideNames(sheet);

    await reportSystemFontScale(LARGE_TEXT_ZOOM);
    await expectGroupsUnderNames(sheet);
    await reportSystemFontScale(DEFAULT_TEXT_ZOOM);

    await expectGroupsBesideNames(sheet);
    await expect(sheet).toBeVisible();
  });
});
