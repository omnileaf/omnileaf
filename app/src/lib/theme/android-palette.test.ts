import { afterEach, expect, test } from "vitest";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { type Contrast, followContrast } from "#lib/page/display-modes.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

type Theme = "light" | "dark";

function colourOn(
  platform: Platform,
  theme: Theme,
  token: string,
  contrast?: Contrast,
): string {
  followCorePlatform(platform);
  document.documentElement.dataset.theme = theme;
  followContrast(contrast);
  return resolvedColour(token, "backgroundColor");
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  followContrast(undefined);
});

test("gives android the Material 3 green palette for window background in both themes", () => {
  const windows = (["light", "dark"] as const).map((theme) =>
    colourOn("android", theme, "--background"),
  );

  expect(windows).toEqual(["rgb(247, 250, 245)", "rgb(11, 15, 12)"]);
});

test("gives android the Material 3 text colour for foreground in both themes", () => {
  const foregrounds = (["light", "dark"] as const).map((theme) =>
    colourOn("android", theme, "--foreground"),
  );

  expect(foregrounds).toEqual(["rgb(44, 53, 46)", "rgb(222, 232, 223)"]);
});

test("gives android the Material 3 primary green in both themes", () => {
  const primaries = (["light", "dark"] as const).map((theme) =>
    colourOn("android", theme, "--primary"),
  );

  expect(primaries).toEqual(["rgb(50, 106, 77)", "rgb(120, 217, 159)"]);
});

test("gives android the Material 3 dialog container surface in both themes", () => {
  const surfaces = (["light", "dark"] as const).map((theme) =>
    colourOn("android", theme, "--dialog-surface"),
  );

  expect(surfaces).toEqual(["rgb(226, 234, 226)", "rgb(26, 33, 28)"]);
});

test("gives android the Material 3 separator colour for border in both themes", () => {
  const borders = (["light", "dark"] as const).map((theme) =>
    colourOn("android", theme, "--border"),
  );

  expect(borders).toEqual(["rgb(171, 180, 172)", "rgb(65, 74, 67)"]);
});

test("gives android the Material 3 outline colour in both themes", () => {
  const outlines = (["light", "dark"] as const).map((theme) =>
    colourOn("android", theme, "--control-edge"),
  );

  expect(outlines).toEqual(["rgb(115, 125, 117)", "rgb(110, 120, 112)"]);
});

test("gives android the Material 3 focus ring colour in both themes", () => {
  const rings = (["light", "dark"] as const).map((theme) =>
    colourOn("android", theme, "--native-color-focus-ring"),
  );

  expect(rings).toEqual(["rgb(78, 100, 86)", "rgb(180, 204, 187)"]);
});

test("gives android the Material 3 error red for destructive in both themes", () => {
  const errors = (["light", "dark"] as const).map((theme) =>
    colourOn("android", theme, "--destructive"),
  );

  expect(errors).toEqual(["rgb(168, 56, 54)", "rgb(250, 116, 111)"]);
});

test("increases android contrast under medium contrast mode in both themes", () => {
  const foregrounds = (["light", "dark"] as const).map((theme) =>
    colourOn("android", theme, "--foreground", "medium"),
  );
  const primaries = (["light", "dark"] as const).map((theme) =>
    colourOn("android", theme, "--primary", "medium"),
  );

  expect(foregrounds).toEqual(["rgb(29, 38, 32)", "rgb(255, 255, 255)"]);
  expect(primaries).toEqual(["rgb(17, 76, 50)", "rgb(164, 209, 180)"]);
});

test("maximises android contrast under high contrast mode in both themes", () => {
  const foregrounds = (["light", "dark"] as const).map((theme) =>
    colourOn("android", theme, "--foreground", "high"),
  );
  const primaries = (["light", "dark"] as const).map((theme) =>
    colourOn("android", theme, "--primary", "high"),
  );

  expect(foregrounds).toEqual(["rgb(0, 0, 0)", "rgb(255, 255, 255)"]);
  expect(primaries).toEqual(["rgb(0, 42, 24)", "rgb(194, 240, 210)"]);
});

type SchemeColours = readonly [
  light: string,
  dark: string,
  lightMedium: string,
  darkMedium: string,
  lightHigh: string,
  darkHigh: string,
];

const PRIMARY: SchemeColours = [
  "#326a4d",
  "#78d99f",
  "#114c32",
  "#a4d1b4",
  "#002a18",
  "#c2f0d2",
];
const ON_PRIMARY: SchemeColours = [
  "#e6ffed",
  "#1f4833",
  "#ace7c3",
  "#133e29",
  "#ace7c3",
  "#063320",
];
const TONAL: SchemeColours = [
  "#d0e8d7",
  "#2b4033",
  "#d0e8d7",
  "#2b4033",
  "#42574a",
  "#92a999",
];
const ON_TONAL: SchemeColours = [
  "#415749",
  "#adc5b4",
  "#415749",
  "#adc5b4",
  "#ffffff",
  "#000000",
];
const SECONDARY: SchemeColours = [
  "#4e6456",
  "#b4ccbb",
  "#33473b",
  "#b4ccbb",
  "#14281d",
  "#d3ebda",
];
const ERROR: SchemeColours = [
  "#a83836",
  "#fa746f",
  "#811b1d",
  "#ff9f99",
  "#510007",
  "#ffdedb",
];
const ON_ERROR: SchemeColours = [
  "#fff7f6",
  "#490006",
  "#ffceca",
  "#60000a",
  "#ffcfcb",
  "#60000a",
];

const SCHEME_ROLES: Readonly<Record<string, SchemeColours>> = {
  "--muted-foreground": [
    "#58615a",
    "#a4aea5",
    "#3c453e",
    "#b1bbb3",
    "#1d2620",
    "#dee8df",
  ],
  "--primary": PRIMARY,
  "--primary-foreground": ON_PRIMARY,
  "--accent": TONAL,
  "--accent-foreground": ON_TONAL,
  "--border": [
    "#abb4ac",
    "#414a43",
    "#737d75",
    "#6e7870",
    "#4b544e",
    "#9ca69e",
  ],
  "--control-edge": [
    "#737d75",
    "#6e7870",
    "#58615a",
    "#8c968e",
    "#3c453e",
    "#b1bbb3",
  ],
  "--ring": SECONDARY,
  "--destructive": ERROR,
  "--destructive-foreground": ON_ERROR,
  "--muted": ["#dbe5dc", "#1f2822", "#dbe5dc", "#1f2822", "#dbe5dc", "#1f2822"],
  "--color-danger-fill": ERROR,
  "--color-on-danger": ON_ERROR,
  "--native-color-focus-ring": SECONDARY,
  "--native-color-bar-badge": ERROR,
  "--native-color-on-bar-badge": ON_ERROR,
  "--native-color-accent-soft": TONAL,
  "--native-color-tab-pill": [
    "#d0e8d7",
    "#2b4033",
    "#647a6b",
    "#647a6b",
    "#42574a",
    "#92a999",
  ],
  "--native-color-switch-on": [
    "#326a4d",
    "#a4d1b4",
    "#114c32",
    "#a4d1b4",
    "#002a18",
    "#c2f0d2",
  ],
  "--native-color-on-button-primary": ON_PRIMARY,
  "--native-color-colours-omnileaf-primary": PRIMARY,
  "--native-color-colours-omnileaf-container": TONAL,
};

const SCHEME_MODES = [
  ["light", undefined],
  ["dark", undefined],
  ["light", "medium"],
  ["dark", "medium"],
  ["light", "high"],
  ["dark", "high"],
] as const;

test.each(Object.entries(SCHEME_ROLES))(
  "gives android's %s the Material 3 scheme's colour in each theme and contrast",
  (token, expected) => {
    const colours = SCHEME_MODES.map(([theme, contrast]) =>
      colourOn("android", theme, token, contrast),
    );

    expect(colours).toEqual(
      expected.map((colour) => resolvedColour(colour, "backgroundColor")),
    );
  },
);
