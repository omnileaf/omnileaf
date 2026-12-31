import { afterEach, expect, test } from "vitest";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

type Theme = "light" | "dark";

const LIGHT_FIELD_FILL =
  "color-mix(in oklch, oklch(0.925 0.005 214.3) 50%, transparent)";

function colourOn(platform: Platform, theme: Theme, token: string): string {
  followCorePlatform(platform);
  document.documentElement.dataset.theme = theme;
  return resolvedColour(token, "backgroundColor");
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

test("gives linux omnileaf green for the primary in both themes", () => {
  const greens = (["light", "dark"] as const).map((theme) => [
    colourOn("linux", theme, "--primary"),
    colourOn("linux", theme, "--ring"),
    colourOn("linux", theme, "--native-color-focus-ring"),
  ]);

  expect(greens).toEqual([
    Array<string>(3).fill("oklch(0.49 0.084 159.2)"),
    Array<string>(3).fill("oklch(0.78 0.101 156.6)"),
  ]);
});

test("draws linux's text and grounds in shadcn's mist greys", () => {
  const mist = (["light", "dark"] as const).map((theme) => [
    colourOn("linux", theme, "--background"),
    colourOn("linux", theme, "--foreground"),
    colourOn("linux", theme, "--muted-foreground"),
    colourOn("linux", theme, "--sidebar"),
  ]);

  expect(mist).toEqual([
    [
      "oklch(1 0 0)",
      "oklch(0.148 0.004 228.8)",
      "oklch(0.485 0.021 213.5)",
      "oklch(0.987 0.002 197.1)",
    ],
    [
      "oklch(0.148 0.004 228.8)",
      "oklch(0.987 0.002 197.1)",
      "oklch(0.723 0.014 214.4)",
      "oklch(0.218 0.008 223.9)",
    ],
  ]);
});

const LINUX_COLOURS = {
  "--input-border": ["oklch(0.64 0.014 214.4)", "oklch(0.52 0.014 214.4)"],
  "--input": ["oklch(0.925 0.005 214.3)", "oklch(1 0 0 / 15%)"],
  "--control-off": [
    "oklch(0.925 0.005 214.3)",
    "color-mix(in oklch, oklch(1 0 0 / 15%) 80%, transparent)",
  ],
  "--switch-off-track": [
    "oklch(0.64 0.014 214.4)",
    "color-mix(in oklch, oklch(1 0 0 / 15%) 80%, transparent)",
  ],
  "--segment-ring": ["oklch(0.635 0.014 214.4)", "oklch(0.56 0.014 214.4)"],
  "--card-ring": [
    "color-mix(in oklch, oklch(0.148 0.004 228.8) 5%, transparent)",
    "color-mix(in oklch, oklch(0.987 0.002 197.1) 10%, transparent)",
  ],
  "--tab-on": ["oklch(1 0 0)", "oklch(1 0 0 / 9%)"],
  "--destructive-soft": [
    "color-mix(in oklch, oklch(0.577 0.245 27.325) 10%, transparent)",
    "color-mix(in oklch, oklch(0.704 0.191 22.216) 20%, transparent)",
  ],
  "--destructive-soft-hover": [
    "color-mix(in oklch, oklch(0.577 0.245 27.325) 16%, transparent)",
    "color-mix(in oklch, oklch(0.704 0.191 22.216) 30%, transparent)",
  ],
  "--destructive-ink": [
    "oklch(0.505 0.213 27.518)",
    "oklch(0.808 0.114 19.571)",
  ],
} as const;

test.each(Object.entries(LINUX_COLOURS))(
  "gives linux's %s its value in both themes",
  (token, [light, dark]) => {
    expect([
      colourOn("linux", "light", token),
      colourOn("linux", "dark", token),
    ]).toEqual([
      resolvedColour(light, "backgroundColor"),
      resolvedColour(dark, "backgroundColor"),
    ]);
  },
);

const DRAWN_FROM = {
  "--color-field": "--input-border",
  "--color-check-off": "--input-border",
  "--control-edge": "--input-border",
  "--radio-edge-on": "--input-border",
  "--select-edge": "--input-border",
  "--button-outline-edge": "--input-border",
  "--input-group-edge": "--input-border",
  "--native-color-switch-off-border": "--input-border",
  "--native-color-switch-off": "--switch-off-track",
  "--native-color-segment-selected": "--tab-on",
  "--color-raised": "--tab-on",
  "--color-tab-chosen-edge": "--segment-ring",
  "--checkbox-off": "--control-off",
  "--select-fill": "--input-fill",
  "--input-group-fill": "--input-fill",
  "--color-danger-fill": "--destructive-soft",
  "--color-danger-hover": "--destructive-soft-hover",
  "--color-danger-pressed": "--destructive-soft-hover",
  "--color-on-danger": "--destructive-ink",
} as const;

test.each(Object.entries(DRAWN_FROM))(
  "draws linux's %s from %s",
  (token, source) => {
    for (const theme of ["light", "dark"] as const) {
      expect(colourOn("linux", theme, token)).toBe(
        colourOn("linux", theme, source),
      );
    }
  },
);

test("keeps the new colours inside a dark part of a light linux window", () => {
  followCorePlatform("linux");
  document.documentElement.dataset.theme = "light";
  const part = document.createElement("div");
  part.dataset.theme = "dark";
  part.className = "border border-field";
  document.body.append(part);

  const edge = getComputedStyle(part).borderBlockStartColor;
  part.remove();

  expect(edge).toBe("oklch(0.52 0.014 214.4)");
});

test("leaves the new colours out of every other platform", () => {
  for (const platform of ["android", "ios", "macos", "windows"] as const) {
    followCorePlatform(platform);
    const style = getComputedStyle(document.documentElement);
    for (const token of [
      ...Object.keys(LINUX_COLOURS).filter((name) => name !== "--input"),
    ]) {
      expect(style.getPropertyValue(token), `${platform} ${token}`).toBe("");
    }
  }
});

test("draws linux tooltips in the foreground colour, not green", () => {
  const tooltips = (["light", "dark"] as const).map((theme) => [
    colourOn("linux", theme, "--tooltip-surface"),
    colourOn("linux", theme, "--tooltip-foreground"),
    colourOn("linux", theme, "--tooltip-key-ink"),
  ]);

  expect(tooltips).toEqual([
    ["oklch(0.148 0.004 228.8)", "oklch(1 0 0)", "oklch(1 0 0)"],
    [
      "oklch(0.987 0.002 197.1)",
      "oklch(0.148 0.004 228.8)",
      "oklch(0.148 0.004 228.8)",
    ],
  ]);
});

test("fills linux's fields with half the input grey and leaves outline buttons clear in the dark", () => {
  const fills = (["light", "dark"] as const).map((theme) => [
    colourOn("linux", theme, "--input-fill"),
    colourOn("linux", theme, "--button-outline-fill"),
  ]);

  expect(fills).toEqual([
    [resolvedColour(LIGHT_FIELD_FILL, "backgroundColor"), "oklch(1 0 0)"],
    ["oklch(1 0 0 / 0.075)", "rgba(0, 0, 0, 0)"],
  ]);
});

test("leaves macos and windows on the neutral greys", () => {
  const neutrals = (["macos", "windows"] as const).map((platform) => [
    colourOn(platform, "light", "--foreground"),
    colourOn(platform, "dark", "--input"),
    colourOn(platform, "light", "--tooltip-key-ink"),
  ]);

  expect(neutrals).toEqual([
    ["oklch(0.145 0 0)", "oklch(1 0 0 / 0.15)", "oklch(0.5 0.005 286)"],
    ["oklch(0.145 0 0)", "oklch(1 0 0 / 0.15)", "rgba(0, 0, 0, 0.62)"],
  ]);
  expect(colourOn("macos", "light", "--primary")).toBe("oklch(0.205 0 0)");
});
