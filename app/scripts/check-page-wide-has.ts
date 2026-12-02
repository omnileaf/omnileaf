import { globSync, readFileSync } from "node:fs";

import { pageWideHasProblems } from "./page-wide-has.ts";

const SOURCES = "src/**/*.css";

const problems = globSync(SOURCES).flatMap((path) =>
  pageWideHasProblems(readFileSync(path, "utf8")).map(
    (problem) => `${path}: ${problem}`,
  ),
);

for (const problem of problems) {
  console.error(problem);
}
process.exitCode = problems.length === 0 ? 0 : 1;
