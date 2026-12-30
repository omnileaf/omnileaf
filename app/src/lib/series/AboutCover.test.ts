import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import type { ShownCover } from "#lib/library/series-look.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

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
  delete document.documentElement.dataset.theme;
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

async function emptyCoverOn(
  platform: Platform,
  viewport: Viewport,
): Promise<{ cover: HTMLElement; icon: Element }> {
  await page.viewport(viewport.width, viewport.height);
  followCorePlatform(platform);
  const screen = await render(AboutCover, {
    title: "Series 02",
    cover: { kind: "none" },
    coverUrl: () => "",
  });
  const cover = screen.getByRole("img").element();
  const icon = cover.querySelector("[data-icon], svg");
  if (!(cover instanceof HTMLElement) || icon === null) {
    throw new Error("the empty cover drew no icon");
  }
  return { cover, icon };
}

test.each(["light", "dark"])(
  "draws an iPhone series without books as a grey plate with a 34px book in %s",
  async (theme) => {
    document.documentElement.dataset.theme = theme;

    const { cover, icon } = await emptyCoverOn("ios", PHONE);

    expect(getComputedStyle(cover).backgroundColor).toBe(
      resolvedColour("--native-color-button-secondary", "backgroundColor"),
    );
    expect(icon).toHaveAttribute("data-icon", "book");
    expect(icon.getBoundingClientRect().width).toBe(34);
    expect(icon.getBoundingClientRect().height).toBe(34);
  },
);

test.each<[string, Platform, Viewport]>([
  ["an iPad", "ios", TABLET],
  ["an Android phone", "android", PHONE],
  ["Linux", "linux", { width: 1280, height: 800 }],
])(
  "keeps the chip's tone under an empty cover on %s",
  async (_, os, viewport) => {
    const { cover } = await emptyCoverOn(os, viewport);

    expect(getComputedStyle(cover).backgroundColor).toBe(
      resolvedColour("--color-chip", "backgroundColor"),
    );
  },
);
