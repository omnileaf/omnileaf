import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform, SeriesBook } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { book } from "./book-fixture.ts";
import ContinueLink from "./ContinueLink.svelte";
import { standInBook } from "./series-stand-ins.ts";

const LONG_NAMED: SeriesBook = {
  ...book(3),
  title: "Volume 3 · Letters from Across the Northern Sea",
  kind: "volume",
  numbers: { first: 3, last: 3 },
};

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

async function wordsOn(platform: Platform, shown: SeriesBook): Promise<string> {
  await page.viewport(390, 844);
  followCorePlatform(platform);
  await render(ContinueLink, { book: shown, onFind: () => undefined });
  return page.getByRole("link").element().textContent.trim();
}

for (const platform of ["android", "ios"] as const) {
  test(`starts the next book by its number on ${platform}`, async () => {
    expect(await wordsOn(platform, LONG_NAMED)).toBe("Start Volume 3");
  });
}

test.each([
  ["an upright", 820, 1180],
  ["a turned", 1180, 820],
] as const)(
  "draws Continue as a capsule on %s iPad",
  async (_, width, height) => {
    await page.viewport(width, height);
    followCorePlatform("ios");
    await render(ContinueLink, { book: LONG_NAMED, onFind: () => undefined });
    const link = page.getByRole("link").element();

    expect(
      Number.parseFloat(getComputedStyle(link).borderTopLeftRadius),
    ).toBeGreaterThanOrEqual(link.getBoundingClientRect().height / 2);
  },
);

test("starts the next book by its stand-in name in Screenshot mode on an Android phone", async () => {
  expect(await wordsOn("android", standInBook(LONG_NAMED))).toBe(
    `Start Book ${String(LONG_NAMED.position)}`,
  );
});
