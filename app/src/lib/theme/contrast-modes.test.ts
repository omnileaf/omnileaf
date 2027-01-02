import { afterEach, expect, test } from "vitest";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { type Contrast, followDisplayModes } from "#lib/page/display-modes.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

type Pair = readonly [ink: string, ground: string];

type Channels = readonly [red: number, green: number, blue: number];

interface ContrastCase {
  readonly platform: Platform;
  readonly contrast: Contrast | undefined;
  readonly text: readonly Pair[];
  readonly marks: readonly Pair[];
}

const TEXT_RATIO = 4.5;
const MARK_RATIO = 3;

const IOS_TEXT: readonly Pair[] = [
  ["on-button-plain", "card"],
  ["on-button-plain", "grouped-ground"],
  ["on-button-primary", "button-primary"],
  ["on-notice-action", "notice-action"],
  ["on-jump-current", "sheet-group"],
];

const ANDROID_TEXT: readonly Pair[] = [
  ["on-top-bar", "top-bar-scrolled"],
  ["on-tab", "tab-bar"],
  ["on-tab-current", "tab-bar"],
  ["on-tab-bar-current", "tab-bar"],
  ["on-tab-pill", "tab-pill"],
  ["on-jump-current", "jump-current"],
  ["on-menu", "menu"],
  ["on-menu-chosen", "menu-chosen"],
  ["on-notice", "notice"],
  ["on-notice-action", "notice"],
  ["on-button-primary", "button-primary"],
  ["on-button-secondary", "button-secondary"],
  ["on-button-plain", "card"],
  ["on-button-destructive", "card"],
  ["on-segment", "segment-fill"],
  ["on-segment-selected", "segment-selected"],
  ["on-bar-badge", "bar-badge"],
  ["--foreground", "--background"],
  ["--muted-foreground", "--background"],
  ["--muted-foreground", "--card"],
  ["--muted-foreground", "--muted"],
  ["--primary", "--background"],
  ["--primary-foreground", "--primary"],
  ["--accent-foreground", "--accent"],
  ["--destructive", "--background"],
  ["--destructive-foreground", "--destructive"],
  ["--color-on-danger", "--color-danger-fill"],
  ["--color-on-danger", "--color-danger-hover"],
  ["--color-on-danger", "--color-danger-pressed"],
  ["--color-on-chip", "--color-chip"],
  ["--text-color-accent", "--color-accent-soft"],
  ["--color-on-accent-soft", "--color-accent-soft"],
  ["--foreground", "--color-empty-art"],
  ["on-button-plain", "accent-soft"],
  ["on-cover-badge", "cover-badge"],
];

const ANDROID_MARKS: readonly Pair[] = [
  ["focus-ring", "card"],
  ["focus-ring", "sheet"],
  ["button-outline-edge", "card"],
  ["switch-off-border", "card"],
  ["switch-thumb", "switch-on"],
  ["--ring", "--background"],
  ["--control-edge", "--background"],
  ["--control-edge", "--card"],
  ["switch-on", "accent-soft"],
];

const ANDROID_RISING: readonly Pair[] = [
  ["on-bar-badge", "bar-badge"],
  ["on-button-primary", "button-primary"],
  ["switch-thumb", "switch-on"],
  ["--foreground", "--background"],
  ["--muted-foreground", "--background"],
  ["--muted-foreground", "--muted"],
  ["--primary", "--background"],
  ["--primary-foreground", "--primary"],
  ["--accent-foreground", "--accent"],
  ["--destructive", "--background"],
  ["--destructive-foreground", "--destructive"],
  ["--color-on-danger", "--color-danger-fill"],
  ["--ring", "--background"],
  ["--control-edge", "--background"],
  ["on-tab-pill", "tab-pill"],
  ["on-button-secondary", "button-secondary"],
  ["on-jump-current", "jump-current"],
  ["on-menu-chosen", "menu-chosen"],
  ["on-cover-badge", "cover-badge"],
  ["--color-on-chip", "--color-chip"],
  ["--text-color-accent", "--color-accent-soft"],
  ["--foreground", "--color-empty-art"],
  ["--color-on-danger", "--color-danger-pressed"],
];

const CASES: readonly ContrastCase[] = [
  {
    platform: "ios",
    contrast: "more",
    text: IOS_TEXT,
    marks: [
      ["focus-ring", "card"],
      ["focus-ring", "grouped-ground"],
    ],
  },
  {
    platform: "android",
    contrast: undefined,
    text: ANDROID_TEXT,
    marks: ANDROID_MARKS,
  },
  {
    platform: "android",
    contrast: "medium",
    text: ANDROID_TEXT,
    marks: ANDROID_MARKS,
  },
  {
    platform: "android",
    contrast: "high",
    text: ANDROID_TEXT,
    marks: ANDROID_MARKS,
  },
];

const RAISED_CONTRAST_CASES = CASES.filter(
  (contrastCase) => contrastCase.contrast !== undefined,
);

const THEMES = ["light", "dark"] as const;

const OPAQUE = 255;

function variableOf(token: string): string {
  return token.startsWith("--") ? token : `--native-color-${token}`;
}

function paint(tokens: readonly string[]): Uint8ClampedArray {
  const context = document.createElement("canvas").getContext("2d");
  if (context === null) {
    throw new Error("The test browser has no 2D canvas");
  }
  for (const token of tokens) {
    context.fillStyle = resolvedColour(variableOf(token), "color");
    context.fillRect(0, 0, 1, 1);
  }
  return context.getImageData(0, 0, 1, 1).data;
}

function channels(token: string): Channels {
  const [red = 0, green = 0, blue = 0, alpha] = paint([token]);
  if (alpha !== OPAQUE) {
    throw new Error(`${token} is not an opaque colour`);
  }
  return [red, green, blue];
}

function paintedChannels([ink, ground]: Pair): Channels {
  const [red = 0, green = 0, blue = 0] = paint([ground, ink]);
  return [red, green, blue];
}

function linear(channel: number): number {
  const fraction = channel / 255;
  return fraction <= 0.04045
    ? fraction / 12.92
    : ((fraction + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance([red, green, blue]: Channels): number {
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

function ratio(ink: Channels, ground: Channels): number {
  const luminances = [relativeLuminance(ink), relativeLuminance(ground)];
  return (Math.max(...luminances) + 0.05) / (Math.min(...luminances) + 0.05);
}

function contrastRatio([ink, ground]: Pair): number {
  return ratio(channels(ink), channels(ground));
}

function paintedRatio(pair: Pair): number {
  return ratio(paintedChannels(pair), channels(pair[1]));
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  followDisplayModes({ contrast: undefined, transparency: undefined });
});

for (const { platform, contrast, text, marks } of CASES) {
  for (const theme of THEMES) {
    test(`holds text at ${String(TEXT_RATIO)}:1 and marks at ${String(MARK_RATIO)}:1 on ${platform} in ${theme} with ${contrast ?? "standard"} contrast`, () => {
      followCorePlatform(platform);
      document.documentElement.dataset.theme = theme;

      followDisplayModes({ contrast, transparency: undefined });

      for (const pair of text) {
        expect(contrastRatio(pair), pair.join(" on ")).toBeGreaterThanOrEqual(
          TEXT_RATIO,
        );
      }
      for (const pair of marks) {
        expect(contrastRatio(pair), pair.join(" on ")).toBeGreaterThanOrEqual(
          MARK_RATIO,
        );
      }
    });
  }
}

for (const { platform, contrast, marks } of RAISED_CONTRAST_CASES) {
  const rings = marks.filter(([ink]) => ink === "focus-ring");
  for (const theme of THEMES) {
    test(`draws the focus ring at least as strongly on ${platform} in ${theme} with ${String(contrast)} contrast as without it`, () => {
      followCorePlatform(platform);
      document.documentElement.dataset.theme = theme;
      const withoutContrast = rings.map(paintedRatio);

      followDisplayModes({ contrast, transparency: undefined });

      rings.forEach((pair, index) => {
        expect(paintedRatio(pair), pair.join(" on ")).toBeGreaterThanOrEqual(
          withoutContrast[index] ?? Number.POSITIVE_INFINITY,
        );
      });
    });
  }
}

for (const { platform, contrast } of CASES) {
  for (const theme of THEMES) {
    test(`keeps the words of a chosen menu item readable while it is pressed on ${platform} in ${theme} with ${contrast ?? "standard"} contrast`, () => {
      followCorePlatform(platform);
      document.documentElement.dataset.theme = theme;
      followDisplayModes({ contrast, transparency: undefined });

      const [red = 0, green = 0, blue = 0] = paint([
        "--background",
        "menu",
        "menu-chosen",
        "row-pressed",
      ]);

      expect(
        ratio(channels("on-menu-chosen"), [red, green, blue]),
      ).toBeGreaterThanOrEqual(TEXT_RATIO);
    });
  }
}

const IOS_MUTED_GROUNDS: readonly (readonly string[])[] = [
  ["card"],
  ["grouped-ground"],
  ["grouped-sheet"],
  ["grouped-ground", "button-outline"],
  ["group", "button-secondary"],
];

function mutedRatios(): readonly number[] {
  return IOS_MUTED_GROUNDS.map((grounds) => {
    const [red = 0, green = 0, blue = 0] = paint(grounds);
    return ratio(channels("--secondary-text"), [red, green, blue]);
  });
}

for (const theme of THEMES) {
  test(`draws an iPhone's and iPad's grey words more strongly with higher contrast in ${theme}`, () => {
    followCorePlatform("ios");
    document.documentElement.dataset.theme = theme;
    const standard = mutedRatios();

    followDisplayModes({ contrast: "more", transparency: undefined });

    mutedRatios().forEach((raised, index) => {
      const grounds = IOS_MUTED_GROUNDS[index]?.join(" under ");
      expect(raised, grounds).toBeGreaterThan(
        standard[index] ?? Number.POSITIVE_INFINITY,
      );
      expect(raised, grounds).toBeGreaterThanOrEqual(TEXT_RATIO);
    });
  });
}

const RISING_STEPS = [
  [undefined, "medium"],
  ["medium", "high"],
] as const;

for (const [lower, higher] of RISING_STEPS) {
  for (const theme of THEMES) {
    test(`draws android's text and marks at least as strongly with ${higher} contrast as with ${lower ?? "standard"} in ${theme}`, () => {
      followCorePlatform("android");
      document.documentElement.dataset.theme = theme;
      followDisplayModes({ contrast: lower, transparency: undefined });
      const lowerRatios = ANDROID_RISING.map(contrastRatio);

      followDisplayModes({ contrast: higher, transparency: undefined });

      ANDROID_RISING.forEach((pair, index) => {
        expect(contrastRatio(pair), pair.join(" on ")).toBeGreaterThanOrEqual(
          lowerRatios[index] ?? Number.POSITIVE_INFINITY,
        );
      });
    });
  }
}
