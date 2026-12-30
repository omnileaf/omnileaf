import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";

import type { Platform } from "#lib/ipc/bindings.ts";

import { followCorePlatform } from "./platform";
import { phoneOrTablet, ThisDevice } from "./this-device.svelte";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const IPAD =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const PHONE_ON_ITS_SIDE = { width: 874, height: 402 };
const TABLET = { width: 820, height: 1180 };
const NARROW_WINDOW = { width: 400, height: 800 };

afterEach(() => {
  vi.restoreAllMocks();
  delete document.documentElement.dataset.platform;
});

test.each([
  ["an iPhone on its side", IPHONE, PHONE_ON_ITS_SIDE, "phone"],
  ["an iPad", IPAD, TABLET, "tablet"],
  ["an iPad in a narrow window", IPAD, NARROW_WINDOW, "tablet"],
] as const)("calls %s what it is", async (_name, userAgent, size, word) => {
  await page.viewport(size.width, size.height);
  followCorePlatform("ios");
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);

  expect(new ThisDevice().word).toBe(word);
  expect(
    phoneOrTablet(
      () => "phone",
      () => "tablet",
    ),
  ).toBe(word);
});

test.each<Platform>(["linux", "macos", "windows"])(
  "calls a narrow window on %s a computer's",
  async (platform) => {
    await page.viewport(400, 800);
    followCorePlatform(platform);

    expect(new ThisDevice().word).toBe("computer");
  },
);
