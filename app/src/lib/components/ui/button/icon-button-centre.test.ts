import { createRawSnippet } from "svelte";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import Button from "./button.svelte";
import type { ButtonSize, ButtonVariant } from "./looks.ts";

const PLATFORMS: readonly Platform[] = [
  "android",
  "ios",
  "linux",
  "macos",
  "windows",
];
const VARIANTS: readonly ButtonVariant[] = [
  "primary",
  "secondary",
  "outline",
  "plain",
  "destructive",
  "link",
];
const SIZES: readonly ButtonSize[] = ["small", "regular", "large"];
const SHAPES = {
  "at its own size": "",
  "as large as a finger needs":
    "min-block-touch-target min-inline-touch-target",
} as const;
const TOLERANCE_PX = 0.5;

const icon = createRawSnippet(() => ({
  render: () => '<svg width="16" height="16" viewBox="0 0 16 16"></svg>',
}));

/** How far the icon's middle stands from the button's, across and down. */
function offsetsOf(button: Element): [number, number] {
  const drawn = button.querySelector("svg");
  if (drawn === null) {
    throw new Error("the button drew no icon");
  }
  const outer = button.getBoundingClientRect();
  const inner = drawn.getBoundingClientRect();
  return [
    inner.x + inner.width / 2 - (outer.x + outer.width / 2),
    inner.y + inner.height / 2 - (outer.y + outer.height / 2),
  ];
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

for (const platform of PLATFORMS) {
  for (const [shape, sized] of Object.entries(SHAPES)) {
    test(`centres the icon in every icon-only button ${shape} on ${platform}`, async () => {
      followCorePlatform(platform);
      for (const variant of VARIANTS) {
        for (const size of SIZES) {
          await render(Button, {
            variant,
            size,
            iconOnly: true,
            label: `${variant} ${size}`,
            type: "button",
            class: sized,
            children: icon,
          });
        }
      }

      const offCentre = page
        .getByRole("button")
        .elements()
        .map((button) => ({
          name: button.getAttribute("aria-label"),
          offsets: offsetsOf(button),
        }))
        .filter(({ offsets }) =>
          offsets.some((offset) => Math.abs(offset) > TOLERANCE_PX),
        );

      expect(offCentre).toEqual([]);
    });
  }
}
