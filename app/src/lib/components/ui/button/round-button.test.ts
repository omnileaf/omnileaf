import { createRawSnippet } from "svelte";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import Button from "./button.svelte";
import type { ButtonSize } from "./looks.ts";

const LONG_LABEL = "Choose another folder to read from";
const NARROW = "inline-size: 8rem";
const SIZES: readonly ButtonSize[] = ["small", "regular", "large"];

afterEach(() => {
  document.documentElement.style.removeProperty("--text-scale");
});

async function renderButton(
  platform: Platform,
  label: string,
  props: Record<string, unknown> = {},
): Promise<HTMLElement> {
  followCorePlatform(platform);
  await render(Button, {
    type: "button",
    children: createRawSnippet(() => ({
      render: () => `<span>${label}</span>`,
    })),
    ...props,
  });
  const button = page.getByRole("button").element();
  if (!(button instanceof HTMLElement)) {
    throw new Error("the button drew no element");
  }
  return button;
}

function heightOf(button: HTMLElement): number {
  return button.getBoundingClientRect().height;
}

function cornerOf(button: HTMLElement): number {
  return Number.parseFloat(getComputedStyle(button).borderTopLeftRadius);
}

for (const size of SIZES) {
  test(`rounds a ${size} Android button of several lines to half its height`, async () => {
    const button = await renderButton("android", LONG_LABEL, {
      size,
      style: NARROW,
    });
    const oneLine = Number.parseFloat(getComputedStyle(button).minHeight);

    expect(heightOf(button)).toBeGreaterThan(oneLine);
    await expect.poll(() => cornerOf(button)).toBe(heightOf(button) / 2);
  });
}

test("rounds an Android button its owner made taller to half its height", async () => {
  const button = await renderButton("android", "Add", {
    style: "block-size: 4rem",
  });

  expect(heightOf(button)).toBe(64);
  await expect.poll(() => cornerOf(button)).toBe(32);
});

test("keeps an Android button round as its text grows and shrinks again", async () => {
  const button = await renderButton("android", LONG_LABEL, {
    style: "inline-size: 18rem",
  });
  const before = heightOf(button);
  await expect.poll(() => cornerOf(button)).toBe(before / 2);

  document.documentElement.style.setProperty("--text-scale", "2");

  await expect.poll(() => heightOf(button)).toBeGreaterThan(before);
  await expect.poll(() => cornerOf(button)).toBe(heightOf(button) / 2);

  document.documentElement.style.removeProperty("--text-scale");

  await expect.poll(() => cornerOf(button)).toBe(before / 2);
});

test("shows a taller Android button round at once, without moving its corners there", async () => {
  const button = await renderButton("android", LONG_LABEL, { style: NARROW });
  await expect.poll(() => cornerOf(button)).toBe(heightOf(button) / 2);

  expect(button.getAnimations()).toEqual([]);
});

test("leaves an iOS button of several lines with its own corners", async () => {
  const button = await renderButton("ios", LONG_LABEL, { style: NARROW });
  const own = cornerOf(button);

  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);

  expect(button.style.getPropertyValue("--button-round")).toBe("");
  expect(cornerOf(button)).toBe(own);
});
