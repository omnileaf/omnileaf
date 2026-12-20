import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import type { CoverUrl } from "./cover-url";
import CoverImage from "./CoverImage.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const TILE = { width: 114, height: 171 };
const NO_COVER_URL: CoverUrl = () => {
  throw new Error("a stand-in asked for a cover");
};

interface StandIn {
  readonly fill: CSSStyleDeclaration;
  readonly icon: HTMLElement | null;
}

async function standInOn(
  platform: Platform,
  window: { readonly width: number; readonly height: number },
): Promise<StandIn> {
  await page.viewport(window.width, window.height);
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  const screen = await render(CoverImage, {
    cover: { kind: "standIn" },
    coverUrl: NO_COVER_URL,
  });
  const tile = screen.container;
  tile.style.position = "relative";
  tile.style.width = `${String(TILE.width)}px`;
  tile.style.height = `${String(TILE.height)}px`;
  const drawn = tile.firstElementChild;
  if (!(drawn instanceof HTMLElement)) {
    throw new Error("the stand-in drew nothing");
  }
  await expect.poll(() => drawn.getBoundingClientRect().width).toBe(TILE.width);
  return {
    fill: getComputedStyle(drawn),
    icon: drawn.querySelector<HTMLElement>("[data-icon]"),
  };
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test.each<[string, Platform, typeof PHONE]>([
  ["an iPhone", "ios", PHONE],
  ["an Android tablet", "android", TABLET],
  ["an iPad", "ios", TABLET],
  ["a desktop", "linux", TABLET],
])("keeps the striped stand-in on %s", async (_, platform, window) => {
  const { fill, icon } = await standInOn(platform, window);

  expect([
    fill.backgroundImage.includes("repeating-linear-gradient"),
    icon === null ? undefined : getComputedStyle(icon).display,
  ]).toEqual([true, "none"]);
});
