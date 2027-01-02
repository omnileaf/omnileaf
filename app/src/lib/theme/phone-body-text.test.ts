import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1280, height: 800 };
const IOS_BODY = { size: "17px", line: "22px" };
const EVERYONE_ELSES_BODY = { size: "16px", line: "24px" };

const LOOKS: readonly {
  readonly name: string;
  readonly platform: Platform;
  readonly screen: { readonly width: number; readonly height: number };
  readonly body: typeof IOS_BODY;
}[] = [
  { name: "an iPhone", platform: "ios", screen: PHONE, body: IOS_BODY },
  { name: "an iPad", platform: "ios", screen: TABLET, body: IOS_BODY },
  {
    name: "an Android phone",
    platform: "android",
    screen: PHONE,
    body: EVERYONE_ELSES_BODY,
  },
  {
    name: "an Android tablet",
    platform: "android",
    screen: TABLET,
    body: EVERYONE_ELSES_BODY,
  },
  {
    name: "macOS",
    platform: "macos",
    screen: DESKTOP,
    body: EVERYONE_ELSES_BODY,
  },
  {
    name: "Windows",
    platform: "windows",
    screen: DESKTOP,
    body: EVERYONE_ELSES_BODY,
  },
  {
    name: "Linux",
    platform: "linux",
    screen: DESKTOP,
    body: EVERYONE_ELSES_BODY,
  },
];

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty("--text-scale");
  document.body.replaceChildren();
});

test.each(LOOKS)(
  "draws body text at $body.size on $body.line lines on $name",
  async ({ platform, screen, body }) => {
    await page.viewport(screen.width, screen.height);
    followCorePlatform(platform);
    const text = document.createElement("p");
    text.className = "text-body";
    text.textContent = "Sample Series 04";
    document.body.replaceChildren(text);
    const drawn = getComputedStyle(text);

    expect({ size: drawn.fontSize, line: drawn.lineHeight }).toEqual(body);
  },
);

test.each([
  { platform: "ios", textScale: 1, size: "16px", line: "24px" },
  { platform: "ios", textScale: 2, size: "32px", line: "48px" },
  { platform: "android", textScale: 1, size: "16px", line: "24px" },
  { platform: "android", textScale: 2, size: "32px", line: "48px" },
] as const)(
  "grows $platform's button that names no size of its own at $textScale times the text",
  async ({ platform, textScale, size, line }) => {
    await page.viewport(PHONE.width, PHONE.height);
    followCorePlatform(platform);
    document.documentElement.style.setProperty(
      "--text-scale",
      String(textScale),
    );
    const button = document.createElement("button");
    button.textContent = "Add a folder";
    document.body.replaceChildren(button);
    const drawn = getComputedStyle(button);

    expect({ size: drawn.fontSize, line: drawn.lineHeight }).toEqual({
      size,
      line,
    });
  },
);
