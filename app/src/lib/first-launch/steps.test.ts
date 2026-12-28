import { expect, test } from "vitest";

import { type FirstLaunchStep, numberOf, stepAfter } from "./steps";

function stepsFrom(
  step: FirstLaunchStep,
  isRestored = false,
): FirstLaunchStep[] {
  const next = stepAfter(step, isRestored);
  return next === undefined ? [step] : [step, ...stepsFrom(next, isRestored)];
}

test("goes from the welcome through each step to the ready one", () => {
  const steps = stepsFrom("welcome");

  expect(steps).toEqual(["welcome", "home", "link", "choices", "ready"]);
});

test("numbers the steps between the welcome and the ready one", () => {
  const numbers = stepsFrom("welcome").map((step) => numberOf(step));

  expect(numbers).toEqual([
    undefined,
    { number: 1, count: 3 },
    { number: 2, count: 3 },
    { number: 3, count: 3 },
    undefined,
  ]);
});

test("goes from bringing a library back to the home folder, counting neither step", () => {
  expect(stepAfter("welcome-back")).toBe("home");
  expect(stepAfter("your-backup")).toBe("home");
  expect(numberOf("welcome-back")).toBeUndefined();
  expect(numberOf("your-backup")).toBeUndefined();
});

test("leaves out the choices once a backup made them", () => {
  expect(stepsFrom("home", true)).toEqual(["home", "link", "ready"]);
});
