import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import PageSliderHarness from "./PageSliderHarness.svelte";
import StripScrubberHarness from "./StripScrubberHarness.svelte";

const PHONE = { width: 390, height: 844 };

const UNREAD = [
  ["dark", "rgba(235, 235, 245, 0.3)"],
  ["light", "rgba(60, 60, 67, 0.3)"],
] as const;

async function openIphone(theme: "dark" | "light"): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform("ios");
  document.documentElement.dataset.theme = theme;
  await page.viewport(PHONE.width, PHONE.height);
}

function backgroundOf(element: Element | null | undefined): string {
  if (!element) {
    throw new Error("the slider drew no track");
  }
  return getComputedStyle(element).backgroundColor;
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test.each(UNREAD)(
  "draws the unread part of the iPhone's page slider in 30 percent ink in the %s look",
  async (theme, ink) => {
    await openIphone(theme);

    await render(PageSliderHarness, { platform: "ios" });

    const thumb = document.querySelector("[data-progress-thumb]");
    expect(backgroundOf(thumb?.previousElementSibling)).toBe(ink);
  },
);

test.each(UNREAD)(
  "draws the unread part of the iPhone's long strip slider in 30 percent ink in the %s look",
  async (theme, ink) => {
    await openIphone(theme);

    await render(StripScrubberHarness, { progress: 0.5 });

    expect(backgroundOf(document.querySelector("[data-scrubber-rest]"))).toBe(
      ink,
    );
  },
);
