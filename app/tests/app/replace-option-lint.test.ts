import { Linter } from "eslint";
import { expect, test } from "vitest";

import { NAVIGATIONS_REPLACE_WITH_REPLACE } from "../../eslint.config.js";

const linter = new Linter();

function flaggedLines(code: string): number[] {
  return linter
    .verify(code, [
      {
        rules: {
          "no-restricted-syntax": ["error", NAVIGATIONS_REPLACE_WITH_REPLACE],
        },
      },
    ])
    .map((message) => message.line);
}

test("flags a navigation that replaces its entry with replaceState", () => {
  const code = [
    'navigateTo("/settings", { replaceState: true });',
    'navigateAcrossOverlays("/", { replaceState: true });',
    'goto("/", { replaceState: false });',
  ].join("\n");

  expect(flaggedLines(code)).toEqual([1, 2, 3]);
});

test("lets a navigation replace its entry with replace", () => {
  const code = [
    'navigateTo("/settings", { replace: true });',
    'navigateAcrossOverlays("/", { replace: true });',
    "history.replaceState(null, '', '/');",
  ].join("\n");

  expect(flaggedLines(code)).toEqual([]);
});
