import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import {
  forgetMotionStates,
  holdStill,
  reduceMotionInTheMediaQuery,
} from "../../../../../tests/components/motion-states";
import { resolvedColour } from "../../../../../tests/components/resolved-colour";

import { followCorePlatform } from "#lib/page/platform.ts";

import Spinner from "./spinner.svelte";

test("names what it waits on in text only a screen reader reads", async () => {
  const screen = await render(Spinner, { size: 20, label: "Loading page 3" });

  const label = screen.getByText("Loading page 3");

  await expect.element(label).toBeInTheDocument();
  await expect.element(label).toHaveClass("sr-only");
});

test("turns an icon kept from screen readers", async () => {
  const screen = await render(Spinner, { size: 20 });

  const icon = screen.getByRole("img", { includeHidden: true });

  await expect.element(icon).toHaveAttribute("aria-hidden", "true");
  await expect.element(icon).toHaveClass("motion-safe:animate-spin");
});

const MOTION_CASES = [
  { system: "kept", loading: "on", turn: 1000 },
  { system: "kept", loading: "off", turn: 2000 },
  { system: "removed", loading: "on", turn: undefined },
  { system: "removed", loading: "off", turn: undefined },
] as const;

for (const { system, loading, turn } of MOTION_CASES) {
  test(`with the system's animations ${system} and Loading ${loading}, ${turn === undefined ? "stands still" : `turns once every ${String(turn)} ms`}`, async () => {
    const root = document.documentElement;
    root.dataset.systemMotion = system;
    if (loading === "off") {
      root.dataset.still = "loading";
    }
    try {
      const screen = await render(Spinner, { size: 20 });

      const icon = screen.getByRole("img", { includeHidden: true }).element();
      const turns = icon
        .getAnimations()
        .filter((animation) => animation instanceof CSSAnimation)
        .map((animation) => ({
          name: animation.animationName,
          turn: animation.effect?.getComputedTiming().duration,
        }));

      expect(turns).toEqual(turn === undefined ? [] : [{ name: "spin", turn }]);
    } finally {
      delete root.dataset.systemMotion;
      delete root.dataset.still;
    }
  });
}

const ARC_SHARE = 28;
const TRACK_GAP = 6;
const RING = 1.6;

function androidPhone(theme: "light" | "dark" = "light"): void {
  document.documentElement.dataset.theme = theme;
  followCorePlatform("android");
}

function partsOf(container: HTMLElement) {
  const drawing = container.querySelector("[data-slot=spinner]");
  const arc = drawing?.querySelector("[data-part=arc]");
  const track = drawing?.querySelector("[data-part=track]");
  if (!(drawing instanceof SVGSVGElement) || !(arc instanceof SVGElement)) {
    throw new Error("the spinner drew no arc");
  }
  return { drawing, arc, track: track instanceof SVGElement ? track : null };
}

function strokeOf(part: SVGElement) {
  const style = getComputedStyle(part);
  return {
    colour: style.stroke,
    opacity: style.strokeOpacity,
    width: style.strokeWidth,
    dashes: style.strokeDasharray,
  };
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

test.each(["light", "dark"] as const)(
  "draws Material's circular indicator on an Android phone, %s: a short accent arc on a 1.6px ring, with no track",
  async (theme) => {
    await page.viewport(390, 800);
    androidPhone(theme);
    const screen = await render(Spinner, { size: 16 });

    const { drawing, arc, track } = partsOf(screen.container);

    expect({
      box: [
        drawing.getBoundingClientRect().width,
        drawing.getBoundingClientRect().height,
      ],
      arc: strokeOf(arc),
      track,
    }).toEqual({
      box: [16, 16],
      arc: {
        colour: resolvedColour("--color-native-progress-fill", "color"),
        opacity: "1",
        width: `${String(RING)}px`,
        dashes: `${String(ARC_SHARE)}px, ${String(100 - ARC_SHARE)}px`,
      },
      track: null,
    });
  },
);

test("draws the arc in the text's colour over a faint track inside a button on an Android phone", async () => {
  await page.viewport(390, 800);
  androidPhone();
  const screen = await render(Spinner, {
    size: 18,
    inButton: true,
    class: "text-on-accent",
  });

  const { arc, track } = partsOf(screen.container);
  const ink = resolvedColour("--color-on-accent", "color");

  expect({
    arc: strokeOf(arc).colour,
    track: track === null ? null : strokeOf(track),
  }).toEqual({
    arc: ink,
    track: {
      colour: ink,
      opacity: "0.24",
      width: `${String(RING)}px`,
      dashes: `${String(100 - ARC_SHARE - 2 * TRACK_GAP)}px, ${String(ARC_SHARE + 2 * TRACK_GAP)}px`,
    },
  });
});

test("keeps the colour its caller gives it on an Android phone", async () => {
  await page.viewport(390, 800);
  androidPhone();
  const screen = await render(Spinner, {
    size: 20,
    class: "text-accent android:text-android-inverse-primary",
  });

  expect(strokeOf(partsOf(screen.container).arc).colour).toBe(
    resolvedColour("--color-android-inverse-primary", "color"),
  );
});

test.each<[string, "android" | "ios" | "windows", number]>([
  ["an Android tablet", "android", 900],
  ["an iPad", "ios", 1024],
  ["Windows", "windows", 1280],
])("keeps its ring, with no arc, on %s", async (_, platform, width) => {
  await page.viewport(width, 800);
  followCorePlatform(platform);
  const screen = await render(Spinner, { size: 16 });

  const drawing = screen.container.querySelector("[data-slot=spinner]");

  expect({
    drawn: drawing !== null,
    arc: drawing?.querySelector("[data-part=arc]") ?? null,
  }).toEqual({ drawn: true, arc: null });
});

for (const { system, loading, turn } of MOTION_CASES) {
  test(`on an Android phone with the system's animations ${system} and Loading ${loading}, ${turn === undefined ? "stands still" : `turns once every ${String(turn)} ms`}`, async () => {
    await page.viewport(390, 800);
    androidPhone();
    const root = document.documentElement;
    root.dataset.systemMotion = system;
    if (loading === "off") {
      root.dataset.still = "loading";
    }
    try {
      const screen = await render(Spinner, { size: 16 });

      const turns = partsOf(screen.container)
        .drawing.getAnimations()
        .filter((animation) => animation instanceof CSSAnimation)
        .map((animation) => ({
          name: animation.animationName,
          turn: animation.effect?.getComputedTiming().duration,
        }));

      expect(turns).toEqual(turn === undefined ? [] : [{ name: "spin", turn }]);
    } finally {
      delete root.dataset.systemMotion;
      delete root.dataset.still;
    }
  });
}

for (const loading of ["on", "off"] as const) {
  test(`keeps an Android phone's spinner turning at half speed under reduced motion with Loading ${loading}`, async () => {
    await reduceMotionInTheMediaQuery();
    androidPhone();
    if (loading === "off") {
      holdStill("loading");
    }
    try {
      const screen = await render(Spinner, { size: 20 });

      const turns = partsOf(screen.container)
        .drawing.getAnimations()
        .filter((animation) => animation instanceof CSSAnimation)
        .map((animation) => animation.effect?.getComputedTiming().duration);

      expect(turns).toEqual([2000]);
    } finally {
      await forgetMotionStates();
    }
  });
}

test("draws an iPhone's activity indicator, muted outside a button", async () => {
  await page.viewport(390, 800);
  followCorePlatform("ios");
  const alone = await render(Spinner, { size: 20 });
  const inButton = await render(Spinner, { size: 17, inButton: true });
  const [indicator, inside] = [alone, inButton].map(({ container }) =>
    container.querySelector("[data-slot=activity-indicator]"),
  );
  if (indicator === null || indicator === undefined) {
    throw new Error("the spinner drew no activity indicator");
  }

  expect(indicator.getBoundingClientRect().width).toBe(20);
  expect(getComputedStyle(indicator).color).toBe(
    resolvedColour("--color-native-secondary", "color"),
  );
  expect(inside === null ? "" : inside?.getAttribute("class")).not.toContain(
    "text-native-secondary",
  );
});

test("stands a spinner still on other platforms under reduced motion", async () => {
  await reduceMotionInTheMediaQuery();
  followCorePlatform("ios");
  try {
    const screen = await render(Spinner, { size: 20 });

    const icon = screen.container.querySelector("svg");

    expect(icon?.getAnimations()).toEqual([]);
  } finally {
    await forgetMotionStates();
  }
});
