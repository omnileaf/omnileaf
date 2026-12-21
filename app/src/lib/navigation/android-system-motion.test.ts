import { expect, test } from "vitest";

import {
  ANDROID_BACK_MOTION,
  ANDROID_BACK_SHAPE,
  ANDROID_BACK_SPRING,
  ANDROID_BACK_TRANSITIONS,
  ANDROID_SHEET_BACK,
} from "./android-system-motion";

test("keeps Android's own back swipe shape and times", () => {
  expect({
    shape: ANDROID_BACK_SHAPE,
    commitMs: ANDROID_BACK_MOTION.commitMs,
    leavingFadeMs: ANDROID_BACK_MOTION.leavingFadeMs,
    leavingFadeEasing: ANDROID_BACK_MOTION.leavingFadeEasing,
    sheet: ANDROID_SHEET_BACK,
  }).toEqual({
    shape: { smallestScale: 0.9, edgeMarginPx: 8, enteringOffsetPx: 96 },
    commitMs: 450,
    leavingFadeMs: 90,
    leavingFadeEasing: "linear",
    sheet: { maxShrinkWidthPx: 48, maxShrinkHeightPx: 24 },
  });
});

test("writes the back swipe's transitions from Android's own numbers", () => {
  const commit = `transform 450ms ${ANDROID_BACK_MOTION.commitEasing}`;

  expect(ANDROID_BACK_TRANSITIONS).toEqual({
    springBack: `transform ${String(ANDROID_BACK_SPRING.durationMs)}ms ${ANDROID_BACK_SPRING.easing}`,
    entering: commit,
    leaving: `${commit}, opacity 90ms linear`,
    leavingScrim: "opacity 450ms linear",
  });
});
