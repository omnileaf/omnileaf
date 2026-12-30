import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import PageSliderHarness from "./PageSliderHarness.svelte";

const PHONE = { width: 390, height: 844 };

async function openSlider(): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform("ios");
  await page.viewport(PHONE.width, PHONE.height);
  await render(PageSliderHarness, { platform: "ios" });
}

function thumb(): HTMLElement {
  const element = document.querySelector("[data-progress-thumb]");
  if (!(element instanceof HTMLElement)) {
    throw new Error("the slider drew no thumb");
  }
  return element;
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

test("draws the iPhone's page slider thumb as a 38 by 24 white pill", async () => {
  await openSlider();

  const box = thumb().getBoundingClientRect();

  expect([box.width, box.height]).toEqual([38, 24]);
  expect(getComputedStyle(thumb()).backgroundColor).toBe(
    resolvedColour("oklch(1 0 0)", "backgroundColor"),
  );
});

test("runs the iPhone's slider fill to the middle of its thumb on a 6 track", async () => {
  await openSlider();
  const track = thumb().previousElementSibling;
  const fill = track?.firstElementChild;
  if (!(track instanceof HTMLElement) || !(fill instanceof HTMLElement)) {
    throw new Error("the slider drew no track");
  }

  const pill = thumb().getBoundingClientRect();

  expect(track.getBoundingClientRect().height).toBe(6);
  expect(fill.getBoundingClientRect().right).toBeCloseTo(
    pill.left + pill.width / 2,
    0,
  );
});
