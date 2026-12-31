import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1280, height: 800 };

const INHERITED_TRACKING = "3px";

/** Chromium reports a zero tracking as normal. */
const ZERO = "normal";

/** Each generic size the Android phone draws, with Material's tracking for its regular and its medium weight. */
const PHONE_ROLES = [
  { size: "text-reader-thumbnail", regular: "0.5px", medium: "0.5px" },
  { size: "text-cover-title-tiny", regular: "0.5px", medium: "0.5px" },
  { size: "text-badge", regular: "0.5px", medium: "0.5px" },
  { size: "text-overline", regular: "0.5px", medium: "0.5px" },
  { size: "text-caption", regular: "0.4px", medium: "0.5px" },
  { size: "text-cover-title-small", regular: "0.4px", medium: "0.5px" },
  { size: "text-code", regular: "0.4px", medium: "0.5px" },
  { size: "text-label", regular: "0.25px", medium: "0.1px" },
  { size: "text-small", regular: "0.25px", medium: "0.1px" },
  { size: "text-reading-small", regular: "0.25px", medium: "0.1px" },
  { size: "text-dialog-body", regular: "0.25px", medium: "0.1px" },
  { size: "text-cover-title-wide", regular: "0.25px", medium: "0.1px" },
  { size: "text-body", regular: "0.5px", medium: "0.15px" },
  { size: "text-step-body", regular: "0.5px", medium: "0.15px" },
  { size: "text-bar-title", regular: ZERO, medium: ZERO },
  { size: "text-heading", regular: ZERO, medium: ZERO },
  { size: "text-headline", regular: ZERO, medium: ZERO },
  { size: "text-timer", regular: ZERO, medium: ZERO },
  { size: "text-problem-title", regular: ZERO, medium: ZERO },
  { size: "text-series-title", regular: ZERO, medium: ZERO },
  { size: "text-app-name", regular: ZERO, medium: ZERO },
  { size: "text-crash-screen-title", regular: ZERO, medium: ZERO },
  { size: "text-display", regular: ZERO, medium: ZERO },
  { size: "text-welcome-title", regular: ZERO, medium: ZERO },
] as const;

/** Sizes Material has no role for; they keep inheriting on the phone too. */
const SIZES_WITHOUT_A_ROLE = [
  "text-detail",
  "text-footnote",
  "text-callout",
  "text-lead",
  "text-title",
  "text-group-title",
] as const;

/** The iPhone and iPad's body text, the one size here with a tracking of Apple's own. */
const IOS_BODY = "text-body";
const IOS_BODY_TRACKING = "-0.43px";

const OTHER_LOOKS: readonly {
  readonly name: string;
  readonly platform: Platform;
  readonly screen: { readonly width: number; readonly height: number };
}[] = [
  { name: "the iPhone", platform: "ios", screen: PHONE },
  { name: "the iPad", platform: "ios", screen: TABLET },
  { name: "the macOS desktop", platform: "macos", screen: DESKTOP },
  { name: "the Windows desktop", platform: "windows", screen: DESKTOP },
  { name: "the Linux desktop", platform: "linux", screen: DESKTOP },
];

afterEach(() => {
  document.documentElement.style.removeProperty("--text-scale");
  document.documentElement.style.removeProperty("--system-font-scale");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.boldText;
  document.body.replaceChildren();
});

async function trackingOf(
  platform: Platform,
  screen: { readonly width: number; readonly height: number },
  className: string,
): Promise<string> {
  await page.viewport(screen.width, screen.height);
  followCorePlatform(platform);
  const parent = document.createElement("div");
  parent.style.letterSpacing = INHERITED_TRACKING;
  const text = document.createElement("p");
  text.className = className;
  text.textContent = "Sample Series 04";
  parent.append(text);
  document.body.replaceChildren(parent);
  return getComputedStyle(text).letterSpacing;
}

test.each(PHONE_ROLES)(
  "draws $size in its Material role's tracking on every Android window",
  async ({ size, regular, medium }) => {
    for (const screen of [PHONE, TABLET, DESKTOP]) {
      expect(
        [
          await trackingOf("android", screen, size),
          await trackingOf("android", screen, `${size} font-medium`),
          await trackingOf("android", screen, `${size} font-semibold`),
        ],
        String(screen.width),
      ).toEqual([regular, medium, medium]);
    }
  },
);

test("keeps a regular text's role when Bold text raises every weight on an Android phone", async () => {
  document.documentElement.dataset.boldText = "";

  expect([
    await trackingOf("android", PHONE, "text-body"),
    await trackingOf("android", PHONE, "text-body font-medium"),
  ]).toEqual(["0.5px", "0.15px"]);
});

test.each(["--text-scale", "--system-font-scale"])(
  "grows an Android phone's tracking with the text when %s is 1.3, as Material's sp does",
  async (scale) => {
    document.documentElement.style.setProperty(scale, "1.3");

    expect([
      await trackingOf("android", PHONE, "text-body"),
      await trackingOf("android", PHONE, "text-small"),
      await trackingOf("android", PHONE, "text-caption font-medium"),
    ]).toEqual(["0.65px", "0.325px", "0.65px"]);
  },
);

test("lets a tracking class beside the size win on an Android phone", async () => {
  document.documentElement.style.setProperty("--text-scale", "2");
  document.documentElement.style.setProperty("--system-font-scale", "1.3");

  expect(
    await trackingOf("android", PHONE, "text-body tracking-native-tab-label"),
  ).toBe("0.26px");
});

test("keeps iOS's negative native tracking at large text sizes", async () => {
  document.documentElement.style.setProperty("--text-scale", "2");

  expect(await trackingOf("ios", PHONE, "tracking-native-row-subtitle")).toBe(
    "-0.23px",
  );
});

test.each(SIZES_WITHOUT_A_ROLE)(
  "leaves %s inheriting its tracking on every Android window",
  async (size) => {
    for (const screen of [PHONE, TABLET, DESKTOP]) {
      expect(await trackingOf("android", screen, size)).toBe(
        INHERITED_TRACKING,
      );
    }
  },
);

test.each(OTHER_LOOKS)(
  "leaves every size without a tracking of its own inheriting it on $name",
  async ({ platform, screen }) => {
    const sizes = [
      ...PHONE_ROLES.map(({ size }) => size),
      ...SIZES_WITHOUT_A_ROLE,
    ];
    const drawn = [];
    const expected = [];
    for (const size of sizes) {
      const tracking =
        platform === "ios" && size === IOS_BODY
          ? IOS_BODY_TRACKING
          : INHERITED_TRACKING;
      expected.push([size, tracking, tracking]);
      drawn.push([
        size,
        await trackingOf(platform, screen, size),
        await trackingOf(platform, screen, `${size} font-medium`),
      ]);
    }

    expect(drawn).toEqual(expected);
  },
);
