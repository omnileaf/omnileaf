import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1280, height: 800 };

/** Material's elevation levels as Chromium reports them. */
const LEVEL = {
  1: "rgba(0, 0, 0, 0.3) 0px 1px 2px 0px, rgba(0, 0, 0, 0.15) 0px 1px 3px 1px",
  2: "rgba(0, 0, 0, 0.3) 0px 1px 2px 0px, rgba(0, 0, 0, 0.15) 0px 2px 6px 2px",
  3: "rgba(0, 0, 0, 0.3) 0px 1px 3px 0px, rgba(0, 0, 0, 0.15) 0px 4px 8px 3px",
} as const;

const SMALL =
  "rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px";
const MEDIUM =
  "rgba(0, 0, 0, 0.1) 0px 4px 6px -1px, rgba(0, 0, 0, 0.1) 0px 2px 4px -2px";
const LARGE =
  "rgba(0, 0, 0, 0.1) 0px 10px 15px -3px, rgba(0, 0, 0, 0.1) 0px 4px 6px -4px";
const LINUX_RING = "oklch(0.148 0.004 228.8 / 0.05) 0px 0px 0px 1px";
const IOS_GLASS =
  "rgba(0, 0, 0, 0.16) 0px 8px 28px 0px, rgba(0, 0, 0, 0.08) 0px 1px 3px 0px";
const MACOS_MENU =
  "rgba(0, 0, 0, 0.22) 0px 10px 30px 0px, rgba(0, 0, 0, 0.12) 0px 0px 0px 0.5px";
const MACOS_COVER =
  "rgba(0, 0, 0, 0.05) 0px 0px 0px 0.5px, rgba(0, 0, 0, 0.25) 0px 8px 48px 0px";
const WINDOWS_FLYOUT = "rgba(0, 0, 0, 0.14) 0px 8px 16px 0px";

/** Each lifted surface's shadow class, with the level the Android phone's boards draw it at. */
const SURFACES = [
  { surface: "a series cover", shadow: "shadow-native-series-cover", level: 2 },
  { surface: "a card at rest", shadow: "shadow-card-rest", level: 1 },
  { surface: "a reader guide card", shadow: "shadow-reader-glass", level: 1 },
  { surface: "a menu or popover", shadow: "shadow-menu", level: 2 },
  { surface: "a dialog", shadow: "shadow-dialog", level: 3 },
] as const;

const OTHER_LOOKS: readonly {
  readonly name: string;
  readonly platform: Platform;
  readonly screen: { readonly width: number; readonly height: number };
  readonly drawn: readonly string[];
}[] = [
  {
    name: "the Android tablet",
    platform: "android",
    screen: TABLET,
    drawn: [LARGE, SMALL, LARGE, MEDIUM, LEVEL[3]],
  },
  {
    name: "the iPhone",
    platform: "ios",
    screen: PHONE,
    drawn: [LARGE, SMALL, LARGE, IOS_GLASS, LARGE],
  },
  {
    name: "the iPad",
    platform: "ios",
    screen: TABLET,
    drawn: [LARGE, SMALL, LARGE, IOS_GLASS, LARGE],
  },
  {
    name: "the macOS desktop",
    platform: "macos",
    screen: DESKTOP,
    drawn: [MACOS_COVER, SMALL, LARGE, MACOS_MENU, MACOS_MENU],
  },
  {
    name: "the Windows desktop",
    platform: "windows",
    screen: DESKTOP,
    drawn: [LARGE, SMALL, LARGE, WINDOWS_FLYOUT, WINDOWS_FLYOUT],
  },
  {
    name: "the Linux desktop",
    platform: "linux",
    screen: DESKTOP,
    drawn: [
      LARGE,
      `${LINUX_RING}, ${MEDIUM}`,
      LARGE,
      `${LINUX_RING}, ${LARGE}`,
      `${LINUX_RING}, ${LARGE}`,
    ],
  },
];

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function shadowOf(
  platform: Platform,
  screen: { readonly width: number; readonly height: number },
  className: string,
  nestedTheme?: "dark",
): Promise<string> {
  await page.viewport(screen.width, screen.height);
  followCorePlatform(platform);
  const surface = document.createElement("div");
  surface.className = className;
  if (nestedTheme === undefined) {
    document.body.replaceChildren(surface);
  } else {
    const themed = document.createElement("div");
    themed.dataset.theme = nestedTheme;
    themed.append(surface);
    document.body.replaceChildren(themed);
  }
  return drawnLayers(getComputedStyle(surface).boxShadow);
}

/** Tailwind writes empty ring layers before a shadow; only the drawn layers matter. */
function drawnLayers(shadow: string): string {
  return shadow
    .split(/,(?![^(]*\))/)
    .map((layer) => layer.trim())
    .filter((layer) => layer !== "rgba(0, 0, 0, 0) 0px 0px 0px 0px")
    .join(", ");
}

test.each(SURFACES)(
  "lifts $surface to Material's level $level on an Android phone, light and dark",
  async ({ shadow, level }) => {
    document.documentElement.dataset.theme = "light";
    const light = await shadowOf("android", PHONE, shadow);
    document.documentElement.dataset.theme = "dark";
    const dark = await shadowOf("android", PHONE, shadow);

    expect([light, dark]).toEqual([LEVEL[level], LEVEL[level]]);
  },
);

test.each(SURFACES)(
  "keeps $surface at level $level inside an Android phone reader's own dark controls",
  async ({ shadow, level }) => {
    document.documentElement.dataset.theme = "light";

    expect(await shadowOf("android", PHONE, shadow, "dark")).toBe(LEVEL[level]);
  },
);

test.each(OTHER_LOOKS)(
  "draws each lifted surface's own shadow on $name",
  async ({ platform, screen, drawn }) => {
    document.documentElement.dataset.theme = "light";
    const shadows = [];
    for (const { shadow } of SURFACES) {
      shadows.push(await shadowOf(platform, screen, shadow));
    }

    expect(shadows).toEqual(drawn);
  },
);
