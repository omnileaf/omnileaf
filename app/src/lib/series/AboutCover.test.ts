import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import type { ShownCover } from "#lib/library/series-look.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import AboutCover from "./AboutCover.svelte";

type Viewport = { readonly width: number; readonly height: number };

const PHONE: Viewport = { width: 390, height: 844 };
const TABLET: Viewport = { width: 820, height: 1180 };
const STAND_IN: ShownCover = { kind: "standIn" };

async function expectCoverNamed(
  name: string,
  platform: Platform,
  cover: ShownCover,
  viewport: Viewport = PHONE,
): Promise<void> {
  await page.viewport(viewport.width, viewport.height);
  followCorePlatform(platform);

  const screen = await render(AboutCover, {
    title: "Series 02",
    cover,
    coverUrl: () => "",
  });

  await expect.element(screen.getByRole("img")).toHaveAccessibleName(name);
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

test("says an Android phone's hero cover is a stand-in", async () => {
  await expectCoverNamed("Cover of Series 02, a stand-in", "android", STAND_IN);
});

test.each<[string, Platform, ShownCover, Viewport]>([
  ["a real cover on an Android phone", "android", { kind: "none" }, PHONE],
  ["a stand-in on an iPhone", "ios", STAND_IN, PHONE],
  ["a stand-in on an Android tablet", "android", STAND_IN, TABLET],
  ["a stand-in on an iPad", "ios", STAND_IN, TABLET],
])("names %s by its title alone", async (_, platform, cover, viewport) => {
  await expectCoverNamed("Cover of Series 02", platform, cover, viewport);
});
