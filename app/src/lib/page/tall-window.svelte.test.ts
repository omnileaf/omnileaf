import { flushSync } from "svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";

import { KEYBOARD_SHOWN_MARK } from "./keyboard-inset";
import { TallWindow } from "./tall-window";

/** Vitest answers a new size before the page hears of it. */
async function resizeTo(width: number, height: number): Promise<void> {
  const isSame = innerWidth === width && innerHeight === height;
  const heard = isSame
    ? Promise.resolve()
    : new Promise((resolve) => {
        addEventListener("resize", resolve, { once: true });
      });
  await page.viewport(width, height);
  await heard;
}

function showKeyboard(isShown: boolean): void {
  document.documentElement.toggleAttribute(KEYBOARD_SHOWN_MARK, isShown);
}

beforeEach(async () => {
  await resizeTo(800, 1280);
});

afterEach(() => {
  showKeyboard(false);
});

test("stays tall while the keyboard shortens the window and once it has gone", async () => {
  const seen: boolean[] = [];
  const tall = new TallWindow();
  const stop = $effect.root(() => {
    $effect.pre(() => {
      seen.push(tall.current);
    });
  });
  flushSync();

  showKeyboard(true);
  await resizeTo(800, 500);
  flushSync();
  showKeyboard(false);
  flushSync();
  await resizeTo(800, 1280);
  flushSync();
  stop();

  expect(seen).toEqual([true]);
});

test("stays low while the keyboard shows over a window that was low before", async () => {
  await resizeTo(800, 500);
  const tall = new TallWindow();

  showKeyboard(true);
  await resizeTo(800, 300);

  expect(tall.current).toBe(false);
});

test("follows a window made low and tall again without the keyboard", async () => {
  const seen: boolean[] = [];
  const tall = new TallWindow();
  const stop = $effect.root(() => {
    $effect.pre(() => {
      seen.push(tall.current);
    });
  });
  flushSync();

  await resizeTo(800, 500);
  flushSync();
  await resizeTo(800, 1280);
  flushSync();
  stop();

  expect(seen).toEqual([true, false, true]);
});

test("takes a page first drawn over the keyboard for a tall one", async () => {
  showKeyboard(true);
  await resizeTo(800, 500);

  expect(new TallWindow().current).toBe(true);
});
