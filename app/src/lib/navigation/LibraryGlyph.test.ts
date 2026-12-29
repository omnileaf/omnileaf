import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import { followCorePlatform } from "#lib/page/platform.ts";

import LibraryGlyph from "./LibraryGlyph.svelte";

test("renders native Icon on Android", async () => {
  followCorePlatform("android");
  const screen = await render(LibraryGlyph, { size: 24 });

  const icon = screen.container.querySelector('[data-icon="library"]');
  expect(icon).not.toBeNull();
});

test("keeps its outline on an iPhone, whose tab bar alone draws the filled glyph", async () => {
  followCorePlatform("ios");
  await page.viewport(390, 844);
  const screen = await render(LibraryGlyph, { size: 24 });

  expect(screen.container.querySelector("[data-icon]")).toBeNull();
  expect(screen.container.querySelector("svg")).not.toBeNull();
});
