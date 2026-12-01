import esX from "eslint-plugin-es-x";
import { Linter } from "eslint";
import type { Plugin } from "vite";

import { NEWEST_ECMASCRIPT } from "./browser-floor.ts";

const CLIENT_ENVIRONMENT = "client";

const linter = new Linter({ configType: "flat" });

const FOUND_BEFORE_DEVALUE_CALLS_THEM = {
  "es-x/no-uint8array-frombase64": "off",
  "es-x/no-uint8array-prototype-tobase64": "off",
} as const satisfies Linter.RulesRecord;

const UNMISTAKABLE_INSTANCE_METHODS = [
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
  "es-x/no-resizable-and-growable-arraybuffers",
] as const;

const FLAGGED_WHATEVER_THEIR_RECEIVER: Linter.RulesRecord = Object.fromEntries(
  UNMISTAKABLE_INSTANCE_METHODS.map((rule) => [
    rule,
    ["error", { aggressive: true }],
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
      ...FOUND_BEFORE_DEVALUE_CALLS_THEM,
    },
  },
];

export function newerThanTheFloor(code: string): string[] {
  return linter
    .verify(code, BUNDLE_FLOOR)
    .map(
      ({ line, column, message }) =>
        `${String(line)}:${String(column)} ${message}`,
    );
}

export function ecmascriptFloor(): Plugin {
  return {
    name: "omnileaf:ecmascript-floor",
    apply: "build",
    applyToEnvironment: (environment) =>
      environment.name === CLIENT_ENVIRONMENT,
    generateBundle(_options, bundle) {
      const problems = Object.values(bundle).flatMap((output) =>
        output.type === "chunk"
          ? newerThanTheFloor(output.code).map(
              (problem) => `${output.fileName}:${problem}`,
            )
          : [],
      );
      if (problems.length > 0) {
        this.error(
          `the bundle uses what its oldest web view lacks:\n${problems.join("\n")}`,
        );
      }
    },
  };
}
