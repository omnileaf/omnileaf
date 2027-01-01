import { expect, test } from "vitest";

import { budgetSlackFromEnvironment, readingLine } from "../speed-budget.ts";

test("holds a speed spec to its budget when no slack is set", () => {
  expect(budgetSlackFromEnvironment(undefined)).toBe(1);
});

test("allows the slack a run asks for", () => {
  expect(budgetSlackFromEnvironment("1000")).toBe(1000);
});

test.each(["", " ", "0", "0.9", "-2", "Infinity", "two"])(
  "rejects %j, which would change the budget quietly",
  (value) => {
    expect(() => budgetSlackFromEnvironment(value)).toThrow(
      JSON.stringify(value),
    );
  },
);

test("writes a time with its budget at the end", () => {
  expect(
    readingLine({
      name: "first grid paint",
      statistic: "median",
      figure: 117.8,
      unit: "ms",
      detail: "of 119.7 ms, 117.8 ms",
      budget: 200,
    }),
  ).toBe(
    "first grid paint: median 117.800 ms of 119.7 ms, 117.8 ms, budget 200 ms",
  );
});

test("writes dropped frames as whole frames", () => {
  expect(
    readingLine({
      name: "scrolling the grid",
      statistic: "fewest",
      figure: 2,
      unit: "frames",
      detail: "dropped of 300",
      budget: 5,
    }),
  ).toBe("scrolling the grid: fewest 2 frames dropped of 300, budget 5 frames");
});
