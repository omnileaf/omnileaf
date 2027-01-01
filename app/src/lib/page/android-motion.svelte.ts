import {
  type AnimationGroup,
  type AnimationsSetting,
  getAnimationsSetting,
  hasAnimationsSetting,
} from "#lib/appearance/animations.svelte.ts";
import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
import { durationMs } from "#lib/library/settle-row.ts";

import { isAndroidTabletUpright } from "./breakpoints.ts";
import { type LookWidth, lookWidth } from "./look-width.ts";

export type AndroidMotionAllowed = "moves" | "fades" | "still";

export interface MotionTiming {
  readonly duration: number;
  readonly easing: string;
}

function timingOf(
  element: Element,
  duration: string,
  easing: string,
): MotionTiming {
  const style = getComputedStyle(element);
  return {
    duration: durationMs(
      style.getPropertyValue(`--native-duration-${duration}`),
    ),
    easing: style.getPropertyValue(`--native-ease-${easing}`).trim(),
  };
}

/** How something on an Android phone moves or changes size: Material's fast spatial spring. */
export function rearrangeTiming(element: Element): MotionTiming {
  return timingOf(element, "fast-spatial", "fast-spatial");
}

/** How a whole screen on an Android phone settles into place: Material's spatial spring. */
export function settleTiming(element: Element): MotionTiming {
  return timingOf(element, "spatial", "spatial");
}

/** How something on an Android phone fades: Material's effects spring, or a short plain fade under reduced motion, which lasts no time once animations are removed. */
export function feedbackTiming(
  element: Element,
  allowed: Exclude<AndroidMotionAllowed, "still">,
): MotionTiming {
  return allowed === "moves"
    ? timingOf(element, "effects", "effects")
    : timingOf(element, "fade-reduced", "out");
}

/** How something on an Android phone fades away: Material's faster effects spring, so it is gone before what takes its place. */
export function leaveTiming(element: Element): MotionTiming {
  return timingOf(element, "fast-effects", "effects");
}

/** How a screenful of things arrives one after another on an Android phone: each takes Material's effects spring, and the last is there within its fast spatial one. */
export function arriveTiming(element: Element): {
  readonly each: number;
  readonly within: number;
  readonly easing: string;
} {
  const { duration: each, easing } = timingOf(element, "effects", "effects");
  return { each, within: rearrangeTiming(element).duration, easing };
}

/** What one group of animations may do on an Android phone or a tablet held upright, and nothing anywhere else, where the other platforms keep their own motion. It is made while a component initialises. */
export class AndroidMotion {
  readonly #phone: AndroidPhone;
  readonly #animations: AnimationsSetting | undefined = hasAnimationsSetting()
    ? getAnimationsSetting()
    : undefined;
  readonly #group: AnimationGroup;

  constructor(group: AnimationGroup, width: LookWidth = lookWidth()) {
    this.#group = group;
    this.#phone = new AndroidPhone(width);
  }

  get isInPhoneForm(): boolean {
    return this.#phone.isOn || isAndroidTabletUpright();
  }

  get allowed(): AndroidMotionAllowed {
    if (!this.isInPhoneForm || this.#animations?.isOn(this.#group) !== true) {
      return "still";
    }
    return this.#animations.isMotionReduced ? "fades" : "moves";
  }
}

/** Fades an element, or a layer it draws itself, in as one named animation, and says nothing played when the phone allows none. */
export function fadeIn(
  element: Element,
  id: string,
  allowed: AndroidMotionAllowed,
  {
    from = 0,
    to = 1,
    pseudoElement,
  }: {
    readonly from?: number;
    readonly to?: number;
    readonly pseudoElement?: "::before";
  } = {},
): Animation | undefined {
  if (allowed === "still") {
    return undefined;
  }
  const { duration, easing } = feedbackTiming(element, allowed);
  return duration === 0
    ? undefined
    : element.animate([{ opacity: from }, { opacity: to }], {
        id,
        duration,
        easing,
        ...(pseudoElement === undefined ? {} : { pseudoElement }),
      });
}
