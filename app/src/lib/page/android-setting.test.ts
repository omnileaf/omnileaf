import { afterEach, expect, test, vi } from "vitest";

import type { Platform } from "#lib/ipc/bindings.ts";

import {
  followAndroidSetting,
  followsAndroidSettings,
  type WatchSetting,
} from "./android-setting.ts";

const ELSEWHERE: readonly Platform[] = ["ios", "linux", "macos", "windows"];

const WATCHING = { status: "ok", data: null } as const;

function reportingEach<Value>(reports: readonly Value[]): WatchSetting<Value> {
  return (onChange) => {
    reports.forEach(onChange);
    return Promise.resolve(WATCHING);
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

test("follows each value Android reports, in order", async () => {
  const followed: string[] = [];

  await followAndroidSetting(
    "android",
    reportingEach(["standard", "high"]),
    (value) => followed.push(value),
  );

  expect(followed).toEqual(["standard", "high"]);
});

test.each(ELSEWHERE)("watches nothing on %s", async (platform) => {
  const watch = vi.fn(reportingEach([true]));
  const follow = vi.fn();

  await followAndroidSetting(platform, watch, follow);

  expect([watch.mock.calls.length, follow.mock.calls.length]).toEqual([0, 0]);
  expect(followsAndroidSettings(platform)).toBe(false);
});

test("reports a failed watch and follows nothing", async () => {
  const reported = vi.spyOn(window, "reportError").mockReturnValue(undefined);
  const follow = vi.fn();
  const error = {
    code: "internal",
    message: "something went wrong inside the app",
  } as const;

  await followAndroidSetting(
    "android",
    () => Promise.resolve({ status: "error", error }),
    follow,
  );

  expect(reported).toHaveBeenCalledWith(error);
  expect(follow).not.toHaveBeenCalled();
});
