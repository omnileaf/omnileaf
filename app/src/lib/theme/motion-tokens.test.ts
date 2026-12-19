import { afterEach, expect, test } from "vitest";
import { cdp } from "vitest/browser";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

const PLATFORMS: readonly Platform[] = [
  "android",
  "ios",
  "linux",
  "macos",
  "windows",
];

type MotionKind = "duration" | "ease";

type PerPlatform = { readonly everywhere: string } & Partial<
  Record<Platform, string>
>;

const TODAYS_DURATIONS: Readonly<Record<string, PerPlatform>> = {
  fade: { everywhere: "150ms" },
  grow: { everywhere: "200ms" },
  move: { everywhere: "300ms" },
  slide: { everywhere: "350ms" },
  spin: { everywhere: "1s" },
  "spin-slow": { everywhere: "2s" },
  "indicator-cycle": { everywhere: "5s" },
  "indicator-cycle-slow": { everywhere: "10s" },
  band: { everywhere: "1.4s" },
  morph: { everywhere: "383ms" },
  "sheet-in": { everywhere: "350ms", android: "400ms" },
  "sheet-out": { everywhere: "350ms", android: "300ms" },
  tooltip: {
    everywhere: "350ms",
    android: "150ms",
    macos: "150ms",
    windows: "83ms",
  },
  flyout: {
    everywhere: "350ms",
    android: "500ms",
    macos: "150ms",
    windows: "167ms",
  },
  pane: { everywhere: "350ms", windows: "250ms" },
};

const GLASS = "cubic-bezier(0.32, 0.72, 0, 1)";

const TODAYS_EASES: Readonly<Record<string, PerPlatform>> = {
  out: { everywhere: "ease-out" },
  emphasized: { everywhere: "cubic-bezier(0.2, 0, 0, 1)" },
  glass: { everywhere: GLASS },
  indicator: { everywhere: "cubic-bezier(0.5, 0.2, 0, 0.8)" },
  "sheet-in": { everywhere: GLASS, android: "cubic-bezier(0.05, 0.7, 0.1, 1)" },
  "sheet-out": {
    everywhere: GLASS,
    android: "cubic-bezier(0.3, 0, 0.8, 0.15)",
  },
  tooltip: { everywhere: GLASS, windows: "linear" },
  flyout: {
    everywhere: GLASS,
    android: "cubic-bezier(0.2, 0, 0, 1)",
    windows: "cubic-bezier(0, 0, 0, 1)",
  },
  pane: { everywhere: GLASS, windows: "cubic-bezier(0, 0, 0, 1)" },
};

const TODAYS_STILLED_DURATIONS: ReadonlySet<string> = new Set([
  "fade",
  "move",
  "slide",
  "morph",
  "sheet-in",
  "sheet-out",
  "tooltip",
  "flyout",
  "pane",
]);

const PROPERTY = {
  duration: "transitionDuration",
  ease: "transitionTimingFunction",
} as const satisfies Record<MotionKind, keyof CSSStyleDeclaration>;

afterEach(async () => {
  delete document.documentElement.dataset.systemMotion;
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});

async function reduceMotionInTheMediaQuery(): Promise<void> {
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
}

function drawnAs(kind: MotionKind, value: string): string {
  const element = document.createElement("div");
  element.style[PROPERTY[kind]] = value;
  document.body.append(element);
  return getComputedStyle(element)[PROPERTY[kind]];
}

function tokenDrawn(kind: MotionKind, name: string): string {
  return drawnAs(kind, `var(--native-${kind}-${name})`);
}

function valueOn(platform: Platform, values: PerPlatform): string {
  return values[platform] ?? values.everywhere;
}

function drawnTokens(
  kind: MotionKind,
  table: Readonly<Record<string, PerPlatform>>,
): Record<string, string> {
  return Object.fromEntries(
    Object.keys(table).map((name) => [name, tokenDrawn(kind, name)]),
  );
}

function expectedTokens(
  kind: MotionKind,
  table: Readonly<Record<string, PerPlatform>>,
  platform: Platform,
  isStilled: (name: string) => boolean,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(table).map(([name, values]) => [
      name,
      drawnAs(kind, isStilled(name) ? "0ms" : valueOn(platform, values)),
    ]),
  );
}

function expectTodaysMotion(
  platform: Platform,
  isStilled: (name: string) => boolean,
): void {
  expect({
    durations: drawnTokens("duration", TODAYS_DURATIONS),
    eases: drawnTokens("ease", TODAYS_EASES),
  }).toEqual({
    durations: expectedTokens(
      "duration",
      TODAYS_DURATIONS,
      platform,
      isStilled,
    ),
    eases: expectedTokens("ease", TODAYS_EASES, platform, () => false),
  });
}

function isTodaysStilled(name: string): boolean {
  return TODAYS_STILLED_DURATIONS.has(name);
}

for (const platform of PLATFORMS) {
  test(`keeps every existing motion token at today's value on ${platform}`, () => {
    followCorePlatform(platform);

    expectTodaysMotion(platform, () => false);
  });

  test(`stops today's moving tokens on ${platform} under the reduced motion media query`, async () => {
    followCorePlatform(platform);
    await reduceMotionInTheMediaQuery();

    expectTodaysMotion(platform, isTodaysStilled);
  });

  test(`keeps every existing motion token on ${platform} when the system keeps its animations, though the media query asks for less`, async () => {
    followCorePlatform(platform);
    document.documentElement.dataset.systemMotion = "kept";
    await reduceMotionInTheMediaQuery();

    expectTodaysMotion(platform, () => false);
  });

  test(`stops today's moving tokens on ${platform} once the system removes its animations`, () => {
    followCorePlatform(platform);
    document.documentElement.dataset.systemMotion = "removed";

    expectTodaysMotion(platform, isTodaysStilled);
  });
}
