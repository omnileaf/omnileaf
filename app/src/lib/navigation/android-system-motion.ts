import { settlingOf } from "./back-spring";

/** The designs' shape for a page under a back swipe, measured on an Android 17 phone. */
export const ANDROID_BACK_SHAPE = {
  smallestScale: 0.85,
  edgeMarginPx: 8,
  cornerPx: 45,
  roundedAtProgress: 1 / 3,
  leavingOffsetPx: 96,
} as const;

/** How long the spatial and fast spatial springs last, and Android's own fade of the page that leaves (`DefaultCrossActivityBackAnimation`). */
export const ANDROID_BACK_MOTION = {
  commitMs: 450,
  cancelMs: 383,
  leavingFadeMs: 90,
  leavingFadeEasing: "linear",
} as const;

/** Android's own spring for a sheet put back by a cancelled gesture, medium-stiffness and unbouncy, stopping within 0.75% of rest (`BackProgressAnimator`). */
export const ANDROID_BACK_SPRING = settlingOf({
  stiffness: 1500,
  restingWithin: 0.75 / 100,
});

const SPATIAL = "var(--native-duration-spatial) var(--native-ease-spatial)";
const FAST_SPATIAL =
  "var(--native-duration-fast-spatial) var(--native-ease-fast-spatial)";

export const ANDROID_BACK_TRANSITIONS = {
  springBack: `transform ${FAST_SPATIAL}, border-radius ${FAST_SPATIAL}`,
  leaving: `transform ${SPATIAL}, opacity ${String(ANDROID_BACK_MOTION.leavingFadeMs)}ms ${ANDROID_BACK_MOTION.leavingFadeEasing}`,
  leavingScrim: `opacity ${String(ANDROID_BACK_MOTION.commitMs)}ms ${ANDROID_BACK_MOTION.leavingFadeEasing}`,
} as const;

/** Android's own shrink for a sheet under a back swipe, Material Components' bottom container `maxScaleXDistance` and `maxScaleYDistance`. */
export const ANDROID_SHEET_BACK = {
  maxShrinkWidthPx: 48,
  maxShrinkHeightPx: 24,
} as const;
