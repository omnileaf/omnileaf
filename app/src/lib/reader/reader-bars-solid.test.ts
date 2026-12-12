import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { solidReaderBars } from "#lib/accessibility/solid-reader-bars.svelte.ts";
import type { Platform, SystemContrast } from "#lib/ipc/bindings.ts";
import { contrastChoice } from "#lib/page/contrast-choice.svelte.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import ReaderHudHarness from "./ReaderHudHarness.svelte";
import todaysLooks from "./reader-bars-today.json";
import ReaderTopBarHarness from "./ReaderTopBarHarness.svelte";

type Theme = "light" | "dark";

interface Screen {
  readonly platform: Platform;
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

const ANDROID_PHONE: Screen = {
  platform: "android",
  name: "an Android phone",
  width: 400,
  height: 800,
};

const OTHER_SCREENS: readonly Screen[] = [
  { platform: "android", name: "an Android tablet", width: 800, height: 1280 },
  { platform: "ios", name: "an iPhone", width: 400, height: 800 },
  { platform: "ios", name: "an iPad", width: 820, height: 1180 },
  { platform: "windows", name: "Windows", width: 1280, height: 800 },
  { platform: "macos", name: "macOS", width: 1280, height: 800 },
  { platform: "linux", name: "Linux", width: 1280, height: 800 },
];

const THEMES: readonly Theme[] = ["light", "dark"];

const CONTRASTS: readonly SystemContrast[] = ["medium", "high"];

async function openBars(
  screen: Screen,
  theme: Theme,
): Promise<readonly HTMLElement[]> {
  document.body.replaceChildren();
  followCorePlatform(screen.platform);
  document.documentElement.dataset.theme = theme;
  await page.viewport(screen.width, screen.height);
  const top = await render(ReaderTopBarHarness, {
    platform: screen.platform,
  });
  const bottom = await render(ReaderHudHarness, {
    platform: screen.platform,
  });
  return [
    barIn(top.container, "main > div"),
    barIn(bottom.container, "main > div > div"),
  ];
}

function barIn(container: HTMLElement, selector: string): HTMLElement {
  const bar = container.querySelector(selector);
  if (!(bar instanceof HTMLElement)) {
    throw new Error("the reader drew no bar");
  }
  return bar;
}

const CLEAR = "rgba(0, 0, 0, 0)";

function hasOwnWords(element: Element): boolean {
  return [...element.childNodes].some(
    (node) =>
      node.nodeType === Node.TEXT_NODE &&
      (node.textContent ?? "").trim() !== "",
  );
}

function draws(element: Element, style: CSSStyleDeclaration): boolean {
  return (
    hasOwnWords(element) ||
    element instanceof SVGSVGElement ||
    style.backgroundColor !== CLEAR ||
    style.borderTopWidth !== "0px" ||
    style.backdropFilter !== "none" ||
    style.opacity !== "1"
  );
}

function drawnStyles(bar: HTMLElement): string[] {
  return [bar, ...bar.querySelectorAll("*")].flatMap((element, index) => {
    const style = getComputedStyle(element);
    if (!draws(element, style)) {
      return [];
    }
    return [
      [
        String(index),
        element.tagName.toLowerCase(),
        `color ${style.color}`,
        `fill ${style.backgroundColor}`,
        `line ${style.borderTopWidth} ${style.borderTopColor}`,
        `opacity ${style.opacity}`,
        `blur ${style.backdropFilter}`,
      ].join(" "),
    ];
  });
}

afterEach(() => {
  solidReaderBars.choose(false);
  contrastChoice.followSystem("standard");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

function todaysLook(name: string): readonly (readonly string[])[] {
  const look = (todaysLooks as Record<string, string[][] | undefined>)[name];
  if (look === undefined) {
    throw new Error(`no look was recorded for "${name}"`);
  }
  return look;
}

for (const theme of THEMES) {
  const solidName = `draws solid reader bars on an Android phone in ${theme} as before`;
  test(solidName, async () => {
    solidReaderBars.choose(true);
    const bars = await openBars(ANDROID_PHONE, theme);

    expect(bars.map(drawnStyles)).toEqual(todaysLook(solidName));
  });

  for (const contrast of CONTRASTS) {
    const contrastName = `draws solid reader bars on an Android phone at ${contrast} contrast in ${theme} as before`;
    test(contrastName, async () => {
      contrastChoice.followSystem(contrast);
      const bars = await openBars(ANDROID_PHONE, theme);

      expect(bars.map(drawnStyles)).toEqual(todaysLook(contrastName));
    });
  }

  for (const screen of OTHER_SCREENS) {
    const screenName = `draws the reader bars on ${screen.name} in ${theme} as before`;
    test(screenName, async () => {
      const bars = await openBars(screen, theme);

      expect(bars.map(drawnStyles)).toEqual(todaysLook(screenName));
    });
  }
}
