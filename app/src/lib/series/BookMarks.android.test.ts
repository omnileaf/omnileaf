import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { book } from "./book-fixture.ts";
import BookMarks from "./BookMarks.svelte";

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function newBadgeOn(platform: Platform, width: number) {
  await page.viewport(width, 844);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await render(BookMarks, { book: { ...book(1), isNew: true } });
  const badge = page.getByText("New").element();
  const style = getComputedStyle(badge);
  return {
    height: badge.getBoundingClientRect().height,
    fill: style.backgroundColor,
    text: style.color,
    radius: style.borderTopLeftRadius,
    inline: style.paddingInlineStart,
  };
}

test("draws an Android phone's New badge 24px tall on the secondary container, as the designs' status badge", async () => {
  expect(await newBadgeOn("android", 390)).toEqual({
    height: 24,
    fill: "rgb(208, 232, 215)",
    text: "rgb(65, 87, 73)",
    radius: "8px",
    inline: "8px",
  });
});

const CHIP = {
  height: 20,
  fill: "oklch(0.97 0 0)",
  text: "oklch(0.205 0 0)",
  radius: "8px",
  inline: "8px",
};

test.each<[Platform, number, Awaited<ReturnType<typeof newBadgeOn>>]>([
  [
    "android",
    800,
    { ...CHIP, fill: "rgb(219, 229, 220)", text: "rgb(65, 87, 73)" },
  ],
  ["ios", 390, { ...CHIP, radius: "9999px" }],
  ["macos", 1280, CHIP],
  ["windows", 1280, CHIP],
])(
  "keeps the chip look for the New badge on %s at %ipx",
  async (platform, width, chip) => {
    expect(await newBadgeOn(platform, width)).toEqual(chip);
  },
);
