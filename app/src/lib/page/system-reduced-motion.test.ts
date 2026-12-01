import { afterEach, expect, test, vi } from "vitest";

import { AnimationsSetting } from "#lib/appearance/animations.svelte.ts";
import { ReducedMotion } from "#lib/appearance/reduced-motion.svelte.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import { memoryPreferenceStore } from "#lib/preferences/memory-preference-store.ts";

import { followSystemReducedMotion } from "./system-reduced-motion.ts";

const ELSEWHERE: readonly Platform[] = ["ios", "linux", "macos", "windows"];

const WATCHING = { status: "ok", data: null } as const;

function reportingEach(
  reports: readonly boolean[],
): (onChange: (isReduced: boolean) => void) => Promise<typeof WATCHING> {
  return (onChange) => {
    reports.forEach(onChange);
    return Promise.resolve(WATCHING);
  };
}

function mediaQueryAsks(reduces: boolean): void {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) => ({ matches: reduces, media: query }) as MediaQueryList,
  );
}

afterEach(() => {
  delete document.documentElement.dataset.systemMotion;
  vi.restoreAllMocks();
});

test("reduces motion once the phone removes animations", async () => {
  mediaQueryAsks(false);
  const motion = new ReducedMotion();

  await followSystemReducedMotion("android", reportingEach([true]), motion);

  expect(motion.isReduced).toBe(true);
  expect(document.documentElement.dataset.systemMotion).toBe("removed");
});

test("moves again once the phone gives its animations back", async () => {
  mediaQueryAsks(false);
  const motion = new ReducedMotion();

  await followSystemReducedMotion(
    "android",
    reportingEach([true, false]),
    motion,
  );

  expect(motion.isReduced).toBe(false);
  expect(document.documentElement.dataset.systemMotion).toBe("kept");
});

test("moves again once the phone keeps its animations, though the media query asks for less", async () => {
  mediaQueryAsks(true);
  const motion = new ReducedMotion();

  await followSystemReducedMotion("android", reportingEach([false]), motion);

  expect(motion.isReduced).toBe(false);
  expect(document.documentElement.dataset.systemMotion).toBe("kept");
});

test("stops moving in script at once with the phone's animations removed", async () => {
  mediaQueryAsks(false);
  const motion = new ReducedMotion();
  const animations = new AnimationsSetting(memoryPreferenceStore(), motion);
  const moving = animations.moves("navigation");

  await followSystemReducedMotion("android", reportingEach([true]), motion);

  expect([moving, animations.moves("navigation")]).toEqual([true, false]);
});

test.each(ELSEWHERE)("watches nothing on %s", async (platform) => {
  mediaQueryAsks(false);
  const motion = new ReducedMotion();
  const watch = vi.fn(reportingEach([true]));

  await followSystemReducedMotion(platform, watch, motion);

  expect(watch).not.toHaveBeenCalled();
  expect(motion.isReduced).toBe(false);
});

test("reports a failed watch and keeps moving", async () => {
  mediaQueryAsks(false);
  const reported = vi.spyOn(window, "reportError").mockReturnValue(undefined);
  const motion = new ReducedMotion();
  const error = {
    code: "internal",
    message: "something went wrong inside the app",
  } as const;

  await followSystemReducedMotion(
    "android",
    () => Promise.resolve({ status: "error", error }),
    motion,
  );

  expect(reported).toHaveBeenCalledWith(error);
  expect(motion.isReduced).toBe(false);
});
