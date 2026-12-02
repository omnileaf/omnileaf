import { afterEach, expect, test, vi } from "vitest";

import "../../app.css";

import type { Platform, TextZoomPercent } from "#lib/ipc/bindings.ts";

import type { WatchSetting } from "./android-setting.ts";
import { SYSTEM_FONT_SCALE } from "./display-modes.ts";
import { followAndroidFontScale } from "./system-font-scale.ts";
import { shownTextScaleIn } from "./text-scale.svelte.ts";

const ELSEWHERE: readonly Platform[] = ["ios", "linux", "macos", "windows"];

const WATCHING = { status: "ok", data: null } as const;

const root = document.documentElement;

function reportingEach(
  reports: readonly TextZoomPercent[],
): WatchSetting<TextZoomPercent> {
  return (onChange) => {
    reports.forEach(onChange);
    return Promise.resolve(WATCHING);
  };
}

function shownTextScale(): number {
  return shownTextScaleIn(getComputedStyle(root));
}

afterEach(() => {
  root.style.removeProperty(SYSTEM_FONT_SCALE);
  vi.restoreAllMocks();
});

test("scales the page's text by the font size Android reports", async () => {
  await followAndroidFontScale("android", reportingEach([130]));

  expect(shownTextScale()).toBeCloseTo(1.3, 5);
});

test("follows each change of Android's font size while the app is open", async () => {
  await followAndroidFontScale("android", reportingEach([130, 85]));

  expect(shownTextScale()).toBeCloseTo(0.85, 5);
});

test.each(ELSEWHERE)(
  "watches nothing on %s, whose text scale already holds the system's",
  async (platform) => {
    const watch = vi.fn(reportingEach([130]));

    await followAndroidFontScale(platform, watch);

    expect(watch).not.toHaveBeenCalled();
    expect(shownTextScale()).toBe(1);
  },
);

test("reports a failed watch and leaves the font scale at 1", async () => {
  const reported = vi.spyOn(window, "reportError").mockReturnValue(undefined);
  const error = {
    code: "internal",
    message: "something went wrong inside the app",
  } as const;

  await followAndroidFontScale("android", () =>
    Promise.resolve({ status: "error", error }),
  );

  expect(reported).toHaveBeenCalledWith(error);
  expect(shownTextScale()).toBe(1);
});
