import { afterEach, expect, test } from "vitest";

import "../../app.css";

import { durationMs } from "#lib/library/settle-row.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import {
  ANDROID_BACK_MOTION,
  ANDROID_BACK_SHAPE,
  ANDROID_BACK_SPRING,
  ANDROID_BACK_TRANSITIONS,
  ANDROID_SHEET_BACK,
} from "./android-system-motion";

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

function drawnMs(duration: string): number {
  followCorePlatform("android");
  return durationMs(
    getComputedStyle(document.documentElement).getPropertyValue(duration),
  );
}

test("keeps the designs' back swipe shape and times", () => {
  expect({
    shape: ANDROID_BACK_SHAPE,
    motion: ANDROID_BACK_MOTION,
    sheet: ANDROID_SHEET_BACK,
  }).toEqual({
    shape: {
      smallestScale: 0.85,
      edgeMarginPx: 8,
      cornerPx: 45,
      roundedAtProgress: 1 / 3,
      leavingOffsetPx: 96,
    },
    motion: {
      commitMs: 450,
      cancelMs: 383,
      leavingFadeMs: 90,
      leavingFadeEasing: "linear",
    },
    sheet: { maxShrinkWidthPx: 48, maxShrinkHeightPx: 24 },
  });
});

test("waits as long as the springs it draws with", () => {
  expect(drawnMs("--native-duration-spatial")).toBe(
    ANDROID_BACK_MOTION.commitMs,
  );
  expect(drawnMs("--native-duration-fast-spatial")).toBe(
    ANDROID_BACK_MOTION.cancelMs,
  );
});

test("releases a page on the spatial spring and puts one back on the fast one, corners and all", () => {
  const fast =
    "var(--native-duration-fast-spatial) var(--native-ease-fast-spatial)";

  expect(ANDROID_BACK_TRANSITIONS).toEqual({
    springBack: `transform ${fast}, border-radius ${fast}`,
    leaving:
      "transform var(--native-duration-spatial) var(--native-ease-spatial), opacity 90ms linear",
    leavingScrim: "opacity 450ms linear",
  });
});

test("keeps Android's own spring for a sheet's cancelled back", () => {
  expect(ANDROID_BACK_SPRING.durationMs).toBe(180);
});
