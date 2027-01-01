import { expect, test } from "vitest";

import { isPanelGone, isPanelOpen } from "./system-panel.ts";

const WINDOW = "Window #0 Window{bc0ae1 u0 NotificationShade}:";

test("the panel is gone only once its window has left the screen", () => {
  expect(isPanelGone(`${WINDOW}\n  isOnScreen=true\n  isVisible=true`)).toBe(
    false,
  );
  expect(isPanelGone(`${WINDOW}\n  isOnScreen=false`)).toBe(true);
});

test("an answer that tells nothing of the window doesn't count as gone", () => {
  expect(isPanelGone("")).toBe(false);
});

test("the panel is open only once it has come all the way down", () => {
  expect(isPanelOpen("  mExpandedFraction=0.0")).toBe(false);
  expect(isPanelOpen("  mExpandedFraction=0.97")).toBe(false);
  expect(isPanelOpen("  mExpandedFraction=1.0")).toBe(true);
});

test("the quick settings' own measure doesn't count for the whole panel", () => {
  expect(isPanelOpen("  mQsExpandedFraction=1.0")).toBe(false);
});
