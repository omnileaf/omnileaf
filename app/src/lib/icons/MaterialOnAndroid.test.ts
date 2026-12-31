import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Component } from "svelte";

import * as Lucide from "@lucide/svelte";
import * as LucideOriginals from "@lucide/svelte/icons";
import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { drawnAs } from "../../../tests/components/icon-artwork.ts";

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

const TAB_GLYPH = "library";
const PHONE = { width: 390, height: 844 };
const TABLET = { width: 1024, height: 768 };
const PHONE_ON_ITS_SIDE = { width: 844, height: 390 };
const DESKTOP = { width: 1280, height: 800 };

const ANDROID_WINDOWS = [
  { held: "phone", viewport: PHONE },
  { held: "phone on its side", viewport: PHONE_ON_ITS_SIDE },
  { held: "tablet", viewport: TABLET },
] as const;

const LUCIDE_LOOKS: readonly LucideLook[] = [
  { name: "an iPhone", platform: "ios", viewport: PHONE },
  { name: "an iPad", platform: "ios", viewport: TABLET },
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
  for (const { held, viewport } of ANDROID_WINDOWS) {
    test(`draws ${lucideName} as Material Symbols' ${iconName} on an Android ${held}`, async () => {
      await page.viewport(viewport.width, viewport.height);
      followCorePlatform("android");
      const { container } = await render(glyph(lucideName), {
        "aria-hidden": "true",
      });

      expect(container.querySelector("svg")).toBeNull();
      expect(
        container.querySelector("[data-icon]")?.getAttribute("data-icon"),
      ).toBe(iconName);
    });
  }

  for (const look of LUCIDE_LOOKS) {
    if (iconName === TAB_GLYPH && look.name === "an iPhone") {
      continue;
    }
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

for (const name of ["Library", "LibraryBig"]) {
  test(`draws ${name} as the tab bar's outlined library on an iPhone`, async () => {
    followCorePlatform("ios");
    const { container } = await render(glyph(name), { size: 18 });

    const icon = container.querySelector(`[data-icon="${TAB_GLYPH}"]`);

    expect(icon === null ? "" : getComputedStyle(icon).inlineSize).toBe("18px");
    expect(icon?.hasAttribute("data-filled")).toBe(false);
    expect(container.querySelector("svg")).toBeNull();
  });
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

function androidGlyphIn(container: HTMLElement): Element {
  const icon = container.querySelector("[data-icon]");
  if (icon === null) throw new Error("No Android glyph was drawn.");
  return icon;
}

for (const [prop, value, given] of [
  ["title", "Bin", "a title"],
  ["aria-label", "Bin", "an aria-label"],
] as const) {
  test(`names an Android glyph given ${given} as an image, as Lucide's does`, async () => {
    followCorePlatform("android");
    const { container } = await render(glyph("Trash"), { [prop]: value });

    const icon = androidGlyphIn(container);

    expect(icon.getAttribute("role")).toBe("img");
    expect(icon.getAttribute(prop)).toBe(value);
    expect(icon.hasAttribute("aria-hidden")).toBe(false);
  });
}

test("leaves an Android glyph with any aria attribute out of hiding, as Lucide's does", async () => {
  followCorePlatform("android");
  const { container } = await render(glyph("Trash"), {
    "aria-describedby": "note",
  });

  const icon = androidGlyphIn(container);

  expect(icon.hasAttribute("aria-hidden")).toBe(false);
  expect(icon.getAttribute("aria-describedby")).toBe("note");
});

test("passes an Android glyph's style, tab stop and events on", async () => {
  followCorePlatform("android");
  const onclick = vi.fn();
  const { container } = await render(glyph("Trash"), {
    style: "opacity: 0.5;",
    tabindex: 0,
    onclick,
  });

  const icon = androidGlyphIn(container);
  icon.dispatchEvent(new MouseEvent("click", { bubbles: true }));

  expect(getComputedStyle(icon).opacity).toBe("0.5");
  expect(icon.getAttribute("tabindex")).toBe("0");
  expect(onclick).toHaveBeenCalledOnce();
});

for (const platform of ["android", "linux"] as const) {
  test(`watches no window width for a glyph on ${platform}`, async () => {
    followCorePlatform(platform);
    const watch = vi.spyOn(window, "matchMedia");

    await render(glyph("Search"), {});

    expect(watch).not.toHaveBeenCalled();
    watch.mockRestore();
  });
}

for (const look of [
  { name: "an Android phone", platform: "android" },
  { name: "Linux", platform: "linux" },
] as const) {
  test(`adds no line height round a glyph in a plain line on ${look.name}`, async () => {
    followCorePlatform(look.platform);
    const line = document.createElement("div");
    line.style.lineHeight = "40px";
    line.style.fontSize = "20px";
    document.body.append(line);
    await render(glyph("Search"), { target: line, props: { size: 16 } });

    expect(line.getBoundingClientRect().height).toBe(16);
    line.remove();
  });
}

test("keeps a caller's aria-hidden on an Android phone", async () => {
  followCorePlatform("android");
  const { container } = await render(glyph("Trash"), { "aria-hidden": "true" });

  const icon = androidGlyphIn(container);

  expect(icon.getAttribute("aria-hidden")).toBe("true");
  expect(icon.hasAttribute("role")).toBe(false);
});

test("hides an Android glyph given nothing, as Lucide's is", async () => {
  followCorePlatform("android");
  const { container } = await render(glyph("Trash"), {});

  expect(androidGlyphIn(container).getAttribute("aria-hidden")).toBe("true");
});

test("keeps a caller's aria-hidden beside a label on an Android phone", async () => {
  followCorePlatform("android");
  const { container } = await render(glyph("Trash"), {
    "aria-label": "Bin",
    "aria-hidden": "true",
  });

  const icon = androidGlyphIn(container);

  expect(icon.getAttribute("aria-hidden")).toBe("true");
  expect(icon.getAttribute("aria-label")).toBe("Bin");
});

async function maskInPressed(
  attributes: Record<string, string>,
): Promise<string> {
  const button = document.createElement("button");
  for (const [name, value] of Object.entries(attributes)) {
    button.setAttribute(name, value);
  }
  document.body.append(button);
  await render(glyph("Bookmark"), { target: button });
  const mask = getComputedStyle(androidGlyphIn(button)).maskImage;
  button.remove();
  return mask;
}

test("fills an Android phone's glyph in a pressed button, as the designs do", async () => {
  followCorePlatform("android");

  expect(await maskInPressed({ "aria-pressed": "true" })).toContain(
    drawnAs("material-symbols/bookmark-fill.svg"),
  );
});

test("leaves an Android phone's glyph in a pressed chip unfilled", async () => {
  followCorePlatform("android");

  expect(
    await maskInPressed({ "aria-pressed": "true", "data-toggle-root": "" }),
  ).toContain(drawnAs("material-symbols/bookmark.svg"));
});

test("fills an Android phone's glyph the caller fills", async () => {
  followCorePlatform("android");
  const { container } = await render(glyph("Bookmark"), {
    fill: "currentColor",
  });

  expect(getComputedStyle(androidGlyphIn(container)).maskImage).toContain(
    drawnAs("material-symbols/bookmark-fill.svg"),
  );
});
