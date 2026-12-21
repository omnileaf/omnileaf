import { expect, test } from "vitest";

import { isAllowed, rawMotionProblems } from "./raw-motion.ts";

test("passes motion written with tokens", () => {
  expect(
    rawMotionProblems(
      `.sheet {
  transition: opacity var(--transition-duration-fade) var(--ease-effects);
  animation: spin var(--transition-duration-spin) var(--ease-constant) infinite;
  transition-duration: 0s;
}`,
      "src/app.css",
    ),
  ).toEqual([]);
});

test("names a raw duration in a transition", () => {
  expect(
    rawMotionProblems(
      `.sheet {\n  transition: opacity 200ms var(--ease-effects);\n}`,
      "src/app.css",
    ),
  ).toEqual(["line 2: a raw duration, 200ms; use a motion token"]);
});

test("names a raw duration in an animation", () => {
  expect(
    rawMotionProblems(
      `@theme {\n  --animate-pulse: pulse 2s var(--ease-pulse) infinite;\n}`,
      "src/app.css",
    ),
  ).toEqual(["line 2: a raw duration, 2s; use a motion token"]);
});

test("names a raw cubic-bezier", () => {
  expect(
    rawMotionProblems(
      `.menu {\n  transition-timing-function: cubic-bezier(0.2, 0, 0, 1);\n}`,
      "src/app.css",
    ),
  ).toEqual(["line 2: a raw curve, cubic-bezier(); use a motion token"]);
});

test("names a named easing", () => {
  expect(
    rawMotionProblems(
      `.icon {\n  animation: sway var(--transition-duration-move) ease-in-out;\n}`,
      "src/app.css",
    ),
  ).toEqual(["line 2: a named easing, ease-in-out; use a motion token"]);
});

test("names a raw duration and easing written in a component's style", () => {
  expect(
    rawMotionProblems(
      `<div style:transition="opacity 90ms linear"></div>`,
      "src/lib/Fade.svelte",
    ),
  ).toEqual([
    "line 1: a raw duration, 90ms; use a motion token",
    "line 1: a named easing, linear; use a motion token",
  ]);
});

test("names a numeric duration and a named easing passed to animate", () => {
  expect(
    rawMotionProblems(
      `row.animate(frames, { duration: 200, easing: "ease-out" });\nrow.animate(frames, 300);`,
      "src/lib/settle.ts",
    ),
  ).toEqual([
    "line 1: a numeric duration, 200; use a motion token",
    "line 1: a named easing, ease-out; use a motion token",
    "line 2: a numeric duration passed to animate, 300; use a motion token",
  ]);
});

test("names Tailwind durations and easings outside the tokens", () => {
  expect(
    rawMotionProblems(
      `<div class="transition-opacity duration-[250ms] ease-[cubic-bezier(0.2,0,0,1)] android:duration-300 ease-linear"></div>`,
      "src/lib/Fade.svelte",
    ),
  ).toEqual([
    "line 1: a Tailwind duration or easing outside the tokens, duration-[250ms]; use a motion token",
    "line 1: a Tailwind duration or easing outside the tokens, ease-[cubic-bezier(0.2,0,0,1)]; use a motion token",
    "line 1: a Tailwind duration or easing outside the tokens, duration-300; use a motion token",
    "line 1: a Tailwind duration or easing outside the tokens, ease-linear; use a motion token",
  ]);
});

test("passes Tailwind classes that name motion tokens", () => {
  expect(
    rawMotionProblems(
      `<div class="transition-[color,opacity] duration-fade ease-out ease-in-out motion-sheets:duration-spatial motion-sheets:ease-spatial"></div>`,
      "src/lib/Fade.svelte",
    ),
  ).toEqual([]);
});

test("reads a component's style block as CSS", () => {
  expect(
    rawMotionProblems(
      `<p>Wait</p>\n<style>\n  p {\n    transition: color 1s;\n  }\n</style>`,
      "src/lib/Wait.svelte",
    ),
  ).toEqual(["line 4: a raw duration, 1s; use a motion token"]);
});

test("passes words and functions that only look like motion", () => {
  expect(
    rawMotionProblems(
      `/** Settles on a \`linear()\` curve. */\nconst ratio = linear(channel);\nconst label = "Ease of reading";\nconst duration = durationMs(style.getPropertyValue(TOKEN));`,
      "src/lib/curve.ts",
    ),
  ).toEqual([]);
});

test("allows the token source's output, tests and Android's own back numbers", () => {
  expect(isAllowed("src/lib/theme/generated/tokens-android.css")).toBe(true);
  expect(isAllowed("src/lib/notices/Toasts.test.ts")).toBe(true);
  expect(isAllowed("src/lib/navigation/android-system-motion.ts")).toBe(true);
  expect(isAllowed("src/lib/navigation/back-preview.ts")).toBe(false);
  expect(
    rawMotionProblems(
      `export const LEAVING = "opacity 90ms linear";`,
      "src/lib/navigation/android-system-motion.ts",
    ),
  ).toEqual([]);
});

test("allows the Android back-gesture constants with Windows separators", () => {
  const allowedPath = "src\\lib\\navigation\\android-system-motion.ts";
  const otherPath = "src\\lib\\navigation\\back-preview.ts";
  const source = `export const LEAVING = "opacity 90ms linear";`;

  const allowed = rawMotionProblems(source, allowedPath);
  const rejected = rawMotionProblems(source, otherPath);

  expect(allowed).toEqual([]);
  expect(rejected).toEqual([
    "line 1: a raw duration, 90ms; use a motion token",
    "line 1: a named easing, linear; use a motion token",
  ]);
});

test("reports Tailwind motion classes on their lines in multiline Svelte attributes", () => {
  const source = `<div
  class="transition-opacity
    duration-300
    ease-linear"
></div>
<div class='transition-opacity
  duration-fade ease-effects'
></div>`;

  const problems = rawMotionProblems(source, "src/lib/Fade.svelte");

  expect(problems).toEqual([
    "line 3: a Tailwind duration or easing outside the tokens, duration-300; use a motion token",
    "line 4: a Tailwind duration or easing outside the tokens, ease-linear; use a motion token",
  ]);
});

test("reports numeric animate durations after inline keyframes", () => {
  const source = `node.animate([{ opacity: 0 }, { opacity: 1 }], 300);
node.animate({ transform: ["translate(0, 0)", "translate(0, 1px)"], opacity: [0, 1] }, 180);
node.animate(makeFrames(0, 1), 150);
node.animate([{ opacity: 0 }, { opacity: 1 }], duration);
node.animate([{ opacity: 0 }, { opacity: 1 }], 0);`;

  const problems = rawMotionProblems(source, "src/lib/fade.ts");

  expect(problems).toEqual([
    "line 1: a numeric duration passed to animate, 300; use a motion token",
    "line 2: a numeric duration passed to animate, 180; use a motion token",
    "line 3: a numeric duration passed to animate, 150; use a motion token",
  ]);
});

test("keeps quoted motion classes inside a multiline Svelte expression", () => {
  const source = `<div class="flex
    {open ? "duration-300" : "duration-fade"}"></div>`;

  expect(rawMotionProblems(source, "src/lib/Fade.svelte")).toEqual([
    "line 2: a Tailwind duration or easing outside the tokens, duration-300; use a motion token",
  ]);
});
