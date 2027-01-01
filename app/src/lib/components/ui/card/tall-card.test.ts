import { createRawSnippet } from "svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { TallCard } from "./index.ts";

const TALL_ROWS = 40;
const SHORT_ROWS = 2;
const RING = / 0px 0px 0px 1px/u;

const words = createRawSnippet(() => ({
  render: () => `<p style="block-size: 2000px">Omnileaf</p>`,
}));

beforeEach(async () => {
  await page.viewport(1280, 800);
  document.documentElement.dataset.theme = "light";
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function drawn(platform: Platform, rows: number): Promise<Element> {
  followCorePlatform(platform);
  const screen = await render(TallCard, {
    role: "group",
    "aria-label": "Books",
    class: "shadow-card-rest",
    rows,
    children: words,
  });
  return screen.getByRole("group", { name: "Books" }).element();
}

function blurredLayers(
  element: Element,
  part?: "::before" | "::after",
): string[] {
  return getComputedStyle(element, part)
    .boxShadow.split(/,\s*(?=rgb|oklab|color)/u)
    .filter((layer) => /px \d+px [1-9]\d*px -?\d+px$/u.test(layer));
}

test("draws no shadow as tall as the list on linux, only at its two short ends", async () => {
  const card = await drawn("linux", TALL_ROWS);
  const shadow = card.previousElementSibling;

  expect(RING.test(getComputedStyle(card).boxShadow)).toBe(false);
  expect(blurredLayers(card)).toEqual([]);
  for (const end of ["::before", "::after"] as const) {
    expect(shadow && blurredLayers(shadow, end)).toHaveLength(2);
    expect(shadow && getComputedStyle(shadow, end).boxShadow).toMatch(RING);
    expect(shadow && getComputedStyle(shadow, end).blockSize).toBe("96px");
  }
});

test("keeps the shadow out of reach of a pointer and of a screen reader", async () => {
  const shadow = (await drawn("linux", TALL_ROWS)).previousElementSibling;

  expect(shadow?.getAttribute("aria-hidden")).toBe("true");
  expect(shadow && getComputedStyle(shadow).pointerEvents).toBe("none");
});

test("gives a short list on linux the plain card's shadow", async () => {
  const card = await drawn("linux", SHORT_ROWS);

  expect(card.previousElementSibling).toBeNull();
  expect(blurredLayers(card)).toHaveLength(2);
});

test.each(["macos", "windows", "android", "ios"] as const)(
  "adds nothing around the card on %s",
  async (platform) => {
    const card = await drawn(platform, TALL_ROWS);

    expect(card.previousElementSibling).toBeNull();
    expect(card.parentElement?.className).toBe("");
  },
);
