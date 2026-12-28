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

const EXPRESSIVE_DURATIONS: Readonly<Record<string, string>> = {
  "fast-spatial": "383ms",
  spatial: "450ms",
  "slow-spatial": "600ms",
  effects: "233ms",
  "fast-effects": "150ms",
  "snackbar-in": "500ms",
  "snackbar-out": "200ms",
  "menu-close": "150ms",
  "surface-close": "150ms",
};

const EXPRESSIVE_EASES: Readonly<Record<string, string>> = {
  "fast-spatial":
    "linear(0, 0.02, 0.07, 0.15, 0.25 7.8%, 0.65 15.5%, 0.81, 0.93, 1.015, 1.07 29.9%, 1.09, 1.092 38.3%, 1.015 55.9%, 0.99 66.2%, 1)",
  spatial:
    "linear(0, 0.018, 0.06, 0.13, 0.2 9%, 0.53 18%, 0.692, 0.82, 0.9, 0.96, 0.99 45%, 1.012 54%, 1)",
  effects:
    "linear(0, 0.016 2%, 0.08 5%, 0.26, 0.45, 0.605, 0.726, 0.815 33%, 0.89, 0.935 47%, 0.972 58%, 0.996, 1)",
  "emphasized-decelerate": "cubic-bezier(0.05, 0.7, 0.1, 1)",
  "emphasized-accelerate": "cubic-bezier(0.3, 0, 0.8, 0.15)",
};

function drawnByName(
  kind: MotionKind,
  table: Readonly<Record<string, string>>,
): Record<string, string> {
  return Object.fromEntries(
    Object.keys(table).map((name) => [name, tokenDrawn(kind, name)]),
  );
}

function drawnLiterals(
  kind: MotionKind,
  table: Readonly<Record<string, string>>,
  stilled: boolean,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(table).map(([name, value]) => [
      name,
      drawnAs(kind, stilled ? "0ms" : value),
    ]),
  );
}

function expectExpressiveMotion(stilled: boolean): void {
  expect({
    durations: drawnByName("duration", EXPRESSIVE_DURATIONS),
    eases: drawnByName("ease", EXPRESSIVE_EASES),
  }).toEqual({
    durations: drawnLiterals("duration", EXPRESSIVE_DURATIONS, stilled),
    eases: drawnLiterals("ease", EXPRESSIVE_EASES, false),
  });
}

const REDUCED_FADE = "0.15s";

for (const platform of PLATFORMS) {
  test(`draws the Expressive durations and curves on ${platform}`, () => {
    followCorePlatform(platform);

    expectExpressiveMotion(false);
  });

  test(`stops the Expressive durations on ${platform} under the reduced motion media query`, async () => {
    followCorePlatform(platform);
    await reduceMotionInTheMediaQuery();

    expectExpressiveMotion(true);
  });

  test(`stops the Expressive durations on ${platform} once the system removes its animations`, () => {
    followCorePlatform(platform);
    document.documentElement.dataset.systemMotion = "removed";

    expectExpressiveMotion(true);
  });

  test(`fades over ${REDUCED_FADE} on ${platform} with no motion setting`, () => {
    followCorePlatform(platform);

    expect(tokenDrawn("duration", "fade-reduced")).toBe(REDUCED_FADE);
  });

  test(`keeps the reduced motion fade on ${platform} under the media query, while the ordinary fade stops`, async () => {
    followCorePlatform(platform);
    await reduceMotionInTheMediaQuery();

    expect({
      reduced: tokenDrawn("duration", "fade-reduced"),
      ordinary: tokenDrawn("duration", "fade"),
    }).toEqual({ reduced: REDUCED_FADE, ordinary: "0s" });
  });

  test(`keeps the reduced motion fade on ${platform} when the system keeps its animations`, async () => {
    followCorePlatform(platform);
    document.documentElement.dataset.systemMotion = "kept";
    await reduceMotionInTheMediaQuery();

    expect(tokenDrawn("duration", "fade-reduced")).toBe(REDUCED_FADE);
  });

  test(`stops the reduced motion fade on ${platform} once the system removes its animations`, () => {
    followCorePlatform(platform);
    document.documentElement.dataset.systemMotion = "removed";

    expect(tokenDrawn("duration", "fade-reduced")).toBe("0s");
  });
}

test("moves the morph at the fast spatial pace, the one value both names share", () => {
  followCorePlatform("android");

  expect(tokenDrawn("duration", "morph")).toBe(
    tokenDrawn("duration", "fast-spatial"),
  );
});

test("draws Android's sheets on the named emphasized curves", () => {
  followCorePlatform("android");

  expect({
    in: tokenDrawn("ease", "sheet-in"),
    out: tokenDrawn("ease", "sheet-out"),
  }).toEqual({
    in: tokenDrawn("ease", "emphasized-decelerate"),
    out: tokenDrawn("ease", "emphasized-accelerate"),
  });
});

test("reaches the new tokens through Tailwind's duration and ease classes", () => {
  followCorePlatform("android");
  const spring = document.createElement("div");
  spring.className = "duration-spatial ease-spatial";
  const fade = document.createElement("div");
  fade.className = "duration-fade-reduced ease-effects";
  document.body.append(spring, fade);

  expect({
    springDuration: getComputedStyle(spring).transitionDuration,
    springEase: getComputedStyle(spring).transitionTimingFunction,
    fadeDuration: getComputedStyle(fade).transitionDuration,
    fadeEase: getComputedStyle(fade).transitionTimingFunction,
  }).toEqual({
    springDuration: "0.45s",
    springEase: tokenDrawn("ease", "spatial"),
    fadeDuration: REDUCED_FADE,
    fadeEase: tokenDrawn("ease", "effects"),
  });
});

const TOKENED_ANIMATIONS: Readonly<Record<string, readonly string[]>> = {
  "animate-clock-rewind": ["0.3s", "ease-in-out", "0s"],
  "animate-needle-sway": ["0.3s", "ease-in-out", "0s"],
  "animate-pulse": ["2s", "cubic-bezier(0.4, 0, 0.6, 1)", "0s"],
  "animate-spin": ["1s", "linear", "0s"],
  "animate-indicator-turn": ["5s", "linear", "0s"],
  "animate-ready-draw": ["0.3s", "cubic-bezier(0.2, 0, 0, 1)", "0.3s"],
  "animate-ready-leaf": ["0.3s", "cubic-bezier(0.2, 0, 0, 1)", "0.6s"],
  "animate-ready-reveal": ["0.3s", "cubic-bezier(0.2, 0, 0, 1)", "0.3s"],
  "animate-ready-settle": ["0.3s", "cubic-bezier(0.2, 0, 0, 1)", "0.3s"],
};

function animationDrawn(className: string): readonly string[] {
  const element = document.createElement("div");
  element.className = className;
  document.body.append(element);
  const style = getComputedStyle(element);
  return [
    style.animationDuration,
    style.animationTimingFunction,
    style.animationDelay,
  ];
}

for (const platform of PLATFORMS) {
  test(`keeps the icon moves, the pulse, the spinners and the Ready delays at today's timing through tokens on ${platform}`, () => {
    followCorePlatform(platform);

    expect(
      Object.fromEntries(
        Object.keys(TOKENED_ANIMATIONS).map((name) => [
          name,
          animationDrawn(name),
        ]),
      ),
    ).toEqual(TOKENED_ANIMATIONS);
  });
}

test("staggers each Ready shelf by its own delay token", () => {
  followCorePlatform("android");
  const element = document.createElement("div");
  element.className = "animate-ready-settle";
  element.style.setProperty("--shelf-order", "2");
  document.body.append(element);

  expect(getComputedStyle(element).animationDelay).toBe("0.42s");
});
