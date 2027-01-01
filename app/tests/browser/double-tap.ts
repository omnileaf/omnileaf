import { setTimeout as delay } from "node:timers/promises";

import type { Page } from "@playwright/test";

import type { Point } from "./touch-finger.ts";

const BETWEEN_TAPS_MS = 45;

/** Taps twice with real touches stamped with when the finger moved, which Chromium gives the page as each event's time however late it handles it. */
export async function realDoubleTap(page: Page, at: Point): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const tap = async (fingerAtMs: number): Promise<void> => {
    const timestamp = fingerAtMs / 1_000;
    await Promise.all([
      session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [at],
        timestamp,
      }),
      session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
        timestamp,
      }),
    ]);
  };
  const firstTapMs = Date.now();
  await Promise.all([
    tap(firstTapMs),
    tap(firstTapMs + BETWEEN_TAPS_MS),
    delay(BETWEEN_TAPS_MS),
  ]);
}
