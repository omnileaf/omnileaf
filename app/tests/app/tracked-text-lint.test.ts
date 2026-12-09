import { readFileSync } from "node:fs";

import { Linter } from "eslint";
import betterTailwindcss from "eslint-plugin-better-tailwindcss";
import svelte from "eslint-plugin-svelte";
import tseslint from "typescript-eslint";
import { expect, test } from "vitest";

import {
  TRACKED_TEXT_IN_LOOK_CONSTANTS,
  TRACKED_TEXT_WITHOUT_LEADING,
} from "../../eslint.config.js";

const linter = new Linter();

const APP_CSS = readFileSync(new URL("../../src/app.css", import.meta.url), {
  encoding: "utf8",
});

const TRACKED_SIZES = [
  ...APP_CSS.matchAll(/--text-([\w-]+)--letter-spacing:/g),
].flatMap(([, size]) => (size === undefined ? [] : [size]));

const SVELTE_PARSER = svelte.configs.base.flatMap((config) =>
  config.languageOptions?.parser === undefined
    ? []
    : [config.languageOptions.parser],
)[0];

function flaggedLines(code: string, filename = "src/lib/look.ts"): number[] {
  return linter
    .verify(
      code,
      [
        {
          files: ["**/*.ts", "**/*.svelte"],
          languageOptions: {
            parser: filename.endsWith(".svelte")
              ? SVELTE_PARSER
              : tseslint.parser,
            parserOptions: { parser: tseslint.parser },
          },
          plugins: {
            "better-tailwindcss": betterTailwindcss,
            "look-constants": betterTailwindcss,
          },
          settings: { "better-tailwindcss": { entryPoint: "src/app.css" } },
          rules: {
            "better-tailwindcss/no-restricted-classes": [
              "error",
              { restrict: [TRACKED_TEXT_WITHOUT_LEADING] },
            ],
            "look-constants/no-restricted-classes": [
              "error",
              TRACKED_TEXT_IN_LOOK_CONSTANTS,
            ],
          },
        },
      ],
      { filename },
    )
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

test("flags a leading after a tracked size in a template literal and an array", () => {
  const code = [
    "const isOn = true;",
    "cn(`text-body/setup-body ${isOn ? 'font-medium' : ''}`);",
    'cn(["text-small/setup-body", isOn && "text-muted"]);',
  ].join("\n");

  expect(flaggedLines(code)).toEqual([2, 3]);
});

test("flags a leading after a tracked size in a Svelte class attribute", () => {
  const code = [
    '<script lang="ts">let isOn = true;</script>',
    '<p class="text-caption/setup-body">A</p>',
    '<p class={["text-label/setup-body", isOn && "text-muted"]}>B</p>',
  ].join("\n");

  expect(flaggedLines(code, "src/lib/Line.svelte")).toEqual([2, 3]);
});

test("flags a leading after a tracked size in a look file's constant and object property", () => {
  const code = [
    'export const TITLE = "text-body/setup-body";',
    'export const LOOK = { title: "text-small/setup-body" };',
    'export const ANDROID_LOOK: Look = { ...LOOK, row: { title: "text-label/setup-body" } };',
  ].join("\n");

  expect(flaggedLines(code, "src/lib/line-look.ts")).toEqual([1, 2, 3]);
});

test("reads a look file's constants as classes only when the constant is named in capitals", () => {
  const code = [
    'const title = "text-body/setup-body";',
    'export function lookOf() { return { title: "text-small/setup-body" }; }',
  ].join("\n");

  expect(flaggedLines(code, "src/lib/line-look.ts")).toEqual([]);
});
