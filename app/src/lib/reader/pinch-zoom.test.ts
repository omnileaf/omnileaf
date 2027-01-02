import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { allowPinchZoom, fitPinch } from "#lib/reader/pinch-zoom.ts";

const LOCKED =
  "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no";
const SLIGHTLY_PINCHED = 1.1;

let viewport: HTMLMetaElement;
let frames: FrameRequestCallback[] = [];

beforeEach(() => {
  viewport = document.createElement("meta");
  viewport.name = "viewport";
  viewport.content = LOCKED;
  document.querySelector('meta[name="viewport"]')?.remove();
  document.head.append(viewport);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    return frames.push(callback);
  });
});

afterEach(() => {
  viewport.remove();
  vi.unstubAllGlobals();
  frames = [];
});

function drawFrame(): void {
  for (const callback of frames.splice(0)) {
    callback(0);
  }
}

test("lets the page be pinched again a frame after it fits it", () => {
  const lock = allowPinchZoom();
  const allowed = viewport.content;

  fitPinch();
  expect(viewport.content).toContain("maximum-scale=1");
  drawFrame();

  expect(viewport.content).toBe(allowed);
  lock();
});

test("lets the page be pinched again after it was fitted twice in one frame", () => {
  const lock = allowPinchZoom();
  const allowed = viewport.content;

  fitPinch();
  fitPinch();
  drawFrame();

  expect(viewport.content).toBe(allowed);
  lock();
});

test("keeps the scale locked when it is locked again before that frame", async () => {
  const lock = allowPinchZoom();

  fitPinch();
  lock();
  await Promise.resolve();
  drawFrame();

  expect(viewport.content).toBe(LOCKED);
});

function isPinchAllowed(): boolean {
  return document.documentElement.dataset.pinchZoom !== undefined;
}

test("gives the page its own zoom setting back once no reader follows", async () => {
  const lock = allowPinchZoom();

  lock();
  await Promise.resolve();

  expect(viewport.content).toBe(LOCKED);
  expect(isPinchAllowed()).toBe(false);
});

test("leaves the zoom setting alone when the next reader takes over at once", async () => {
  const lock = allowPinchZoom();
  const allowed = viewport.content;
  const changes = new MutationObserver(() => undefined);
  changes.observe(viewport, { attributes: true });

  lock();
  const lockNext = allowPinchZoom();

  expect(changes.takeRecords()).toEqual([]);
  await Promise.resolve();
  expect(viewport.content).toBe(allowed);
  expect(isPinchAllowed()).toBe(true);

  lockNext();
  await Promise.resolve();
  expect(viewport.content).toBe(LOCKED);
  expect(isPinchAllowed()).toBe(false);
});

test("stays allowed through two readers that leave in one go", async () => {
  allowPinchZoom()();
  allowPinchZoom()();
  const lock = allowPinchZoom();
  await Promise.resolve();

  expect(isPinchAllowed()).toBe(true);
  lock();
  await Promise.resolve();
  expect(viewport.content).toBe(LOCKED);
});

test("fits a pinched page at once as its reader goes, so the next book opens at its own size", () => {
  const lock = allowPinchZoom();
  vi.stubGlobal("visualViewport", { scale: SLIGHTLY_PINCHED });

  lock();

  expect(viewport.content).toBe(LOCKED);
});
