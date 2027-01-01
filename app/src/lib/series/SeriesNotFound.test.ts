import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import SeriesNotFound from "./SeriesNotFound.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const TITLE = "This series isn’t in your library";
const ELSEWHERE: readonly (readonly [Platform, typeof PHONE])[] = [
  ["ios", TABLET],
  ["android", PHONE],
  ["macos", PHONE],
  ["windows", PHONE],
  ["linux", PHONE],
];

async function showOn(platform: Platform, size: typeof PHONE): Promise<void> {
  followCorePlatform(platform);
  await page.viewport(size.width, size.height);
  await render(SeriesNotFound, { platform });
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

test("leads an iPhone back to the library, as its other empty pages do", async () => {
  await showOn("ios", PHONE);

  const region = page.getByRole("region", { name: TITLE });
  await expect
    .element(region.getByRole("heading", { level: 1, name: TITLE }))
    .toBeVisible();
  await expect
    .element(region.getByRole("link", { name: "Back to the library" }))
    .toHaveAttribute("href", "/");
});

test("lets the heading take the focus a new page gives it", async () => {
  await showOn("ios", PHONE);

  await expect
    .element(page.getByRole("heading", { level: 1, name: TITLE }))
    .toHaveAttribute("tabindex", "-1");
});

test.each(ELSEWHERE)(
  "keeps its words alone on %s at %o",
  async (platform, size) => {
    await showOn(platform, size);

    await expect
      .element(page.getByRole("heading", { level: 1, name: TITLE }))
      .toBeVisible();
    await expect.element(page.getByRole("link")).not.toBeInTheDocument();
  },
);
