import { expect, test } from "vitest";

import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";

import { autoScrollLook } from "./auto-scroll-look.ts";
import { jumpListPhoneLook } from "./jump-list-look.ts";
import { quickSettingLook } from "./quick-setting.ts";
import { floatsReaderBars, READER_BUTTON, readerButton } from "./reader-bar.ts";

const SCREENS = [
  { platform: "ios", width: "compact", screen: "iPhone" },
  { platform: "android", width: "compact", screen: "Android phone" },
  { platform: "ios", width: "medium", screen: "iPad" },
  { platform: "android", width: "medium", screen: "Android tablet" },
  { platform: "macos", width: "compact", screen: "narrow Mac window" },
  { platform: "windows", width: "expanded", screen: "Windows desktop" },
  { platform: "linux", width: "compact", screen: "narrow Linux window" },
] as const satisfies readonly {
  platform: Platform;
  width: WidthClass;
  screen: string;
}[];

const PHONES = new Set(["iPhone", "Android phone"]);
const FLOATING = new Set(["iPhone", "iPad"]);

test.each(SCREENS)(
  "floats the reader's bars on the $screen only if it is an iPhone or an iPad",
  ({ platform, screen }) => {
    expect(floatsReaderBars(platform)).toBe(FLOATING.has(screen));
  },
);

const OWN_LOOKS = new Set([...PHONES, ...FLOATING, "Windows desktop"]);

test.each(SCREENS)(
  "keeps today's reader buttons on the $screen unless it has a look of its own",
  ({ platform, width, screen }) => {
    expect(readerButton(platform, width) === READER_BUTTON).toBe(
      !OWN_LOOKS.has(screen),
    );
  },
);

test("draws Windows's reader buttons as command bar buttons whatever the window's width", () => {
  for (const width of ["compact", "medium", "expanded"] as const) {
    expect(readerButton("windows", width)).not.toBe(READER_BUTTON);
  }
});

test("draws the iPhone's and the Android phone's reader buttons each their own way", () => {
  expect(readerButton("ios", "compact")).not.toBe(
    readerButton("android", "compact"),
  );
});

test.each(SCREENS)(
  "draws quick settings as toolbar items on the $screen only if it is an iPhone or an iPad",
  ({ platform, width, screen }) => {
    expect(quickSettingLook(platform, width).toggleLabel === "sr-only").toBe(
      FLOATING.has(screen),
    );
  },
);

test.each(SCREENS)(
  "gives Jump to a book its phone look on the $screen only if it is a phone",
  ({ platform, width, screen }) => {
    const look = jumpListPhoneLook(platform, width);

    expect(look !== undefined).toBe(PHONES.has(screen));
  },
);

test.each(SCREENS)(
  "draws auto scroll as Material's floating toolbar on the $screen only if it is an Android phone",
  ({ platform, width, screen }) => {
    expect(autoScrollLook(platform, width).toggleAt === "start").toBe(
      screen === "Android phone",
    );
  },
);
