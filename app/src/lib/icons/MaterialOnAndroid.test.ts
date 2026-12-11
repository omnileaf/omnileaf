import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Component } from "svelte";

import * as Lucide from "@lucide/svelte";
import * as LucideOriginals from "@lucide/svelte/icons";
import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { ANDROID_GLYPHS } from "./lucide-on-android.ts";

interface LucideLook {
  readonly name: string;
  readonly platform: Platform;
  readonly viewport: { readonly width: number; readonly height: number };
}

function isGlyph(value: unknown): value is Component<Lucide.LucideProps> {
  return typeof value === "function";
}

function glyphIn(
  module: Record<string, unknown>,
  name: string,
): Component<Lucide.LucideProps> {
  const found = module[name];
  if (!isGlyph(found)) throw new Error(`No glyph named ${name}.`);
  return found;
}

function glyph(name: string): Component<Lucide.LucideProps> {
  return glyphIn(Lucide, name);
}

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 1024, height: 768 };
const DESKTOP = { width: 1280, height: 800 };

const LUCIDE_LOOKS: readonly LucideLook[] = [
  { name: "an iPhone", platform: "ios", viewport: PHONE },
  { name: "an iPad", platform: "ios", viewport: TABLET },
  { name: "an Android tablet", platform: "android", viewport: TABLET },
  { name: "Linux", platform: "linux", viewport: DESKTOP },
  { name: "macOS", platform: "macos", viewport: DESKTOP },
  { name: "Windows", platform: "windows", viewport: DESKTOP },
];

beforeEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

for (const [lucideName, iconName] of Object.entries(ANDROID_GLYPHS)) {
  test(`draws ${lucideName} as Material Symbols' ${iconName} on an Android phone`, async () => {
    followCorePlatform("android");
    const { container } = await render(glyph(lucideName), {
      "aria-hidden": "true",
    });

    expect(container.querySelector("svg")).toBeNull();
    expect(
      container.querySelector("[data-icon]")?.getAttribute("data-icon"),
    ).toBe(iconName);
  });

  for (const look of LUCIDE_LOOKS) {
    test(`keeps Lucide's ${lucideName} on ${look.name}`, async () => {
      await page.viewport(look.viewport.width, look.viewport.height);
      followCorePlatform(look.platform);
      const drawn = await render(glyph(lucideName), { "aria-hidden": "true" });
      const original = await render(glyphIn(LucideOriginals, lucideName), {
        "aria-hidden": "true",
      });

      expect(drawn.container.querySelector("svg")?.outerHTML).toBe(
        original.container.querySelector("svg")?.outerHTML,
      );
    });
  }
}

test("draws an Android glyph at the size the caller asked for", async () => {
  followCorePlatform("android");
  const { container } = await render(glyph("Search"), { size: 18 });

  const icon = container.querySelector("[data-icon]");

  expect(icon === null ? "" : getComputedStyle(icon).inlineSize).toBe("18px");
});

test("lets a caller's size class win over the size, as Lucide's does", async () => {
  followCorePlatform("android");
  const { container } = await render(glyph("Search"), {
    size: 18,
    class: "block-native-icon inline-native-icon",
  });

  const icon = container.querySelector("[data-icon]");

  expect(icon === null ? "" : getComputedStyle(icon).inlineSize).toBe("24px");
});

test("draws an Android glyph at Lucide's size when the caller names none", async () => {
  followCorePlatform("android");
  const { container } = await render(glyph("Search"), {});

  const icon = container.querySelector("[data-icon]");

  expect(icon === null ? "" : getComputedStyle(icon).inlineSize).toBe("24px");
});

test("keeps a labelled glyph's name on Android", async () => {
  followCorePlatform("android");
  const { container } = await render(glyph("Trash"), {
    role: "img",
    "aria-label": "Bin",
  });

  const icon = container.querySelector("[data-icon]");

  expect(icon?.getAttribute("role")).toBe("img");
  expect(icon?.getAttribute("aria-label")).toBe("Bin");
  expect(icon?.hasAttribute("aria-hidden")).toBe(false);
});

test("keeps the caller's mirroring class on Android", async () => {
  followCorePlatform("android");
  const { container } = await render(glyph("Search"), {
    class: "rtl:-scale-x-100",
  });

  expect(container.querySelector("[data-icon]")?.classList).toContain(
    "rtl:-scale-x-100",
  );
});
