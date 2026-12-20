import { flushSync } from "svelte";
import { afterEach, expect, test } from "vitest";

import "../../app.css";

import { SYSTEM_FONT_SCALE } from "./display-modes.ts";
import {
  LARGE_TEXT_SCALE,
  TEXT_SCALE,
  TextScale,
} from "./text-scale.svelte.ts";

const root = document.documentElement;

function scaleText(appScale: number, systemScale: number): void {
  root.style.setProperty(TEXT_SCALE, String(appScale));
  root.style.setProperty(SYSTEM_FONT_SCALE, String(systemScale));
}

function watchIsLarge(): { readonly isLarge: () => boolean; stop: () => void } {
  const textScale = new TextScale();
  let isLarge = false;
  const stop = $effect.root(() => {
    $effect(() => {
      isLarge = textScale.isLarge;
    });
  });
  flushSync();
  return { isLarge: () => isLarge, stop };
}

afterEach(() => {
  root.style.removeProperty(TEXT_SCALE);
  root.style.removeProperty(SYSTEM_FONT_SCALE);
});

test.each([
  { case: "the default size", app: 1, system: 1, isLarge: false },
  {
    case: "the app's Largest",
    app: LARGE_TEXT_SCALE,
    system: 1,
    isLarge: true,
  },
  { case: "the system's 130%", app: 1, system: 1.3, isLarge: true },
  {
    case: "Larger at the system's 115%",
    app: 1.15,
    system: 1.15,
    isLarge: true,
  },
  {
    case: "Larger at the system's 113%",
    app: 1.15,
    system: 1.13,
    isLarge: false,
  },
  {
    case: "Largest at the system's 85%",
    app: LARGE_TEXT_SCALE,
    system: 0.85,
    isLarge: false,
  },
  {
    case: "Largest at the system's 100%",
    app: LARGE_TEXT_SCALE,
    system: 1,
    isLarge: true,
  },
])(
  "reads the text as large from the app's and the system's scales together, at $case",
  ({ app, system, isLarge }) => {
    scaleText(app, system);

    expect(new TextScale().isLarge).toBe(isLarge);
  },
);

test("reads the app's scale alone where the system's is not marked", () => {
  root.style.setProperty(TEXT_SCALE, String(LARGE_TEXT_SCALE));

  expect(new TextScale().isLarge).toBe(true);
});

test("follows the system's font scale as it changes", async () => {
  scaleText(1, 1);
  const watching = watchIsLarge();

  root.style.setProperty(SYSTEM_FONT_SCALE, "1.3");
  await expect.poll(watching.isLarge).toBe(true);
  root.style.setProperty(SYSTEM_FONT_SCALE, "1");

  await expect.poll(watching.isLarge).toBe(false);
  watching.stop();
});

test("follows the app's text scale as it changes", async () => {
  scaleText(1, 1.15);
  const watching = watchIsLarge();

  root.style.setProperty(TEXT_SCALE, "1.15");

  await expect.poll(watching.isLarge).toBe(true);
  watching.stop();
});

test("reads the shown scale as the app's scale times the system's", () => {
  scaleText(1.15, 1.3);

  expect(new TextScale().shown).toBeCloseTo(1.495);
});
