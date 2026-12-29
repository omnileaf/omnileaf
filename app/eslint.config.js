import js from "@eslint/js";
import betterTailwindcss from "eslint-plugin-better-tailwindcss";
import esX from "eslint-plugin-es-x";
import svelte from "eslint-plugin-svelte";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

import { NEWEST_ECMASCRIPT } from "./scripts/browser-floor.ts";

export const REPORT_ERROR_ONLY_CALLED = {
  selector:
    "Identifier[name='reportError']:not(CallExpression > Identifier.callee):not(CallExpression > MemberExpression.callee > Identifier.property)",
  message:
    "Call reportError where the error is handled, or pass reportFailure. Handed on as a value, Chromium web views call it with the wrong this and throw Illegal invocation.",
};

export const GOTO_OPTIONS_THROUGH_NAVIGATE_TO = {
  selector: "CallExpression[callee.name='goto'][arguments.length>1]",
  message:
    "Pass goto's options through navigateTo, so a navigation held back by an overlay keeps them.",
};

export const NAVIGATIONS_REPLACE_WITH_REPLACE = {
  selector:
    "CallExpression[callee.name=/^(goto|navigateTo|navigateAcrossOverlays)$/] > ObjectExpression > Property[key.name='replaceState']",
  message:
    "Use replace: the app's history model reads only replace, so a replaceState navigation leaves it a step out from the browser.",
};

const TRACKED_TEXT_SIZES = [
  "native-row-subtitle",
  "reader-thumbnail",
  "cover-title-tiny",
  "badge",
  "overline",
  "caption",
  "cover-title-small",
  "code",
  "label",
  "small",
  "reading-small",
  "dialog-body",
  "cover-title-wide",
  "body",
  "step-body",
  "bar-title",
  "heading",
  "headline",
  "problem-title",
  "timer",
  "series-title",
  "app-name",
  "crash-screen-title",
  "display",
  "welcome-title",
];

export const TRACKED_TEXT_WITHOUT_LEADING = {
  pattern: String.raw`(?:^|:)text-(?:${TRACKED_TEXT_SIZES.join("|")})/`,
  message:
    "This text size brings its own leading and tracking, and a leading after the slash drops the tracking. Write the size on its own, with a leading-* class beside it if it needs another leading.",
};

export const TRACKED_TEXT_IN_LOOK_CONSTANTS = {
  restrict: [TRACKED_TEXT_WITHOUT_LEADING],
  selectors: [
    {
      kind: "variable",
      name: "^[A-Z][A-Z0-9_]*$",
      match: [{ type: "strings" }, { type: "objectValues" }],
    },
  ],
};

export default defineConfig(
  {
    ignores: [
      ".svelte-kit/",
      "build/",
      "src/lib/paraglide/",
      "src/lib/ipc/bindings.ts",
      "src-tauri/gen/",
    ],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  svelte.configs.recommended,
  svelte.configs.prettier,
  {
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        projectService: true,
        extraFileExtensions: [".svelte"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      "no-warning-comments": [
        "error",
        { terms: ["todo", "fixme", "xxx", "hack"], location: "anywhere" },
      ],
      "no-inline-comments": [
        "error",
        { ignorePattern: "@ts-expect-error|prettier-ignore" },
      ],
      "no-restricted-syntax": [
        "error",
        REPORT_ERROR_ONLY_CALLED,
        GOTO_OPTIONS_THROUGH_NAVIGATE_TO,
        NAVIGATIONS_REPLACE_WITH_REPLACE,
      ],
    },
  },
  {
    files: ["src/**/*.{ts,svelte}"],
    ignores: ["src/**/*.test.ts"],
    extends: [esX.configs[NEWEST_ECMASCRIPT]],
  },
  {
    files: ["src/lib/navigation/navigate-to.ts"],
    rules: {
      "no-restricted-syntax": ["error", REPORT_ERROR_ONLY_CALLED],
    },
  },
  {
    files: ["**/*.svelte", "**/*.svelte.ts"],
    languageOptions: {
      parserOptions: { parser: tseslint.parser },
    },
  },
  {
    extends: [betterTailwindcss.configs["recommended-error"]],
    settings: {
      "better-tailwindcss": { entryPoint: "src/app.css" },
    },
    rules: {
      "better-tailwindcss/enforce-consistent-class-order": "off",
      "better-tailwindcss/enforce-consistent-line-wrapping": "off",
      "better-tailwindcss/enforce-logical-properties": "error",
      "better-tailwindcss/no-restricted-classes": [
        "error",
        {
          restrict: [
            {
              pattern: String.raw`\[.*\]`,
              message:
                "Arbitrary values bypass the design tokens. Add a token to src/app.css instead.",
            },
            TRACKED_TEXT_WITHOUT_LEADING,
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,svelte}"],
    ignores: ["src/**/*.test.ts"],
    plugins: { "look-constants": betterTailwindcss },
    settings: {
      "better-tailwindcss": { entryPoint: "src/app.css" },
    },
    rules: {
      "look-constants/no-restricted-classes": [
        "error",
        TRACKED_TEXT_IN_LOOK_CONSTANTS,
      ],
    },
  },
  {
    files: ["*.js"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },
);
