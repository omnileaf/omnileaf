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

test("follows what sits above the pager inside a wrapper that draws no box", async () => {
  const { screen, above, pager } = screenWithAPager();
  const wrapper = document.createElement("div");
  wrapper.dataset.pageWrapper = "";
  wrapper.style.display = "contents";
  wrapper.append(...screen.children);
  screen.append(wrapper);
  const place = new PagerPlace();
  const stop = place.follow(pager);
  await expect.poll(() => place.top).toBe(PADDING_PX + ABOVE_PX);

  above.style.blockSize = `${String(ABOVE_PX + GROWN_PX)}px`;
  await expect.poll(() => place.top).toBe(PADDING_PX + ABOVE_PX + GROWN_PX);
  const banner = document.createElement("div");
  banner.style.cssText = `flex-shrink:0;block-size:${String(GROWN_PX)}px`;
  wrapper.prepend(banner);

  await expect.poll(() => place.top).toBe(PADDING_PX + ABOVE_PX + 2 * GROWN_PX);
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

test("reads a new top before the observers run and keeps it while the pager is absent", () => {
  const { above, pager } = screenWithAPager();
  const place = new PagerPlace();
  place.track = pager;
  above.style.blockSize = `${String(ABOVE_PX + GROWN_PX)}px`;

  const liveTop = place.topNow();
  pager.remove();
  place.track = null;

  expect(liveTop).toBe(PADDING_PX + ABOVE_PX + GROWN_PX);
  expect(place.topNow()).toBe(liveTop);
});

test("measures a page's own height through resizes and ignores its translation", async () => {
  const { pager } = screenWithAPager();
  const slot = document.createElement("div");
  slot.style.blockSize = `${String(ABOVE_PX)}px`;
  slot.style.translate = `0 ${String(-SCROLLED_PX)}px`;
  pager.append(slot);
  const place = new PagerPlace();
  const stop = place.followPage("manga")(slot);
  await expect.poll(() => place.heightOf("manga")).toBe(ABOVE_PX);

  slot.style.blockSize = `${String(GROWN_PX)}px`;

  expect(place.heightNow("manga")).toBe(GROWN_PX);
  await expect.poll(() => place.heightOf("manga")).toBe(GROWN_PX);
  stop?.();
  expect(place.heightOf("manga")).toBeUndefined();
});
