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

const TIMINGS = {
  rearrange: ["fast-spatial", "fast-spatial"],
  settle: ["spatial", "spatial"],
  feedback: ["effects", "effects"],
  reducedFeedback: ["fade-reduced", "out"],
  leave: ["fast-effects", "effects"],
} as const;

type Timings = Readonly<Record<keyof typeof TIMINGS, MotionTiming>>;

let timingsNow: Timings | undefined;

function forgetTimingsAfterThisTask(): void {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    timingsNow = undefined;
  };
  port2.postMessage(undefined);
}

function readTimings(): Timings {
  const style = getComputedStyle(document.documentElement);
  const timing = (kind: keyof typeof TIMINGS): MotionTiming => {
    const [duration, easing] = TIMINGS[kind];
    return {
      duration: durationMs(
        style.getPropertyValue(`--native-duration-${duration}`),
      ),
      easing: style.getPropertyValue(`--native-ease-${easing}`).trim(),
    };
  };
  return {
    rearrange: timing("rearrange"),
    settle: timing("settle"),
    feedback: timing("feedback"),
    reducedFeedback: timing("reducedFeedback"),
    leave: timing("leave"),
  };
}

/** What starts together shares one reading of the timings, since a page being changed has its whole style worked out again at each one. */
export function motionTimings(): Timings {
  if (timingsNow === undefined) {
    timingsNow = readTimings();
    forgetTimingsAfterThisTask();
  }
  return timingsNow;
}

/** How something on an Android phone moves or changes size: Material's fast spatial spring. */
export function rearrangeTiming(): MotionTiming {
  return motionTimings().rearrange;
}

/** How a whole screen on an Android phone settles into place: Material's spatial spring. */
export function settleTiming(): MotionTiming {
  return motionTimings().settle;
}

/** How something on an Android phone fades: Material's effects spring, or a short plain fade under reduced motion, which lasts no time once animations are removed. */
export function feedbackTiming(
  allowed: Exclude<AndroidMotionAllowed, "still">,
): MotionTiming {
  return allowed === "moves"
    ? motionTimings().feedback
    : motionTimings().reducedFeedback;
}

/** How something on an Android phone fades away: Material's faster effects spring, so it is gone before what takes its place. */
export function leaveTiming(): MotionTiming {
  return motionTimings().leave;
}

/** How a screenful of things arrives one after another on an Android phone: each takes Material's effects spring, and the last is there within its fast spatial one. */
export function arriveTiming(): {
  readonly each: number;
  readonly within: number;
  readonly easing: string;
} {
  const { duration: each, easing } = motionTimings().feedback;
  return { each, within: rearrangeTiming().duration, easing };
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
  const { duration, easing } = feedbackTiming(allowed);
  return duration === 0
    ? undefined
    : element.animate([{ opacity: from }, { opacity: to }], {
        id,
        duration,
        easing,
        ...(pseudoElement === undefined ? {} : { pseudoElement }),
      });
}
