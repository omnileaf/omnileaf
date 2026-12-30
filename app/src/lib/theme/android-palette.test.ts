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
  "#d0e8d7",
  "#2b4033",
];
const ON_TONAL: SchemeColours = [
  "#415749",
  "#adc5b4",
  "#415749",
  "#adc5b4",
  "#415749",
  "#adc5b4",
];
const ON_CHOSEN_MENU_ITEM: SchemeColours = [
  "#415749",
  "#adc5b4",
  "#1d2620",
  "#ffffff",
  "#000000",
  "#ffffff",
];
const ON_TONAL_HOVER: SchemeColours = [
  "#41574914",
  "#adc5b414",
  "#41574914",
  "#adc5b414",
  "#41574914",
  "#adc5b414",
];
const ON_TONAL_PRESSED: SchemeColours = [
  "#4157491a",
  "#adc5b41a",
  "#4157491a",
  "#adc5b41a",
  "#4157491a",
  "#adc5b41a",
];
const FIELD: SchemeColours = [
  "#dbe5dc",
  "#1f2822",
  "#dbe5dc",
  "#1f2822",
  "#dbe5dc",
  "#1f2822",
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
  "--muted": FIELD,
  "--color-danger-fill": ERROR,
  "--color-on-danger": ON_ERROR,
  "--native-color-focus-ring": SECONDARY,
  "--native-color-bar-badge": ERROR,
  "--native-color-on-bar-badge": ON_ERROR,
  "--native-color-accent-soft": TONAL,
  "--native-color-tab-pill": TONAL,
  "--native-color-on-tab-pill": ON_TONAL,
  "--native-color-button-secondary": TONAL,
  "--native-color-on-button-secondary": ON_TONAL,
  "--native-color-button-secondary-hover": ON_TONAL_HOVER,
  "--native-color-button-secondary-pressed": ON_TONAL_PRESSED,
  "--native-color-jump-current": TONAL,
  "--native-color-on-jump-current": ON_TONAL,
  "--native-color-menu-chosen": TONAL,
  "--native-color-on-menu-chosen": ON_CHOSEN_MENU_ITEM,
  "--native-color-cover-badge": TONAL,
  "--native-color-on-cover-badge": ON_TONAL,
  "--native-color-progress-rest": TONAL,
  "--native-color-progress-idle-track": TONAL,
  "--color-chip": FIELD,
  "--color-on-chip": ON_TONAL,
  "--color-empty-art": TONAL,
  "--native-color-switch-on": PRIMARY,
  "--native-color-switch-on-border": PRIMARY,
  "--native-color-switch-halo-on": [
    "#326a4d1f",
    "#78d99f1f",
    "#114c321f",
    "#a4d1b41f",
    "#002a181f",
    "#c2f0d21f",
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

const DANGER_TOKENS = [
  "--color-danger-fill",
  "--color-on-danger",
  "--color-danger-hover",
  "--color-danger-pressed",
] as const;

const OTHER_PLATFORMS_DANGER: readonly (readonly [
  Platform,
  Theme,
  readonly string[],
])[] = [
  [
    "ios",
    "light",
    [
      "oklch(0.577 0.245 27.325)",
      "oklch(0.985 0 0)",
      "oklab(0.5338 0.195896 0.101218)",
      "oklab(0.4906 0.17413 0.0899713)",
    ],
  ],
  [
    "ios",
    "dark",
    [
      "oklab(0.4224 0.106093 0.0433302)",
      "rgb(255, 255, 255)",
      "oklab(0.38016 0.0954834 0.0389972)",
      "oklab(0.33792 0.0848741 0.0346641)",
    ],
  ],
  [
    "macos",
    "dark",
    [
      "oklab(0.4804 0.106093 0.0433302)",
      "oklch(0.985 0 0)",
      "oklab(0.44686 0.0954834 0.0389972)",
      "oklab(0.41332 0.0848741 0.0346641)",
    ],
  ],
  [
    "windows",
    "dark",
    [
      "oklab(0.5304 0.105819 0.0425784)",
      "oklch(0.985 0 0)",
      "oklab(0.50436 0.0951688 0.0381326)",
      "oklab(0.47832 0.0845184 0.0336869)",
    ],
  ],
  [
    "linux",
    "dark",
    [
      "oklab(0.4816 0.105039 0.0421263)",
      "oklch(0.987 0.002 197.1)",
      "oklab(0.44824 0.0942714 0.0376127)",
      "oklab(0.41488 0.0835041 0.0330991)",
    ],
  ],
];

test.each(OTHER_PLATFORMS_DANGER)(
  "keeps %s's own danger fill and its states in %s",
  (platform, theme, expected) => {
    const colours = DANGER_TOKENS.map((token) =>
      colourOn(platform, theme, token),
    );

    expect(colours).toEqual(expected);
  },
);
