export const BUDGET_SLACK_VARIABLE = "OMNILEAF_BUDGET_SLACK";

const NO_SLACK = 1;

export interface SpeedReading {
  readonly name: string;
  readonly statistic: "fewest" | "median" | "p95";
  readonly figure: number;
  readonly unit: "frames" | "ms";
  /** What else the log should say of it, such as every opening's own time. */
  readonly detail: string;
  readonly budget: number;
}

export function budgetSlackFromEnvironment(value: string | undefined): number {
  if (value === undefined) {
    return NO_SLACK;
  }
  const slack = value.trim() === "" ? Number.NaN : Number(value);
  if (!Number.isFinite(slack) || slack < NO_SLACK) {
    throw new Error(
      `${BUDGET_SLACK_VARIABLE} must be a number of at least ${String(NO_SLACK)}, got ${JSON.stringify(value)}`,
    );
  }
  return slack;
}

/** Writes a reading as the line `cargo xtask speed` reads, which takes the budget from its end. */
export function readingLine({
  name,
  statistic,
  figure,
  unit,
  detail,
  budget,
}: SpeedReading): string {
  const shown = unit === "frames" ? String(figure) : figure.toFixed(3);
  return `${name}: ${statistic} ${shown} ${unit} ${detail}, budget ${String(budget)} ${unit}`;
}
