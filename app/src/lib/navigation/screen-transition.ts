import type { SystemMotion } from "#lib/page/display-modes.ts";

import type { TextDirection } from "./back-swipe";
import { isInAppShell, isSectionRoot } from "./sections";

/** Going across swaps one of the bottom bar's tabs for another, or for a page opened from one. */
export type ScreenStep = "deeper" | "back" | "across";

export type ScreenMotion = "shared-axis" | "fade" | "none";

export interface StepTaken {
  readonly depthChange: number;
  readonly fromRoute: string | null;
  readonly toRoute: string | null;
  readonly isSamePath: boolean;
  readonly isDrawnByGesture: boolean;
  readonly isPassingThrough: boolean;
  readonly isMadeByApp: boolean;
}

export interface MotionAllowed {
  readonly isNavigationOn: boolean;
  readonly prefersReducedMotion: boolean;
  readonly systemMotion: SystemMotion | undefined;
}

/** Material's shared axis moves both screens this far, in density-independent pixels. */
const SHARED_AXIS_SHIFT_PX = 30;
const TAB_ARRIVES_AT_SCALE = 0.98;
const RISE_UNDER_COVER_PX = 16;

const FULL_SCREEN_EDITOR = "/(app)/series/[id]/edit";

function isStackScreen(routeId: string | null): routeId is string {
  return (
    routeId !== null && isInAppShell(routeId) && routeId !== FULL_SCREEN_EDITOR
  );
}

export function screenStep({
  depthChange,
  fromRoute,
  toRoute,
  isSamePath,
  isDrawnByGesture,
  isPassingThrough,
  isMadeByApp,
}: StepTaken): ScreenStep | undefined {
  if (
    isSamePath ||
    isDrawnByGesture ||
    isPassingThrough ||
    isMadeByApp ||
    !isStackScreen(fromRoute) ||
    !isStackScreen(toRoute)
  ) {
    return undefined;
  }
  if (depthChange === 1) {
    return isSectionRoot(toRoute) ? "across" : "deeper";
  }
  if (depthChange === -1) {
    return isSectionRoot(fromRoute) ? "across" : "back";
  }
  return depthChange === 0 && isSectionRoot(toRoute) ? "across" : undefined;
}

export function screenMotion({
  isNavigationOn,
  prefersReducedMotion,
  systemMotion,
}: MotionAllowed): ScreenMotion {
  if (!isNavigationOn || systemMotion === "removed") {
    return "none";
  }
  if (systemMotion === "kept" || !prefersReducedMotion) {
    return "shared-axis";
  }
  return "fade";
}

function shiftTowards(
  step: ScreenStep,
  direction: TextDirection,
  arriving: boolean,
): string {
  const isOnEndSide = (step === "deeper") === arriving;
  const isRight = isOnEndSide === (direction === "ltr");
  return `${String(isRight ? SHARED_AXIS_SHIFT_PX : -SHARED_AXIS_SHIFT_PX)}px`;
}

export function incomingFrames(
  motion: Exclude<ScreenMotion, "none">,
  step: ScreenStep,
  direction: TextDirection,
): Keyframe[] {
  if (motion === "fade") {
    return [{ opacity: 0 }, { opacity: 1 }];
  }
  if (step === "across") {
    return [
      { scale: TAB_ARRIVES_AT_SCALE, opacity: 0 },
      { scale: 1, opacity: 1 },
    ];
  }
  return [
    { translate: shiftTowards(step, direction, true), opacity: 0 },
    { translate: "0px", opacity: 1 },
  ];
}

/** Under a cover travelling to it, a series rises into place, and the shelf a cover returns to only fades back in. */
export function framesAroundCover(step: ScreenStep): Keyframe[] {
  return step === "back"
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [
        { translate: `0px ${String(RISE_UNDER_COVER_PX)}px`, opacity: 0 },
        { translate: "0px", opacity: 1 },
      ];
}

export interface OutgoingFrames {
  readonly slide: Keyframe[] | undefined;
  readonly fade: Keyframe[];
}

export function outgoingFrames(
  motion: Exclude<ScreenMotion, "none">,
  step: ScreenStep,
  direction: TextDirection,
): OutgoingFrames {
  return {
    slide:
      motion === "fade"
        ? undefined
        : [
            { translate: "0px" },
            { translate: shiftTowards(step, direction, false) },
          ],
    fade: [{ opacity: 1 }, { opacity: 0 }],
  };
}
