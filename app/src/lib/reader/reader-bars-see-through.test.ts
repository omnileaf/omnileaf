import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { solidReaderBars } from "#lib/accessibility/solid-reader-bars.svelte.ts";
import { followWallpaperColours } from "#lib/appearance/wallpaper-colours.ts";
import type { WallpaperColours } from "#lib/ipc/bindings.ts";
import { contrastChoice } from "#lib/page/contrast-choice.svelte.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import {
  opaqueChannels,
  ratioOf,
} from "../../../tests/components/contrast-ratio";
import { resolvedColour } from "../../../tests/components/resolved-colour";
import {
  BLUE_WALLPAPER,
  MUTED_WALLPAPER_BY_CONTRAST,
} from "../../../tests/sample-wallpaper";

import ReaderHudHarness from "./ReaderHudHarness.svelte";
import ReaderTopBarHarness from "./ReaderTopBarHarness.svelte";

type Theme = "light" | "dark";

interface Palette {
  readonly name: string;
  readonly wallpaper: WallpaperColours | undefined;
}

interface BarsState {
  readonly name: string;
  readonly showsPreviews: boolean;
}

type InkKind = "words" | "graphic";

interface Ink {
  readonly element: Element;
  readonly kind: InkKind;
  readonly what: string;
  readonly colour: string;
  readonly opacity: number;
  readonly grounds: readonly string[];
}

const PHONE = { width: 400, height: 800 };
const THEMES: readonly Theme[] = ["light", "dark"];
const PAGES = {
  white: "rgb(255, 255, 255)",
  grey: "rgb(128, 128, 128)",
  black: "rgb(0, 0, 0)",
} as const;
const PALETTES: readonly Palette[] = [
  { name: "Omnileaf's colours", wallpaper: undefined },
  { name: "a blue wallpaper's colours", wallpaper: BLUE_WALLPAPER },
  {
    name: "a muted wallpaper's colours",
    wallpaper: MUTED_WALLPAPER_BY_CONTRAST.standard,
  },
];
const STATES: readonly BarsState[] = [
  { name: "at rest", showsPreviews: false },
  { name: "with the page previews up", showsPreviews: true },
];
const RATIO_FLOOR = { words: 4.5, graphic: 3 } as const satisfies Record<
  InkKind,
  number
>;
const SEE_THROUGH_SHARE = 0.75;
const CLEAR = "rgba(0, 0, 0, 0)";
const DISABLED_CONTROL = "[aria-disabled='true'], :disabled";

async function openBars(
  theme: Theme,
  {
    palette = PALETTES[0],
    showsPreviews = false,
  }: { palette?: Palette | undefined; showsPreviews?: boolean } = {},
): Promise<readonly HTMLElement[]> {
  document.body.replaceChildren();
  followCorePlatform("android");
  document.documentElement.dataset.theme = theme;
  const wallpaper = palette?.wallpaper;
  if (wallpaper !== undefined) {
    await followWallpaperColours("android", "wallpaper", {
      wallpaperColours: () =>
        Promise.resolve({ status: "ok", data: wallpaper }),
      accentColours: () => Promise.resolve(null),
    });
  }
  await page.viewport(PHONE.width, PHONE.height);
  const top = await render(ReaderTopBarHarness, { platform: "android" });
  const bottom = await render(ReaderHudHarness, {
    platform: "android",
    canPlay: true,
    showsPreviews,
  });
  if (showsPreviews) {
    bottom.container
      .querySelector<HTMLInputElement>("input[type=range]")
      ?.focus();
    await expect
      .element(page.getByRole("list", { name: "Nearby pages" }))
      .toBeVisible();
  }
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

function opacityOf(element: Element, bar: HTMLElement): number {
  let opacity = 1;
  for (
    let current: Element | null = element;
    current !== null && current !== bar.parentElement;
    current = current.parentElement
  ) {
    opacity *= Number(getComputedStyle(current).opacity);
  }
  return opacity;
}

function isDrawn(element: Element, bar: HTMLElement): boolean {
  return (
    getComputedStyle(element).visibility === "visible" &&
    element.getClientRects().length > 0 &&
    element.closest(".sr-only") === null &&
    opacityOf(element, bar) > 0
  );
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

function drawnLine(width: string, style: string): boolean {
  return style !== "none" && Number.parseFloat(width) > 0;
}

function inksIn(
  element: Element,
): readonly { kind: InkKind; what: string; colour: string }[] {
  const style = getComputedStyle(element);
  const inks: { kind: InkKind; what: string; colour: string }[] = [];
  if (isIcon(element)) {
    inks.push({ kind: "graphic", what: "icon", colour: style.color });
  } else if (hasOwnWords(element)) {
    inks.push({ kind: "words", what: "words", colour: style.color });
  }
  if (drawnLine(style.outlineWidth, style.outlineStyle)) {
    inks.push({ kind: "graphic", what: "outline", colour: style.outlineColor });
  }
  if (drawnLine(style.borderTopWidth, style.borderTopStyle)) {
    inks.push({
      kind: "graphic",
      what: "border",
      colour: style.borderTopColor,
    });
  }
  return inks;
}

function drawnElements(bar: HTMLElement): Element[] {
  return [...bar.querySelectorAll("*")].filter((element) =>
    isDrawn(element, bar),
  );
}

function measuredInks(bar: HTMLElement): Ink[] {
  return drawnElements(bar)
    .filter((element) => element.closest(DISABLED_CONTROL) === null)
    .flatMap((element) =>
      inksIn(element).map((ink) => ({
        ...ink,
        element,
        opacity: opacityOf(element, bar),
        grounds: groundsUnder(element, bar),
      })),
    );
}

function inkContrast(ink: Ink, pageColour: string): number {
  const ground = [pageColour, ...ink.grounds];
  const drawn =
    ink.opacity === 1
      ? ink.colour
      : `color-mix(in srgb, ${ink.colour} ${String(ink.opacity * 100)}%, transparent)`;
  return ratioOf(opaqueChannels([...ground, drawn]), opaqueChannels(ground));
}

function nameOf(element: Element): string {
  const words = element.textContent.trim();
  return `${element.tagName.toLowerCase()} "${words === "" ? (element.getAttribute("data-icon") ?? element.getAttribute("aria-label") ?? "") : words}"`;
}

function alphaOf(colour: string): number {
  const alpha = /\/\s*([\d.]+)\)$|rgba\(.*,\s*([\d.]+)\)$/.exec(colour);
  return alpha === null ? 1 : Number(alpha[1] ?? alpha[2]);
}

afterEach(async () => {
  await followWallpaperColours("android", "omnileaf");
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
    const bars = await openBars(theme, { showsPreviews: true });
    const muted = resolvedColour("--secondary-text", "color");

    const mutedInks = bars
      .flatMap(measuredInks)
      .filter(({ what, colour }) => what !== "outline" && colour === muted)
      .map(({ element }) => nameOf(element));

    expect(mutedInks).toEqual([]);
  });

  test(`leaves only disabled controls out of the contrast floor on the Android phone's see-through bars in ${theme}`, async () => {
    const bars = await openBars(theme, { showsPreviews: true });

    const exempt = bars.flatMap(drawnElements).flatMap((element) => {
      const control = element.closest(DISABLED_CONTROL);
      return control === null || inksIn(element).length === 0 ? [] : [control];
    });

    expect(exempt.length).toBeGreaterThan(0);
    for (const control of new Set(exempt)) {
      expect(
        control.getAttribute("aria-disabled") === "true" ||
          control.matches(":disabled"),
        nameOf(control),
      ).toBe(true);
    }
  });

  for (const palette of PALETTES) {
    for (const state of STATES) {
      for (const [pageName, pageColour] of Object.entries(PAGES)) {
        test(`keeps every word at 4.5 to 1 and every graphic at 3 to 1 on the Android phone's see-through bars ${state.name} over a ${pageName} page in ${theme} with ${palette.name}`, async () => {
          const bars = await openBars(theme, {
            palette,
            showsPreviews: state.showsPreviews,
          });

          const faint = bars.flatMap(measuredInks).flatMap((ink) => {
            const ratio = inkContrast(ink, pageColour);
            return ratio < RATIO_FLOOR[ink.kind]
              ? [`${ink.what} of ${nameOf(ink.element)} ${ratio.toFixed(2)}`]
              : [];
          });

          expect(faint).toEqual([]);
        });

        test(`keeps the slider's thumb and its filled track at 3 to 1 on the Android phone's see-through bar ${state.name} over a ${pageName} page in ${theme} with ${palette.name}`, async () => {
          const [, bottom] = await openBars(theme, {
            palette,
            showsPreviews: state.showsPreviews,
          });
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
              ratioOf(
                opaqueChannels([...ground, primary]),
                opaqueChannels(ground),
              ),
              nameOf(mark),
            ).toBeGreaterThanOrEqual(RATIO_FLOOR.graphic);
          }
        });
      }
    }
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

test("draws the shown page's number in the previews in the accent once solid bars are chosen", async () => {
  solidReaderBars.choose(true);
  const [, bottom] = await openBars("light", { showsPreviews: true });
  const shown = bottom?.querySelector("li[aria-current='page']");

  expect(shown).toBeInstanceOf(HTMLElement);
  expect(getComputedStyle(shown as Element).color).toBe(
    resolvedColour("--native-color-button-primary", "color"),
  );
});
