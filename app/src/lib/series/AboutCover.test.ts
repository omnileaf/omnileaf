import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import type { ShownCover } from "#lib/library/series-look.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import AboutCover from "./AboutCover.svelte";

const PHONE = { width: 390, height: 844 };
const STAND_IN: ShownCover = { kind: "standIn" };

async function coverNameOn(
  platform: Platform,
  cover: ShownCover,
): Promise<string | null> {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform(platform);
  const screen = await render(AboutCover, {
    title: "Series 02",
    cover,
    coverUrl: () => "",
  });
  return screen.getByRole("img").element().getAttribute("aria-label");
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

test("says an Android phone's hero cover is a stand-in", async () => {
  expect(await coverNameOn("android", STAND_IN)).toBe(
    "Cover of Series 02, a stand-in",
  );
});

test.each<[string, Platform, ShownCover]>([
  ["a real cover on an Android phone", "android", { kind: "none" }],
  ["a stand-in on an iPhone", "ios", STAND_IN],
])("names %s by its title alone", async (_, platform, cover) => {
  expect(await coverNameOn(platform, cover)).toBe("Cover of Series 02");
});
