import { settlingOf } from "./back-spring";
import { cssLinearEasing } from "./css-easing";
import { cubicPath } from "./cubic-bezier";

/** Android's own shape for a screen under a back swipe, from `CrossActivityBackAnimation` and `DefaultCrossActivityBackAnimation` in AOSP's WindowManager Shell. */
export const ANDROID_BACK_SHAPE = {
  smallestScale: 0.9,
  edgeMarginPx: 8,
  enteringOffsetPx: 96,
} as const;

const EMPHASIZED_STOPS = 64;

/** Android's own `Interpolators.EMPHASIZED` from WindowManager Shell, the two-segment `fast_out_extra_slow_in` path. */
const ANDROID_EMPHASIZED = cubicPath([
  {
    control1: { x: 0.05, y: 0 },
    control2: { x: 0.133333, y: 0.06 },
    to: { x: 0.166666, y: 0.4 },
  },
  {
    control1: { x: 0.208333, y: 0.82 },
    control2: { x: 0.25, y: 1 },
    to: { x: 1, y: 1 },
  },
]);

/** Android's own post-commit motion: `DefaultCrossActivityBackAnimation.POST_COMMIT_DURATION` on its emphasized curve, and the closing alpha `1 - progress * 5`, a straight fade. */
export const ANDROID_BACK_MOTION = {
  commitMs: 450,
  commitEasing: cssLinearEasing(ANDROID_EMPHASIZED, EMPHASIZED_STOPS),
  leavingFadeMs: 90,
  leavingFadeEasing: "linear",
} as const;

/** Android's own spring for a cancelled gesture's progress, medium-stiffness and unbouncy, stopping within 0.75% of rest (`BackProgressAnimator`). */
export const ANDROID_BACK_SPRING = settlingOf({
  stiffness: 1500,
  restingWithin: 0.75 / 100,
});

const COMMIT_TRANSFORM = `transform ${String(ANDROID_BACK_MOTION.commitMs)}ms ${ANDROID_BACK_MOTION.commitEasing}`;

export const ANDROID_BACK_TRANSITIONS = {
  springBack: `transform ${String(ANDROID_BACK_SPRING.durationMs)}ms ${ANDROID_BACK_SPRING.easing}`,
  entering: COMMIT_TRANSFORM,
  leaving: `${COMMIT_TRANSFORM}, opacity ${String(ANDROID_BACK_MOTION.leavingFadeMs)}ms ${ANDROID_BACK_MOTION.leavingFadeEasing}`,
  leavingScrim: `opacity ${String(ANDROID_BACK_MOTION.commitMs)}ms ${ANDROID_BACK_MOTION.leavingFadeEasing}`,
} as const;

/** Android's own shrink for a sheet under a back swipe, Material Components' bottom container `maxScaleXDistance` and `maxScaleYDistance`. */
export const ANDROID_SHEET_BACK = {
  maxShrinkWidthPx: 48,
  maxShrinkHeightPx: 24,
} as const;
