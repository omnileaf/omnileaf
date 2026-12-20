import { expect, test } from "vitest";

import {
  BUILD_TARGET,
  NEWEST_ECMASCRIPT,
  OLDEST_CHROMIUM,
} from "./browser-floor.ts";

test("builds for the oldest Chromium and the WebKit Vite picks, not Firefox", () => {
  expect(BUILD_TARGET).toEqual([
    `chrome${String(OLDEST_CHROMIUM)}`,
    `edge${String(OLDEST_CHROMIUM)}`,
    "safari16.4",
    "ios16.4",
  ]);
});

test("a new oldest Chromium needs a new ECMAScript rule set and new probes in app.html", () => {
  expect([OLDEST_CHROMIUM, NEWEST_ECMASCRIPT]).toEqual([
    111,
    "flat/restrict-to-es2023",
  ]);
});
