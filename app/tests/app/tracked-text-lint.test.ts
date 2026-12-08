import { readFileSync } from "node:fs";

import { Linter } from "eslint";
import betterTailwindcss from "eslint-plugin-better-tailwindcss";
import { expect, test } from "vitest";

import { TRACKED_TEXT_WITHOUT_LEADING } from "../../eslint.config.js";

const linter = new Linter();

const APP_CSS = readFileSync(new URL("../../src/app.css", import.meta.url), {
  encoding: "utf8",
});

const TRACKED_SIZES = [
  ...APP_CSS.matchAll(/--text-([\w-]+)--letter-spacing:/g),
].flatMap(([, size]) => (size === undefined ? [] : [size]));

function flaggedLines(code: string): number[] {
  return linter
    .verify(code, [
      {
        plugins: { "better-tailwindcss": betterTailwindcss },
        settings: { "better-tailwindcss": { entryPoint: "src/app.css" } },
        rules: {
          "better-tailwindcss/no-restricted-classes": [
            "error",
            { restrict: [TRACKED_TEXT_WITHOUT_LEADING] },
          ],
        },
      },
    ])
    .map((message) => message.line);
}

test("flags the row subtitle size with a leading after the slash", () => {
  const code = [
    'cn("text-native-row-subtitle/native-row-subtitle text-muted");',
    'cn("android:max-medium:text-native-row-subtitle/native-row-subtitle");',
  ].join("\n");

  expect(flaggedLines(code)).toEqual([1, 2]);
});

test("flags every size that carries a tracking when a leading follows the slash", () => {
  const code = TRACKED_SIZES.map(
    (size) => `cn("text-muted android:max-medium:text-${size}/setup-body");`,
  ).join("\n");

  expect([TRACKED_SIZES.length, flaggedLines(code)]).toEqual([
    24,
    TRACKED_SIZES.map((_, index) => index + 1),
  ]);
});

test("lets a tracked size stand on its own or beside a leading", () => {
  const code = [
    'cn("text-native-row-subtitle text-muted");',
    'cn("text-label leading-setup-body font-semibold");',
    'cn("text-cover-title text-native-button/native-button");',
    'cn("disabled:text-native-on-button-primary/50");',
  ].join("\n");

  expect(flaggedLines(code)).toEqual([]);
});
