import { afterEach, expect, test } from "vitest";

import "../../app.css";

import { followWallpaperColours } from "#lib/appearance/wallpaper-colours.ts";
import type { WallpaperColours } from "#lib/ipc/bindings.ts";
import { type Contrast, followContrast } from "#lib/page/display-modes.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import {
  contrastRatio,
  opaqueChannels,
} from "../../../tests/components/contrast-ratio";
import { resolvedColour } from "../../../tests/components/resolved-colour";
import {
  BLUE_WALLPAPER,
  MUTED_WALLPAPER_BY_CONTRAST,
} from "../../../tests/sample-wallpaper";
import source from "./tokens.json";

type Pair = readonly [ink: string, ground: string];

const TEXT_RATIO = 4.5;
const MARK_RATIO = 3;
const THEMES = ["light", "dark"] as const;
const WALLPAPER_VALUE = /^android-(light|dark)-colours-wallpaper$/;
const WALLPAPER_ROLE = /--android-wallpaper-(light|dark)-[a-z-]+/g;

const TEXT: readonly Pair[] = [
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
  ["on-segment", "segment-fill"],
  ["on-segment-selected", "segment-selected"],
];

const CONTRAST_LEVELS: readonly {
  readonly level: keyof typeof MUTED_WALLPAPER_BY_CONTRAST;
  readonly contrast: Contrast | undefined;
}[] = [
  { level: "standard", contrast: undefined },
  { level: "medium", contrast: "medium" },
  { level: "high", contrast: "high" },
];

const SAMPLES = [
  { sample: "blue", contrast: undefined, wallpaper: BLUE_WALLPAPER },
  ...CONTRAST_LEVELS.map(({ level, contrast }) => ({
    sample: `muted at ${level} contrast`,
    contrast,
    wallpaper: MUTED_WALLPAPER_BY_CONTRAST[level],
  })),
].flatMap((sample) => THEMES.map((theme) => ({ ...sample, theme })));

const KIT_CONTROL_COLOURS = [
  "switch-thumb-pressed",
  "switch-thumb-pressed-off",
  "switch-halo",
  "switch-halo-on",
  "segment-pressed",
  "segment-selected-pressed",
  "on-icon-button-plain",
  "icon-button-plain-hover",
  "icon-button-plain-pressed",
  "control-disabled",
  "on-control-disabled",
] as const;

const WALLPAPER_KEYS = [
  "android-light-colours-wallpaper",
  "android-dark-colours-wallpaper",
] as const;

const MARKS: readonly Pair[] = [
  ["button-primary", "--background"],
  ["button-outline-edge", "card"],
  ["switch-off-border", "card"],
  ["secondary", "--color-dialog"],
];

async function showWallpaper(
  theme: (typeof THEMES)[number],
  wallpaper: WallpaperColours,
): Promise<void> {
  followCorePlatform("android");
  document.documentElement.dataset.theme = theme;
  await followWallpaperColours("android", "wallpaper", {
    wallpaperColours: () => Promise.resolve({ status: "ok", data: wallpaper }),
    accentColours: () => Promise.resolve(null),
  });
}

afterEach(async () => {
  await followWallpaperColours("android", "omnileaf");
  followContrast(undefined);
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

test.each(THEMES)(
  "draws the primary button in the wallpaper's primary in %s",
  async (theme) => {
    await showWallpaper(theme, BLUE_WALLPAPER);

    expect(resolvedColour("--native-color-button-primary", "color")).toBe(
      theme === "light" ? "rgb(65, 97, 137)" : "rgb(177, 200, 236)",
    );
  },
);

test.each(SAMPLES)(
  `holds text at ${String(TEXT_RATIO)}:1 and marks at ${String(MARK_RATIO)}:1 on the $sample wallpaper in $theme`,
  async ({ theme, contrast, wallpaper }) => {
    followContrast(contrast);
    await showWallpaper(theme, wallpaper);

    for (const [ink, ground] of TEXT) {
      expect(
        contrastRatio(ink, ground),
        `${ink} on ${ground}`,
      ).toBeGreaterThanOrEqual(TEXT_RATIO);
    }
    for (const [ink, ground] of MARKS) {
      expect(
        contrastRatio(ink, ground),
        `${ink} on ${ground}`,
      ).toBeGreaterThanOrEqual(MARK_RATIO);
    }
  },
);

const PAGE_ROLES = {
  "--background": "surface",
  "--foreground": "on-surface",
  "--muted-foreground": "on-surface-variant",
  "--card": "surface-container-low",
  "--glass": "surface-container",
  "--android-container-highest": "surface-container-highest",
  "--accent": "secondary-container",
  "--accent-foreground": "on-secondary-container",
  "--border": "outline-variant",
  "--input": "outline",
  "--native-color-grouped-ground": "surface",
  "--native-color-tile-check-fill": "surface",
  "--native-color-accent-soft": "secondary-container",
  "--native-color-focus-ring": "secondary",
} as const;

test.each(THEMES)(
  "draws the page, its surfaces and its text from the wallpaper in %s",
  async (theme) => {
    await showWallpaper(theme, BLUE_WALLPAPER);

    const drawn = Object.fromEntries(
      Object.keys(PAGE_ROLES).map((property) => [
        property,
        resolvedColour(property, "color"),
      ]),
    );

    expect(drawn).toEqual(
      Object.fromEntries(
        Object.entries(PAGE_ROLES).map(([property, role]) => [
          property,
          resolvedColour(`--android-wallpaper-${theme}-${role}`, "color"),
        ]),
      ),
    );
  },
);

test.each(THEMES)(
  "draws dialogs on the tone between the wallpaper's container and its highest container in %s",
  async (theme) => {
    await showWallpaper(theme, BLUE_WALLPAPER);

    expect(opaqueChannels([resolvedColour("--popover", "color")])).toEqual(
      theme === "light" ? [229, 232, 240] : [28, 32, 38],
    );
  },
);

const PAGE_TEXT: readonly Pair[] = [
  ["--foreground", "--background"],
  ["--muted-foreground", "--background"],
  ["--foreground", "--card"],
  ["--muted-foreground", "--card"],
  ["--foreground", "--glass"],
  ["--muted-foreground", "--glass"],
  ["--foreground", "--android-container-highest"],
  ["--muted-foreground", "--android-container-highest"],
  ["--foreground", "--popover"],
  ["--muted-foreground", "--popover"],
  ["--primary", "--card"],
  ["--primary", "--popover"],
  ["--accent-foreground", "--accent"],
  ["--primary", "--background"],
];

test.each(SAMPLES)(
  `holds the page's text at ${String(TEXT_RATIO)}:1 on its surfaces on the $sample wallpaper in $theme`,
  async ({ theme, contrast, wallpaper }) => {
    followContrast(contrast);
    await showWallpaper(theme, wallpaper);

    for (const [ink, ground] of PAGE_TEXT) {
      expect(
        contrastRatio(ink, ground),
        `${ink} on ${ground}`,
      ).toBeGreaterThanOrEqual(TEXT_RATIO);
    }
  },
);

test("takes each theme's wallpaper colours only from that theme", () => {
  const crossed = source.tokens.flatMap((token) =>
    Object.entries(token.value).flatMap(([key, value]) => {
      const theme = WALLPAPER_VALUE.exec(key)?.[1];
      const used = [...value.matchAll(WALLPAPER_ROLE)].map(([, used]) => used);
      return theme !== undefined && used.some((other) => other !== theme)
        ? [`${token.name} ${key}`]
        : [];
    }),
  );

  expect(crossed).toEqual([]);
});

test("gives every pressed and disabled kit control colour a wallpaper value in both themes", () => {
  const missing = KIT_CONTROL_COLOURS.flatMap((name) => {
    const token = source.tokens.find(
      (candidate) => candidate.kind === "color" && candidate.name === name,
    );
    return WALLPAPER_KEYS.filter(
      (key) => token === undefined || !Object.hasOwn(token.value, key),
    ).map((key) => `${name} ${key}`);
  });

  expect(missing).toEqual([]);
});

test.each(THEMES)(
  "draws a held switched-on switch's thumb from the wallpaper in %s",
  async (theme) => {
    await showWallpaper(theme, BLUE_WALLPAPER);

    const { primaryContainer } = BLUE_WALLPAPER[theme];
    expect(
      opaqueChannels([
        resolvedColour("--native-color-switch-thumb-pressed", "color"),
      ]),
    ).toEqual([
      primaryContainer >> 16,
      (primaryContainer >> 8) & 0xff,
      primaryContainer & 0xff,
    ]);
  },
);
