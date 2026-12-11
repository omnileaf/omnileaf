import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { solidReaderBars } from "#lib/accessibility/solid-reader-bars.svelte.ts";
import { contrastChoice } from "#lib/page/contrast-choice.svelte.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import {
  opaqueChannels,
  ratioOf,
} from "../../../tests/components/contrast-ratio";
import { resolvedColour } from "../../../tests/components/resolved-colour";

import ReaderHudHarness from "./ReaderHudHarness.svelte";
import ReaderTopBarHarness from "./ReaderTopBarHarness.svelte";

type Theme = "light" | "dark";

const PHONE = { width: 400, height: 800 };
const THEMES: readonly Theme[] = ["light", "dark"];
const PAGES = {
  white: "rgb(255, 255, 255)",
  grey: "rgb(128, 128, 128)",
  black: "rgb(0, 0, 0)",
} as const;
const TEXT_RATIO = 4.5;
const MARK_RATIO = 3;
const SEE_THROUGH_SHARE = 0.75;
const CLEAR = "rgba(0, 0, 0, 0)";

interface Ink {
  readonly element: Element;
  readonly isWords: boolean;
  readonly grounds: readonly string[];
}

async function openBars(theme: Theme): Promise<readonly HTMLElement[]> {
  document.body.replaceChildren();
  followCorePlatform("android");
  document.documentElement.dataset.theme = theme;
  await page.viewport(PHONE.width, PHONE.height);
  const top = await render(ReaderTopBarHarness, { platform: "android" });
  const bottom = await render(ReaderHudHarness, {
    platform: "android",
    canPlay: true,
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

function hasOwnWords(element: Element): boolean {
  return [...element.childNodes].some(
    (node) =>
      node.nodeType === Node.TEXT_NODE &&
      (node.textContent ?? "").trim() !== "",
  );
}

function isIcon(element: Element): boolean {
  return element instanceof SVGSVGElement || element.hasAttribute("data-icon");
}

function isShownWhole(element: Element, bar: HTMLElement): boolean {
  if (getComputedStyle(element).visibility !== "visible") {
    return false;
  }
  if (element.getClientRects().length === 0) {
    return false;
  }
  for (
    let current: Element | null = element;
    current !== null && current !== bar.parentElement;
    current = current.parentElement
  ) {
    if (getComputedStyle(current).opacity !== "1") {
      return false;
    }
  }
  return true;
}

function groundsUnder(element: Element, bar: HTMLElement): string[] {
  const grounds: string[] = [];
  for (
    let current = element.parentElement;
    current !== null && current !== bar.parentElement;
    current = current.parentElement
  ) {
    const fill = getComputedStyle(current).backgroundColor;
    if (fill !== CLEAR) {
      grounds.unshift(fill);
    }
  }
  return grounds;
}

function inksOf(bar: HTMLElement): Ink[] {
  return [...bar.querySelectorAll("*")]
    .filter(
      (element) =>
        (hasOwnWords(element) || isIcon(element)) &&
        isShownWhole(element, bar) &&
        !element.closest(".sr-only"),
    )
    .map((element) => ({
      element,
      isWords: hasOwnWords(element) && !isIcon(element),
      grounds: groundsUnder(element, bar),
    }));
}

function inkContrast(ink: Ink, pageColour: string): number {
  const ground = [pageColour, ...ink.grounds];
  const { color } = getComputedStyle(ink.element);
  return ratioOf(opaqueChannels([...ground, color]), opaqueChannels(ground));
}

function nameOf(element: Element): string {
  const words = element.textContent.trim();
  return `${element.tagName.toLowerCase()} "${words === "" ? (element.getAttribute("data-icon") ?? "icon") : words}"`;
}

function alphaOf(colour: string): number {
  const alpha = /\/\s*([\d.]+)\)$|rgba\(.*,\s*([\d.]+)\)$/.exec(colour);
  return alpha === null ? 1 : Number(alpha[1] ?? alpha[2]);
}

afterEach(() => {
  solidReaderBars.choose(false);
  contrastChoice.followSystem("standard");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

for (const theme of THEMES) {
  test(`lays the Android phone's reader bars over the page at three quarters of the bar colour in ${theme}`, async () => {
    const bars = await openBars(theme);
    const solid = resolvedColour(
      "--native-color-top-bar-scrolled",
      "backgroundColor",
    );

    for (const bar of bars) {
      const fill = getComputedStyle(bar).backgroundColor;

      expect(alphaOf(fill)).toBeCloseTo(SEE_THROUGH_SHARE, 2);
      expect(opaqueChannels([PAGES.white, fill])).toEqual(
        opaqueChannels([
          PAGES.white,
          `color-mix(in srgb, ${solid} 75%, transparent)`,
        ]),
      );
      expect(getComputedStyle(bar).backdropFilter).toBe("none");
    }
  });

  test(`draws every word and icon on the Android phone's see-through bars in the main text colour, never the muted one, in ${theme}`, async () => {
    const bars = await openBars(theme);
    const muted = resolvedColour("--secondary-text", "color");

    const mutedInks = bars
      .flatMap(inksOf)
      .filter(({ element }) => getComputedStyle(element).color === muted)
      .map(({ element }) => nameOf(element));

    expect(mutedInks).toEqual([]);
  });

  for (const [pageName, pageColour] of Object.entries(PAGES)) {
    test(`keeps every word at 4.5 to 1 and every icon at 3 to 1 on the Android phone's see-through bars over a ${pageName} page in ${theme}`, async () => {
      const bars = await openBars(theme);

      const faint = bars.flatMap(inksOf).flatMap((ink) => {
        const ratio = inkContrast(ink, pageColour);
        const floor = ink.isWords ? TEXT_RATIO : MARK_RATIO;
        return ratio < floor
          ? [`${nameOf(ink.element)} ${ratio.toFixed(2)}`]
          : [];
      });

      expect(faint).toEqual([]);
    });

    test(`keeps the slider's thumb and its filled track at 3 to 1 on the Android phone's see-through bar over a ${pageName} page in ${theme}`, async () => {
      const [, bottom] = await openBars(theme);
      const primary = resolvedColour(
        "--native-color-button-primary",
        "backgroundColor",
      );
      const marks = [...(bottom?.querySelectorAll("*") ?? [])].filter(
        (element) => getComputedStyle(element).backgroundColor === primary,
      );
      const ground = [
        pageColour,
        getComputedStyle(bottom as Element).backgroundColor,
      ];

      expect(marks.length).toBeGreaterThanOrEqual(2);
      for (const mark of marks) {
        expect(
          ratioOf(opaqueChannels([...ground, primary]), opaqueChannels(ground)),
          nameOf(mark),
        ).toBeGreaterThanOrEqual(MARK_RATIO);
      }
    });
  }
}

for (const contrast of ["medium", "high"] as const) {
  test(`keeps the Android phone's reader bars solid at ${contrast} contrast with solid bars off`, async () => {
    contrastChoice.followSystem(contrast);
    const bars = await openBars("light");
    const solid = resolvedColour(
      "--native-color-top-bar-scrolled",
      "backgroundColor",
    );

    expect(solidReaderBars.isChosen).toBe(false);
    for (const bar of bars) {
      expect(getComputedStyle(bar).backgroundColor).toBe(solid);
    }
  });
}

test("makes the Android phone's reader bars solid once solid bars are chosen", async () => {
  solidReaderBars.choose(true);
  const bars = await openBars("light");
  const solid = resolvedColour(
    "--native-color-top-bar-scrolled",
    "backgroundColor",
  );

  for (const bar of bars) {
    expect(getComputedStyle(bar).backgroundColor).toBe(solid);
  }
});
