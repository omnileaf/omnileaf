import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { allowPinchZoom, fitPinch } from "#lib/reader/pinch-zoom.ts";

const LOCKED =
  "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no";

let viewport: HTMLMetaElement;
let drawFrame: FrameRequestCallback | undefined;

beforeEach(() => {
  viewport = document.createElement("meta");
  viewport.name = "viewport";
  viewport.content = LOCKED;
  document.querySelector('meta[name="viewport"]')?.remove();
  document.head.append(viewport);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    drawFrame = callback;
    return 1;
  });
});

afterEach(() => {
  viewport.remove();
  vi.unstubAllGlobals();
  drawFrame = undefined;
});

test("lets the page be pinched again a frame after it fits it", () => {
  const lock = allowPinchZoom();
  const allowed = viewport.content;

  fitPinch();
  expect(viewport.content).toContain("maximum-scale=1");
  drawFrame?.(0);

  expect(viewport.content).toBe(allowed);
  lock();
});

test("keeps the scale locked when it is locked again before that frame", () => {
  const lock = allowPinchZoom();

  fitPinch();
  lock();
  drawFrame?.(0);

  expect(viewport.content).toBe(LOCKED);
});
