import type { Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const EARLIER_SEARCH = "Lighthouse Keeper Private";
const LIBRARY = sampleSeries(3);

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
  },
});

async function rememberASearch(page: Page, isOn: boolean): Promise<void> {
  await page.addInitScript(
    ({ text, mode }) => {
      window.localStorage.setItem(
        "omnileaf.recentSearches",
        JSON.stringify([{ text, atMs: Date.now() }]),
      );
      window.localStorage.setItem("omnileaf.screenshotMode", mode);
    },
    {
      text: EARLIER_SEARCH,
      mode: JSON.stringify({ activity: { kind: isOn ? "on" : "off" } }),
    },
  );
}

for (const isOn of [false, true]) {
  const state = isOn ? "on" : "off";

  test(`the search page ${isOn ? "hides" : "shows"} earlier searches with Screenshot mode ${state}`, async ({
    page,
  }) => {
    await rememberASearch(page, isOn);

    await page.goto("/search");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await expect(page.getByText(EARLIER_SEARCH)).toHaveCount(isOn ? 0 : 1);
  });

  test(`Quick open ${isOn ? "hides" : "shows"} earlier searches with Screenshot mode ${state}`, async ({
    page,
    platform,
  }) => {
    test.skip(platform === "ios", "Quick open opens from a keyboard");
    await rememberASearch(page, isOn);
    await page.goto("/");
    await expect(
      page.getByRole("list", { name: "Series" }).getByRole("listitem"),
    ).toHaveCount(LIBRARY.length);

    await page.keyboard.press(platform === "macos" ? "Meta+k" : "Control+k");
    const quickOpen = page.getByRole("dialog", { name: "Quick open" });
    await expect(quickOpen).toBeVisible();

    await expect(quickOpen.getByText(EARLIER_SEARCH)).toHaveCount(isOn ? 0 : 1);
  });
}
