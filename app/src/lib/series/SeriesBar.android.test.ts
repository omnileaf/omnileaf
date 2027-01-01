import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import SeriesBarHarness from "./SeriesBarHarness.svelte";

const PHONE = { width: 400, height: 800 } as const;
const UPRIGHT_TABLET = { width: 768, height: 1024 } as const;
const SIDEWAYS_TABLET = { width: 1280, height: 800 } as const;
const ANDROID_WINDOWS = [
  ["a phone", PHONE],
  ["an upright tablet", UPRIGHT_TABLET],
  ["a sideways tablet", SIDEWAYS_TABLET],
] as const;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function barOn(
  platform: Platform,
  isTitleUnderBar: boolean,
  viewport: { width: number; height: number } = PHONE,
) {
  await page.viewport(viewport.width, viewport.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await render(SeriesBarHarness, { isTitleUnderBar });
  const chips = [
    page.getByRole("link", { name: "Back to the library" }).element(),
    page.getByRole("button", { name: /^More/ }).element(),
  ];
  return chips.map((chip) => {
    const style = getComputedStyle(chip);
    const box = chip.getBoundingClientRect();
    return {
      size: [box.width, box.height],
      fill: style.backgroundColor,
      ink: style.color,
      glyph: chip.querySelector("svg") === null ? "font" : "svg",
    };
  });
}

test.each(ANDROID_WINDOWS)(
  "draws Android's series bar buttons as 40px tonal circles over the cover on %s",
  async (_, viewport) => {
    const [back, more] = await barOn("android", false, viewport);

    expect([back?.size, back?.fill, back?.ink]).toEqual([
      [40, 40],
      "rgb(208, 232, 215)",
      "rgb(65, 87, 73)",
    ]);
    expect([more?.size, more?.fill, more?.glyph]).toEqual([
      [40, 40],
      "rgb(208, 232, 215)",
      "font",
    ]);
  },
);

test("keeps Android's series bar buttons plain once the bar folds", async () => {
  const [back, more] = await barOn("android", true);

  expect([back?.fill, more?.fill]).toEqual([
    "rgba(0, 0, 0, 0)",
    "rgba(0, 0, 0, 0)",
  ]);
});

test("keeps an iPhone's series bar buttons as they were", async () => {
  const [back, more] = await barOn("ios", false);

  expect([back, more]).toEqual([
    {
      size: [44, 44],
      fill: "rgba(255, 255, 255, 0.7)",
      ink: "rgb(0, 0, 0)",
      glyph: "font",
    },
    {
      size: [44, 44],
      fill: "rgba(255, 255, 255, 0.7)",
      ink: "rgb(0, 0, 0)",
      glyph: "font",
    },
  ]);
});

test("opens an Android phone's series menu 4px under More, with muted 20px icons and no rules", async () => {
  await barOn("android", false);
  const more = page.getByRole("button", { name: /^More/ });
  await more.click();
  const menu = page.getByRole("menu").element();
  const chip = more.element().getBoundingClientRect();
  const box = menu.getBoundingClientRect();
  const icon = menu.querySelector("svg, [data-icon]");
  if (icon === null) {
    throw new Error("the menu draws no icon");
  }

  expect({
    below: box.top - chip.bottom,
    rules: menu.querySelectorAll("[role=separator]").length,
    icon: icon.getBoundingClientRect().width,
    ink: getComputedStyle(icon).color,
  }).toEqual({
    below: 4,
    rules: 0,
    icon: 20,
    ink: "rgb(88, 97, 90)",
  });
});

function moreLook(): { radius: string; fill: string; layer: string } {
  const style = getComputedStyle(
    page.getByRole("button", { name: /^More/ }).element(),
  );
  return {
    radius: style.borderTopLeftRadius,
    fill: style.backgroundColor,
    layer: style.backgroundImage,
  };
}

async function openMore(): Promise<void> {
  await page.getByRole("button", { name: /^More/ }).click();
  await expect.element(page.getByRole("menu")).toBeVisible();
}

const PRESSED_LOOKS = [
  ["over the cover", false, "rgb(208, 232, 215)", "rgba(65, 87, 73, 0.1)"],
  ["once the bar folds", true, "rgba(0, 0, 0, 0)", "rgba(88, 97, 90, 0.1)"],
] as const;

test.each(
  ANDROID_WINDOWS.flatMap(([name, viewport]) =>
    PRESSED_LOOKS.map(
      ([place, ...look]) => [name, place, viewport, ...look] as const,
    ),
  ),
)(
  "keeps More pressed while its menu is open on %s, %s",
  async (_, _place, viewport, isTitleUnderBar, fill, tint) => {
    await barOn("android", isTitleUnderBar, viewport);
    await openMore();

    await expect.poll(moreLook).toEqual({
      radius: "8px",
      fill,
      layer: `linear-gradient(${tint}, ${tint})`,
    });
  },
);

test("leaves More as it was while its menu is open on an iPhone", async () => {
  await barOn("ios", false);
  const closed = moreLook();
  await openMore();

  expect(moreLook()).toEqual(closed);
});
