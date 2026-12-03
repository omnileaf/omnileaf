import { globSync, readFileSync } from "node:fs";

const SOURCES = "src/**/*.{css,svelte,ts}";

export function lintSources(
  problemsIn: (source: string, path: string) => readonly string[],
): void {
  const problems = globSync(SOURCES).flatMap((path) =>
    problemsIn(readFileSync(path, "utf8"), path).map(
      (problem) => `${path}: ${problem}`,
    ),
  );
  for (const problem of problems) {
    console.error(problem);
  }
  process.exitCode = problems.length === 0 ? 0 : 1;
}
