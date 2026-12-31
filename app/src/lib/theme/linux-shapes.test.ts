import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

const DESKTOP = [1280, 800] as const;
const PILL = "9999px";

/** Each shape token with the length it resolves to on Linux, and on iOS and Android at the same width. */
const SHAPES = {
  "--radius-shadcn-button": { linux: PILL, ios: "8px", android: PILL },
  "--radius-control": { linux: "14px", ios: "10px", android: "10px" },
  "--radius-button": { linux: PILL, ios: "10px", android: "10px" },
  "--radius-small-control": { linux: PILL, ios: "8px", android: "8px" },
  "--radius-toast-action": { linux: PILL, ios: "4px", android: "4px" },
  "--radius-field": { linux: "22px", ios: "10px", android: "10px" },
  "--radius-search-field": { linux: "22px", ios: "14px", android: "14px" },
  "--select-radius": { linux: "22px", ios: "10px", android: "4px" },
  "--input-group-radius": { linux: "22px", ios: "10px", android: PILL },
  "--radius-card": { linux: "26px", ios: "12px", android: "12px" },
  "--card-radius": { linux: "26px", ios: "10px", android: "12px" },
  "--dialog-radius": { linux: "26px", ios: "10px", android: "28px" },
  "--menu-radius": { linux: "18px", ios: "14px", android: "4px" },
  "--popover-radius": { linux: "18px", ios: "14px", android: "12px" },
  "--toast-radius": { linux: "18px", ios: PILL, android: "8px" },
  "--radius-menu-item": { linux: "14px", ios: "6px", android: "0px" },
  "--radius-checkbox": { linux: "5px", ios: PILL, android: "2px" },
  "--native-radius-segmented": { linux: PILL, ios: "999px", android: "0px" },
  "--native-radius-segment-selected": {
    linux: PILL,
    ios: "999px",
    android: "20px",
  },
  "--radius-cover": { linux: "14px", ios: "6px", android: "6px" },
  "--label-badge-radius": { linux: PILL, ios: PILL, android: "8px" },
  "--empty-art-radius": { linux: "14px", ios: "10px", android: PILL },
  "--spacing-progress": { linux: "4px", ios: "8px", android: "8px" },
  "--spacing-progress-compact": { linux: "4px", ios: "6px", android: "6px" },
  "--spacing-toolbar": { linux: "60px", ios: "56px", android: "56px" },
  "--spacing-menu-item": { linux: "34px", ios: "32px", android: "48px" },
  "--radius-list": { linux: "26px", ios: "10px", android: "10px" },
  "--radius-alert": { linux: "18px", ios: "10px", android: "10px" },
  "--radius-row": { linux: "14px", ios: "8px", android: "8px" },
  "--radius-tile": { linux: "8px", ios: "10px", android: "10px" },
  "--spacing-settings-row": { linux: "60px", ios: "44px", android: "44px" },
  "--spacing-list-row": { linux: "16px", ios: "14px", android: "14px" },
  "--radius-list-cover": { linux: "8px", ios: "4px", android: "4px" },
  "--radius-result-cover": { linux: "8px", ios: "5px", android: "5px" },
  "--radius-quick-open-cover": { linux: "8px", ios: "3px", android: "3px" },
  "--radius-series-cover": { linux: "14px", ios: "6px", android: "6px" },
  "--radius-history-cover": { linux: "8px", ios: "5px", android: "5px" },
  "--radius-reader-thumbnail": { linux: "8px", ios: "4px", android: "4px" },
  "--spacing-setting-grid-row": { linux: "60px", ios: "48px", android: "48px" },
  "--spacing-radio-dot": { linux: "6px", ios: "8px", android: "10px" },
  "--native-spacing-switch-length": {
    linux: "44px",
    ios: "63px",
    android: "52px",
  },
  "--native-spacing-switch-thickness": {
    linux: "20px",
    ios: "28px",
    android: "32px",
  },
  "--native-spacing-switch-knob": {
    linux: "16px",
    ios: "24px",
    android: "16px",
  },
  "--native-spacing-switch-knob-length": {
    linux: "24px",
    ios: "37px",
    android: "16px",
  },
  "--native-spacing-switch-knob-on": {
    linux: "16px",
    ios: "24px",
    android: "24px",
  },
  "--native-spacing-switch-knob-on-length": {
    linux: "24px",
    ios: "37px",
    android: "24px",
  },
  "--native-spacing-switch-inset": { linux: "1px", ios: "2px", android: "6px" },
  "--native-spacing-switch-inset-on": {
    linux: "1px",
    ios: "2px",
    android: "2px",
  },
} as const;

function lengthOn(platform: Platform, token: string): string {
  followCorePlatform(platform);
  const probe = document.createElement("div");
  probe.style.borderStartStartRadius = `var(${token})`;
  document.body.append(probe);
  const length = getComputedStyle(probe).borderStartStartRadius;
  probe.remove();
  return length;
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

test.each(Object.entries(SHAPES))(
  "sizes %s for linux alone",
  async (token, { linux, ios, android }) => {
    await page.viewport(...DESKTOP);

    expect({
      linux: lengthOn("linux", token),
      ios: lengthOn("ios", token),
      android: lengthOn("android", token),
    }).toEqual({ linux, ios, android });
  },
);

test("gives no other desktop linux's shapes yet", async () => {
  await page.viewport(...DESKTOP);

  for (const platform of ["macos", "windows"] as const) {
    expect(lengthOn(platform, "--radius-cover")).toBe("6px");
    expect(lengthOn(platform, "--spacing-setting-grid-row")).toBe("48px");
    expect(lengthOn(platform, "--card-radius")).not.toBe("26px");
  }
});
