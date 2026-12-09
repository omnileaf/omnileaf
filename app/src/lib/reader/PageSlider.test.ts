import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import PageSliderHarness from "./PageSliderHarness.svelte";

function touchMoveOn(target: Element): TouchEvent {
  const move = new TouchEvent("touchmove", { bubbles: true, cancelable: true });
  target.dispatchEvent(move);
  return move;
}

function rangeInput(): HTMLInputElement {
  const input = document.querySelector("input[type=range]");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("the page slider drew no range input");
  }
  return input;
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

for (const platform of [
  "android",
  "ios",
  "macos",
  "windows",
] as const satisfies readonly Platform[]) {
  test(`cancels the moves of a touch on the page slider on ${platform}, so Chromium starts no fling that swallows the next tap`, async () => {
    followCorePlatform(platform);
    await render(PageSliderHarness, { platform });

    expect(touchMoveOn(rangeInput()).defaultPrevented).toBe(true);
  });
}

test("leaves the moves of a touch beside the page slider alone", async () => {
  followCorePlatform("android");
  await render(PageSliderHarness, { platform: "android" });

  expect(touchMoveOn(document.body).defaultPrevented).toBe(false);
});

const SHOWN_PAGE = 4;
const PAGE_COUNT = 30;

async function openSlider(): Promise<{
  onSeek: ReturnType<typeof vi.fn>;
  onAim: ReturnType<typeof vi.fn>;
}> {
  followCorePlatform("android");
  await page.viewport(400, 800);
  const onSeek = vi.fn();
  const onAim = vi.fn();
  await render(PageSliderHarness, { platform: "android", onSeek, onAim });
  return { onSeek, onAim };
}

function pointAlong(share: number): { clientX: number; clientY: number } {
  const root = rangeInput().closest("[data-slider-root]");
  if (!(root instanceof HTMLElement)) {
    throw new Error("the page slider drew no root");
  }
  const box = root.getBoundingClientRect();
  return {
    clientX: box.left + box.width * share,
    clientY: box.top + box.height / 2,
  };
}

const FINGER = 1;
const OTHER_FINGER = 2;

function pointer(
  target: EventTarget,
  type: string,
  share: number,
  pointerId = FINGER,
): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId,
      pointerType: "touch",
      ...pointAlong(share),
    }),
  );
}

function pressAt(share: number): void {
  pointer(rangeInput(), "pointerdown", share);
}

function moveTo(share: number): void {
  pointer(document, "pointermove", share);
}

function letGoAt(share: number, pointerId = FINGER): void {
  pointer(document, "pointerup", share, pointerId);
}

function cancelTheTouch(): void {
  window.dispatchEvent(
    new PointerEvent("pointercancel", { bubbles: true, pointerId: FINGER }),
  );
}

function pageAimedAt(): number {
  return Number(rangeInput().getAttribute("aria-valuetext")?.match(/\d+/)?.[0]);
}

test("keeps the open page while the slider is dragged and opens the page it is let go on", async () => {
  const { onSeek, onAim } = await openSlider();

  pressAt(0.1);
  moveTo(0.5);
  moveTo(0.9);
  await expect.poll(pageAimedAt).toBeGreaterThan(SHOWN_PAGE);
  const aimed = pageAimedAt();

  expect(onSeek).not.toHaveBeenCalled();
  expect(onAim).toHaveBeenLastCalledWith(aimed - 1);
  letGoAt(0.9);

  expect(onSeek.mock.calls).toEqual([[aimed - 1]]);
  expect(onAim).toHaveBeenLastCalledWith(undefined);
});

test("opens the page tapped on the track", async () => {
  const { onSeek } = await openSlider();

  pressAt(0.5);
  letGoAt(0.5);

  expect(onSeek).toHaveBeenCalledTimes(1);
  expect(onSeek.mock.calls[0]?.[0]).toBeGreaterThan(SHOWN_PAGE);
});

test("opens nothing when a drag is let go on the open page", async () => {
  const { onSeek } = await openSlider();
  const open = (SHOWN_PAGE - 1) / (PAGE_COUNT - 1);
  pressAt(0.5);
  moveTo(0.8);

  moveTo(open);
  letGoAt(open);

  expect(onSeek).not.toHaveBeenCalled();
  await expect.poll(pageAimedAt).toBe(SHOWN_PAGE);
});

test("opens the page a drag comes back to on the track, as the slider shows it", async () => {
  const { onSeek } = await openSlider();
  pressAt(0.5);
  await expect.poll(pageAimedAt).not.toBe(SHOWN_PAGE);
  const pressedOn = pageAimedAt();
  moveTo(0.9);

  moveTo(0.5);
  letGoAt(0.5);

  expect(onSeek.mock.calls).toEqual([[pressedOn - 1]]);
});

test("returns to the open page when the system cancels the drag", async () => {
  const { onSeek, onAim } = await openSlider();
  pressAt(0.1);
  moveTo(0.8);

  cancelTheTouch();

  expect(onSeek).not.toHaveBeenCalled();
  expect(onAim).toHaveBeenLastCalledWith(undefined);
  await expect.poll(pageAimedAt).toBe(SHOWN_PAGE);
});

test("opens no page when a pointer moves after the system cancelled the drag", async () => {
  const { onSeek } = await openSlider();
  pressAt(0.1);
  moveTo(0.5);
  cancelTheTouch();
  await expect.poll(pageAimedAt).toBe(SHOWN_PAGE);

  moveTo(0.9);
  letGoAt(0.9);

  expect(onSeek).not.toHaveBeenCalled();
});

test("keeps holding when another finger lifts, and opens the page when the holding finger does", async () => {
  const { onSeek } = await openSlider();
  pressAt(0.1);
  moveTo(0.5);

  letGoAt(0.5, OTHER_FINGER);
  moveTo(0.9);

  expect(onSeek).not.toHaveBeenCalled();
  await expect.poll(pageAimedAt).toBeGreaterThan(SHOWN_PAGE);
  const aimed = pageAimedAt();
  letGoAt(0.9);
  expect(onSeek.mock.calls).toEqual([[aimed - 1]]);
});

test("still turns one page at a time from the keyboard", async () => {
  const { onSeek } = await openSlider();
  rangeInput().focus();

  await userEvent.keyboard("{ArrowRight}");

  expect(onSeek.mock.calls).toEqual([[SHOWN_PAGE]]);
});

test("opens the page a screen reader sets at once", async () => {
  const { onSeek } = await openSlider();
  const input = rangeInput();

  input.value = String(SHOWN_PAGE + 1);
  input.dispatchEvent(new Event("input", { bubbles: true }));

  expect(onSeek.mock.calls).toEqual([[SHOWN_PAGE]]);
});

test("keeps focus on the slider when the system cancels a drag, and opens nothing on a later move", async () => {
  const { onSeek } = await openSlider();
  pressAt(0.1);
  moveTo(0.5);
  await expect.poll(() => document.activeElement).toBe(rangeInput());
  const handle = rangeInput();

  cancelTheTouch();
  moveTo(0.9);
  letGoAt(0.9);

  await expect.poll(pageAimedAt).toBe(SHOWN_PAGE);
  expect(document.activeElement).toBe(handle);
  expect(handle.isConnected).toBe(true);
  expect(onSeek).not.toHaveBeenCalled();
});

test("starts no hold on a press with another mouse button, so an arrow key opens the next page", async () => {
  const { onSeek, onAim } = await openSlider();
  const input = rangeInput();
  input.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      button: 2,
      pointerId: FINGER,
      pointerType: "mouse",
      ...pointAlong(0.5),
    }),
  );
  input.focus();

  await userEvent.keyboard("{ArrowRight}");

  expect(onAim).not.toHaveBeenCalled();
  expect(onSeek.mock.calls).toEqual([[SHOWN_PAGE]]);
});
