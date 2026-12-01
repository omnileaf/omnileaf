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

const BUNDLE_FLOOR: Linter.Config[] = [
  {
    languageOptions: { ecmaVersion: "latest", sourceType: "module" },
    ...esX.configs[NEWEST_ECMASCRIPT],
  },
  { rules: FOUND_BEFORE_DEVALUE_CALLS_THEM },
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
