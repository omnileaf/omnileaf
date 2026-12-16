import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import SeriesSkeleton from "./SeriesSkeleton.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 700, height: 1000 };

async function blocksOn(platform: Platform): Promise<readonly DOMRect[]> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  await render(SeriesSkeleton);
  return [...document.querySelectorAll('[data-slot="skeleton"]')].map((block) =>
    block.getBoundingClientRect(),
  );
}

beforeEach(async () => {
  document.documentElement.dataset.theme = "light";
  await page.viewport(PHONE.width, PHONE.height);
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("sets Android's loading page as the cover beside four lines, the actions, the card and the books", async () => {
  const blocks = await blocksOn("android");

  const [cover, firstLine] = blocks;
  expect(blocks.map(({ height }) => Math.round(height))).toEqual([
    168, 24, 16, 16, 12, 40, 40, 64, 148, 18, 14, 18, 14,
  ]);
  expect(cover?.width).toBe(112);
  expect(firstLine?.left).toBeGreaterThanOrEqual(cover?.right ?? Infinity);
  expect(firstLine?.top).toBeLessThan(cover?.bottom ?? 0);
});

test("stands in for Android's Tags and Mark read as two 40px circles at the page's start, 8px apart", async () => {
  const blocks = await blocksOn("android");
  const [cover, , , , , tags, mark] = blocks;
  const circles = [
    ...document.querySelectorAll<HTMLElement>('[data-slot="skeleton"]'),
  ].slice(5, 7);

  expect({
    tags: [tags?.width, tags?.height, tags?.left],
    mark: [mark?.width, mark?.height, mark?.top],
    gap: (mark?.left ?? 0) - (tags?.right ?? 0),
    round: circles.map(
      (circle) =>
        Number.parseFloat(getComputedStyle(circle).borderTopLeftRadius) >= 20,
    ),
  }).toEqual({
    tags: [40, 40, cover?.left],
    mark: [40, 40, tags?.top],
    gap: 8,
    round: [true, true],
  });
});

test("keeps the centred cover on an iPhone's loading page", async () => {
  const [cover] = await blocksOn("ios");

  expect((cover?.left ?? 0) + (cover?.width ?? 0) / 2).toBeCloseTo(
    PHONE.width / 2,
    0,
  );
});

test("keeps the loading page as it was on an Android tablet", async () => {
  await page.viewport(TABLET.width, TABLET.height);

  const [cover] = await blocksOn("android");

  expect(cover?.width).not.toBe(112);
});
