import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import KeyHints from "./KeyHints.svelte";

const WIDE = { width: 1280, height: 800 } as const;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

test.each([
  [
    "linux",
    ["↑ ↓ to move", "Enter to open", "Ctrl K for quick open, anywhere"],
  ],
  [
    "windows",
    ["↑ ↓ to move", "Enter to open", "Ctrl K for quick open, anywhere"],
  ],
  ["macos", ["↑ ↓ to move", "↩ to open", "⌘ K for quick open, anywhere"]],
  ["android", []],
] as const)(
  "names the keys Search answers to on %s: %j",
  async (platform, hints) => {
    followCorePlatform(platform);
    await page.viewport(WIDE.width, WIDE.height);
    const screen = await render(KeyHints, { platform });

    expect(
      [...screen.container.querySelectorAll("span")]
        .filter((hint) => hint.checkVisibility())
        .map((hint) => hint.textContent.trim()),
    ).toEqual(hints);
  },
);
