import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform, SeriesBook } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { book } from "./book-fixture.ts";
import ContinueLink from "./ContinueLink.svelte";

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

async function wordsOn(platform: Platform, isStandIn = false): Promise<string> {
  await page.viewport(390, 844);
  followCorePlatform(platform);
  await render(ContinueLink, {
    book: LONG_NAMED,
    isStandIn,
    onFind: () => undefined,
  });
  return page.getByRole("link").element().textContent.trim();
}

test("starts the next book by its short name on an Android phone", async () => {
  expect(await wordsOn("android")).toBe("Start Volume 3");
});

test("keeps the next book's full name on an iPhone", async () => {
  expect(await wordsOn("ios")).toBe(`Start ${LONG_NAMED.title}`);
});

test("starts the next book by its stand-in name in Screenshot mode on an Android phone", async () => {
  expect(await wordsOn("android", true)).toBe(
    `Start Book ${String(LONG_NAMED.position)}`,
  );
});
