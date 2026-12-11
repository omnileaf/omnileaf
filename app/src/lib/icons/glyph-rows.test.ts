import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";
import "../../../tests/components/icon-artwork.ts";

import type { Component } from "svelte";

import * as Lucide from "@lucide/svelte";
import * as LucideOriginals from "@lucide/svelte/icons";
import { followCorePlatform } from "#lib/page/platform.ts";

import type { GlyphRow } from "./glyph-row.ts";
import GlyphRowHarness from "./GlyphRowHarness.svelte";
import { ANDROID_GLYPHS } from "./lucide-on-android.ts";

const ROWS: readonly GlyphRow[] = ["line", "block", "button", "select"];

function isGlyph(value: unknown): value is Component<Lucide.LucideProps> {
  return typeof value === "function";
}

function glyphIn(
  module: Record<string, unknown>,
  name: string,
): Component<Lucide.LucideProps> {
  const found = module[name];
  if (!isGlyph(found)) throw new Error(`No glyph ${name}.`);
  return found;
}

async function wordsBox(
  glyph: Component<Lucide.LucideProps>,
  row: GlyphRow,
): Promise<{ box: DOMRect; isMaterial: boolean }> {
  const { container, unmount } = await render(GlyphRowHarness, { glyph, row });
  const words = container.querySelector("[data-words]");
  if (words === null) throw new Error("The row drew no words.");
  const range = document.createRange();
  range.selectNodeContents(words);
  const box = range.getBoundingClientRect();
  const isMaterial = container.querySelector("[data-lucide-size]") !== null;
  await unmount();
  return { box, isMaterial };
}

beforeEach(async () => {
  await page.viewport(390, 844);
  followCorePlatform("android");
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

for (const row of ROWS) {
  for (const name of Object.keys(ANDROID_GLYPHS)) {
    test(`keeps the words beside ${name} where Lucide's left them, in a ${row} row on an Android phone`, async () => {
      const material = await wordsBox(glyphIn(Lucide, name), row);
      const lucide = await wordsBox(glyphIn(LucideOriginals, name), row);

      expect(material.isMaterial).toBe(true);
      expect(lucide.isMaterial).toBe(false);
      expect(material.box.top).toBeCloseTo(lucide.box.top, 2);
      expect(material.box.left).toBeCloseTo(lucide.box.left, 2);
      expect(material.box.height).toBeCloseTo(lucide.box.height, 2);
    });
  }
}
