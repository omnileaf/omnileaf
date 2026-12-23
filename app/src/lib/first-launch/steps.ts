export const NUMBERED_STEPS = ["home", "link", "choices"] as const;

/** Where someone who used Omnileaf before goes from the welcome to bring their library back. */
export const RETURNING_STEPS = ["welcome-back", "your-backup"] as const;

export type NumberedStep = (typeof NUMBERED_STEPS)[number];

export type ReturningStep = (typeof RETURNING_STEPS)[number];

export type FirstLaunchStep =
  "welcome" | ReturningStep | NumberedStep | "ready";

export interface StepNumber {
  readonly number: number;
  readonly count: number;
}

const NEXT = {
  welcome: "home",
  "welcome-back": "home",
  "your-backup": "home",
  home: "link",
  link: "choices",
  choices: "ready",
  ready: undefined,
} as const satisfies Record<FirstLaunchStep, FirstLaunchStep | undefined>;

/** The step after `step`, leaving out the choices a restored backup has already made. */
export function stepAfter(
  step: FirstLaunchStep,
  isRestored = false,
): FirstLaunchStep | undefined {
  return isRestored && step === "link" ? "ready" : NEXT[step];
}

export function numberOf(step: FirstLaunchStep): StepNumber | undefined {
  const index = NUMBERED_STEPS.findIndex((numbered) => numbered === step);
  return index === -1
    ? undefined
    : { number: index + 1, count: NUMBERED_STEPS.length };
}
