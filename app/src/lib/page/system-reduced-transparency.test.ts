import { afterEach, expect, test, vi } from "vitest";

import { SolidReaderBars } from "#lib/accessibility/solid-reader-bars.svelte.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import { memoryPreferenceStore } from "#lib/preferences/memory-preference-store.ts";

import { followSystemReducedTransparency } from "./system-reduced-transparency.ts";

const ELSEWHERE: readonly Platform[] = ["android", "linux", "macos", "windows"];

const WATCHING = { status: "ok", data: null } as const;

const root = document.documentElement;

function solidBars(): SolidReaderBars {
  return new SolidReaderBars(memoryPreferenceStore(), { drawn: undefined });
}

function reportingEach(
  reports: readonly boolean[],
): (onChange: (isReduced: boolean) => void) => Promise<typeof WATCHING> {
  return (onChange) => {
    reports.forEach(onChange);
    return Promise.resolve(WATCHING);
  };
}

afterEach(() => {
  delete root.dataset.transparency;
  delete root.dataset.readerBars;
  vi.restoreAllMocks();
});

test("draws the whole app and the reader's bars solid under iOS's Reduce Transparency", async () => {
  const bars = solidBars();

  await followSystemReducedTransparency("ios", reportingEach([true]), bars);

  expect(root.dataset.transparency).toBe("reduced");
  expect(bars.isOn).toBe(true);
  expect(root.dataset.readerBars).toBe("solid");
});

test("draws glass again once Reduce Transparency is off", async () => {
  const bars = solidBars();

  await followSystemReducedTransparency(
    "ios",
    reportingEach([true, false]),
    bars,
  );

  expect(root.dataset.transparency).toBeUndefined();
  expect(bars.isOn).toBe(false);
  expect(root.dataset.readerBars).toBeUndefined();
});

test.each(ELSEWHERE)("watches nothing on %s", async (platform) => {
  const watch = vi.fn(reportingEach([true]));

  await followSystemReducedTransparency(platform, watch, solidBars());

  expect(watch).not.toHaveBeenCalled();
  expect(root.dataset.transparency).toBeUndefined();
});

test("reports a failed watch and keeps its glass", async () => {
  const reported = vi.spyOn(window, "reportError").mockReturnValue(undefined);
  const error = {
    code: "internal",
    message: "something went wrong inside the app",
  } as const;

  await followSystemReducedTransparency(
    "ios",
    () => Promise.resolve({ status: "error", error }),
    solidBars(),
  );

  expect(reported).toHaveBeenCalledWith(error);
  expect(root.dataset.transparency).toBeUndefined();
});
