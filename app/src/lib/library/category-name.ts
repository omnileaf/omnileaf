import { labelKey } from "./label-key.ts";

export type CategoryNameProblem = "empty" | "taken";

export interface RefusedName {
  readonly name: string;
  readonly problem: CategoryNameProblem;
}

export function categoryNameProblem(
  typed: string,
  otherNames: readonly string[],
): CategoryNameProblem | undefined {
  const wanted = labelKey(typed);
  if (wanted === "") {
    return "empty";
  }
  return otherNames.some((name) => labelKey(name) === wanted)
    ? "taken"
    : undefined;
}
