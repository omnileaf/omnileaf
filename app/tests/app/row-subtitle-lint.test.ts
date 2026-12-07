import { Linter } from "eslint";
import betterTailwindcss from "eslint-plugin-better-tailwindcss";
import { expect, test } from "vitest";

import { ROW_SUBTITLE_WITHOUT_LEADING } from "../../eslint.config.js";

const linter = new Linter();

function flaggedLines(code: string): number[] {
  return linter
    .verify(code, [
      {
        plugins: { "better-tailwindcss": betterTailwindcss },
        settings: { "better-tailwindcss": { entryPoint: "src/app.css" } },
        rules: {
          "better-tailwindcss/no-restricted-classes": [
            "error",
            { restrict: [ROW_SUBTITLE_WITHOUT_LEADING] },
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

test("lets the row subtitle size stand on its own", () => {
  const code = 'cn("text-native-row-subtitle text-muted");';

  expect(flaggedLines(code)).toEqual([]);
});
