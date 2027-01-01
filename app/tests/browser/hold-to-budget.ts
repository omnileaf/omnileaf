import {
  BUDGET_SLACK_VARIABLE,
  budgetSlackFromEnvironment,
  readingLine,
  type SpeedReading,
} from "../speed-budget.ts";
import { expect, test } from "./fixtures.ts";

/** Prints what a speed spec measured, passing or not, then fails it beyond its budget times the slack the run allows. */
export function holdToBudget(reading: SpeedReading): void {
  const line = readingLine(reading);
  const slack = budgetSlackFromEnvironment(process.env[BUDGET_SLACK_VARIABLE]);
  test.info().annotations.push({ type: "speed", description: line });
  process.stdout.write(`${line}\n`);
  expect(reading.figure, line).toBeLessThanOrEqual(reading.budget * slack);
}
