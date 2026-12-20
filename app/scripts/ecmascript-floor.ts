import esX from "eslint-plugin-es-x";
import { Linter } from "eslint";
import type { Plugin } from "vite";

import { NEWEST_ECMASCRIPT } from "./browser-floor.ts";
import { ON_THE_CLIENT_BUILD } from "./client-build.ts";

const linter = new Linter({ configType: "flat" });

const HOW_TO_ALLOW_A_MISREAD_NAME =
  "A rule that misreads a name: turn it off beside FEATURE_DETECTED_BY_DEVALUE in app/scripts/ecmascript-floor.ts.";

const FEATURE_DETECTED_BY_DEVALUE = {
  "es-x/no-uint8array-frombase64": "off",
  "es-x/no-uint8array-prototype-tobase64": "off",
} as const satisfies Linter.RulesRecord;

const NEWER_INSTANCE_METHOD_RULES = [
  "es-x/no-set-prototype-union",
  "es-x/no-set-prototype-intersection",
  "es-x/no-set-prototype-difference",
  "es-x/no-set-prototype-symmetricdifference",
  "es-x/no-set-prototype-issubsetof",
  "es-x/no-set-prototype-issupersetof",
  "es-x/no-set-prototype-isdisjointfrom",
  "es-x/no-string-prototype-iswellformed",
  "es-x/no-string-prototype-towellformed",
  "es-x/no-arraybuffer-prototype-transfer",
] as const;

const FLAGGED_WHATEVER_THEIR_RECEIVER: Linter.RulesRecord = Object.fromEntries(
  NEWER_INSTANCE_METHOD_RULES.map((rule) => [
    rule,
    ["error", { aggressive: true, allowTestedProperty: true }],
  ]),
);

const BUNDLE_FLOOR: Linter.Config[] = [
  {
    languageOptions: { ecmaVersion: "latest", sourceType: "module" },
    ...esX.configs[NEWEST_ECMASCRIPT],
  },
  {
    rules: {
      ...FLAGGED_WHATEVER_THEIR_RECEIVER,
      ...FEATURE_DETECTED_BY_DEVALUE,
    },
  },
];

export function newerThanTheFloor(code: string): string[] {
  return linter
    .verify(code, BUNDLE_FLOOR)
    .map(
      ({ line, column, message, ruleId }) =>
        `${String(line)}:${String(column)} ${message}${ruleId === null ? "" : ` (${ruleId})`}`,
    );
}

type BundleOutput =
  | { readonly type: "chunk"; readonly fileName: string; readonly code: string }
  | { readonly type: "asset"; readonly fileName: string };

export function floorReport(
  outputs: readonly BundleOutput[],
): string | undefined {
  const problems = outputs.flatMap((output) =>
    output.type === "chunk"
      ? newerThanTheFloor(output.code).map(
          (problem) => `${output.fileName}:${problem}`,
        )
      : [],
  );
  return problems.length === 0
    ? undefined
    : `the bundle uses what its oldest web view lacks:\n${problems.join("\n")}\n${HOW_TO_ALLOW_A_MISREAD_NAME}`;
}

export function ecmascriptFloor(): Plugin {
  return {
    name: "omnileaf:ecmascript-floor",
    ...ON_THE_CLIENT_BUILD,
    generateBundle(_options, bundle) {
      const report = floorReport(Object.values(bundle));
      if (report !== undefined) {
        this.error(report);
      }
    },
  };
}
