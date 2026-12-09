import { afterEach, expect, test } from "vitest";
import { render } from "vitest-browser-svelte";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import PageSliderHarness from "./PageSliderHarness.svelte";

function touchMoveOn(target: Element): TouchEvent {
  const move = new TouchEvent("touchmove", { bubbles: true, cancelable: true });
  target.dispatchEvent(move);
  return move;
}

function rangeInput(): HTMLInputElement {
  const input = document.querySelector("input[type=range]");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("the page slider drew no range input");
  }
  return input;
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

for (const platform of [
  "android",
  "ios",
  "macos",
  "windows",
] as const satisfies readonly Platform[]) {
  test(`cancels the moves of a touch on the page slider on ${platform}, so Chromium starts no fling that swallows the next tap`, async () => {
    followCorePlatform(platform);
    await render(PageSliderHarness, { platform });

    expect(touchMoveOn(rangeInput()).defaultPrevented).toBe(true);
  });
}

test("leaves the moves of a touch beside the page slider alone", async () => {
  followCorePlatform("android");
  await render(PageSliderHarness, { platform: "android" });

  expect(touchMoveOn(document.body).defaultPrevented).toBe(false);
});
