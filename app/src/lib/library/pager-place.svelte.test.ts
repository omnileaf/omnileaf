import { afterEach, expect, test } from "vitest";

import { PagerPlace } from "./pager-place.svelte";

const SCREEN_PX = 400;
const PADDING_PX = 20;
const ABOVE_PX = 120;
const GROWN_PX = 50;
const SCROLLED_PX = 300;
const LANDS_AT_PX = 500;

interface Screen {
  readonly screen: HTMLElement;
  readonly above: HTMLElement;
  readonly pager: HTMLElement;
}

function screenWithAPager(): Screen {
  const screen = document.createElement("main");
  screen.style.cssText = `display:flex;flex-direction:column;overflow-y:auto;block-size:${String(SCREEN_PX)}px;padding-block:${String(PADDING_PX)}px;box-sizing:border-box`;
  const above = document.createElement("div");
  above.style.cssText = `flex-shrink:0;block-size:${String(ABOVE_PX)}px`;
  const pager = document.createElement("div");
  pager.style.cssText = "flex:1 0 auto;block-size:2000px";
  screen.append(above, pager);
  document.body.append(screen);
  return { screen, above, pager };
}

afterEach(() => {
  document.body.replaceChildren();
});

test("knows how far the pager sits below the screen's top and how much room is left under it", async () => {
  const { pager } = screenWithAPager();
  const place = new PagerPlace();

  const stop = place.follow(pager);

  await expect.poll(() => place.top).toBe(PADDING_PX + ABOVE_PX);
  expect(place.room).toBe(SCREEN_PX - 2 * PADDING_PX - ABOVE_PX);
  stop();
});

test("follows the screen's scroll", async () => {
  const { screen, pager } = screenWithAPager();
  const place = new PagerPlace();
  const stop = place.follow(pager);

  screen.scrollTop = SCROLLED_PX;

  await expect.poll(() => place.scrolled).toBe(SCROLLED_PX);
  stop();
});

test("moves the pager's top when what sits above it grows", async () => {
  const { above, pager } = screenWithAPager();
  const place = new PagerPlace();
  const stop = place.follow(pager);
  await expect.poll(() => place.top).toBe(PADDING_PX + ABOVE_PX);

  above.style.blockSize = `${String(ABOVE_PX + GROWN_PX)}px`;

  await expect.poll(() => place.top).toBe(PADDING_PX + ABOVE_PX + GROWN_PX);
  stop();
});

test("moves the pager's top when something new is put above it", async () => {
  const { screen, pager } = screenWithAPager();
  const place = new PagerPlace();
  const stop = place.follow(pager);
  await expect.poll(() => place.top).toBe(PADDING_PX + ABOVE_PX);
  const banner = document.createElement("div");
  banner.style.cssText = `flex-shrink:0;block-size:${String(GROWN_PX)}px`;

  screen.prepend(banner);

  await expect.poll(() => place.top).toBe(PADDING_PX + ABOVE_PX + GROWN_PX);
  stop();
});

test("shifts a page beside by the distance between this scroll and the one it lands on", async () => {
  const { screen, pager } = screenWithAPager();
  const place = new PagerPlace();
  const stop = place.follow(pager);
  screen.scrollTop = SCROLLED_PX;
  await expect.poll(() => place.scrolled).toBe(SCROLLED_PX);

  const shift = place.shiftToLanding(LANDS_AT_PX);

  expect(shift).toBe(SCROLLED_PX - LANDS_AT_PX);
  stop();
});
