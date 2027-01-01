import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import LightSliders from "./LightSliders.svelte";
import type { ReaderLight } from "./reader-settings.svelte.ts";

const LIGHT = { isOn: false, brightness: 40, warmth: 20 };
const SCREENS = [
  { name: "an Android phone", platform: "android", width: 400, height: 800 },
  { name: "an Android tablet", platform: "android", width: 820, height: 1180 },
  { name: "an iPhone", platform: "ios", width: 390, height: 844 },
  { name: "an iPad", platform: "ios", width: 820, height: 1180 },
] as const satisfies readonly {
  name: string;
  platform: Platform;
  width: number;
  height: number;
}[];
const FAR_ALONG = 0.8;
const FAR_VALUE = 80;
const WITHIN_SLOP_PX = 5;
const PAST_SLOP_PX = 20;

const onChange = vi.fn<(light: ReaderLight) => void>();

interface Touch {
  readonly type:
    | "pointerdown"
    | "pointermove"
    | "pointerup"
    | "pointercancel"
    | "lostpointercapture";
  readonly across?: number;
  readonly down?: number;
  readonly pointerId?: number;
  readonly pointerType?: string;
  readonly isPrimary?: boolean;
}

/** Touches the Brightness slider, each event `across` and `down` from a place far along it. */
function touch(...events: readonly Touch[]): void {
  const slider = page.getByRole("slider", { name: "Brightness" }).element();
  const root = slider.closest("[data-slider-root]");
  if (root === null) {
    throw new Error("the slider drew no root");
  }
  const { x, y, width, height } = root.getBoundingClientRect();
  for (const {
    type,
    across = 0,
    down = 0,
    pointerId = 7,
    pointerType = "touch",
    isPrimary = false,
  } of events) {
    slider.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId,
        pointerType,
        isPrimary,
        clientX: x + width * FAR_ALONG + across,
        clientY: y + height / 2 + down,
      }),
    );
  }
}

function liftElsewhere(pointerType: string): void {
  document.body.dispatchEvent(
    new PointerEvent("pointerup", { bubbles: true, pointerId: 7, pointerType }),
  );
}

function lastBrightness(): number | undefined {
  return onChange.mock.lastCall?.[0].brightness;
}

beforeEach(() => {
  onChange.mockClear();
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

for (const { name, platform, width, height } of SCREENS) {
  test(`keeps the light through a scroll that starts on a slider on ${name}`, async () => {
    await open();

    touch(
      { type: "pointerdown" },
      { type: "pointermove", down: -PAST_SLOP_PX },
      { type: "pointercancel", down: -PAST_SLOP_PX },
    );
    document.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, clientX: 1 }),
    );

    expect(onChange).not.toHaveBeenCalled();
  });

  test(`keeps the light when a finger moves along the page and lifts on ${name}`, async () => {
    await open();

    touch(
      { type: "pointerdown" },
      { type: "pointermove", down: PAST_SLOP_PX },
      { type: "pointermove", across: -PAST_SLOP_PX, down: PAST_SLOP_PX },
      { type: "pointerup", across: -PAST_SLOP_PX, down: PAST_SLOP_PX },
    );

    expect(onChange).not.toHaveBeenCalled();
  });

  test(`sets the light where a finger taps, once it lifts, on ${name}`, async () => {
    await open();

    touch(
      { type: "pointerdown" },
      { type: "pointermove", down: WITHIN_SLOP_PX },
    );
    expect(onChange).not.toHaveBeenCalled();
    touch({ type: "pointerup", down: WITHIN_SLOP_PX });

    expect(onChange).toHaveBeenCalledOnce();
    expect(lastBrightness()).toBeCloseTo(FAR_VALUE, -1);
  });

  test(`follows a finger that moves sideways on ${name}`, async () => {
    await open();

    touch(
      { type: "pointerdown" },
      { type: "pointermove", across: -PAST_SLOP_PX },
    );
    const first = lastBrightness();
    touch({ type: "pointermove", across: -2 * PAST_SLOP_PX });

    expect(first).toBeLessThan(FAR_VALUE);
    expect(lastBrightness()).toBeLessThan(first ?? 0);
  });

  test(`sets the light as soon as a mouse presses on ${name}`, async () => {
    await open();

    touch({ type: "pointerdown", pointerType: "mouse" });

    expect(lastBrightness()).toBeCloseTo(FAR_VALUE, -1);
    touch({ type: "pointerup", pointerType: "mouse" });
  });

  test(`works as a mouse does for a pen that lifts off the slider on ${name}`, async () => {
    await open();

    touch({ type: "pointerdown", pointerType: "pen" });
    expect(lastBrightness()).toBeCloseTo(FAR_VALUE, -1);
    liftElsewhere("pen");
    onChange.mockClear();
    touch({ type: "pointerdown", pointerType: "mouse", across: -PAST_SLOP_PX });

    expect(lastBrightness()).toBeLessThan(FAR_VALUE);
    touch({ type: "pointerup", pointerType: "mouse" });
  });

  test(`takes the next tap once a sheet has taken a finger from it on ${name}`, async () => {
    await open();

    touch(
      { type: "pointerdown" },
      { type: "pointermove", down: PAST_SLOP_PX },
      { type: "lostpointercapture", down: PAST_SLOP_PX },
      { type: "pointermove", across: -PAST_SLOP_PX, down: PAST_SLOP_PX },
    );
    liftElsewhere("touch");
    expect(onChange).not.toHaveBeenCalled();
    touch(
      { type: "pointerdown", pointerId: 8 },
      { type: "pointerup", pointerId: 8 },
    );

    expect(onChange).toHaveBeenCalledOnce();
    expect(lastBrightness()).toBeCloseTo(FAR_VALUE, -1);
  });

  test(`takes the next tap after a touch whose end was never heard on ${name}`, async () => {
    await open();

    touch(
      { type: "pointerdown", isPrimary: true },
      { type: "pointermove", down: PAST_SLOP_PX, isPrimary: true },
    );
    touch(
      { type: "pointerdown", pointerId: 8, isPrimary: true },
      { type: "pointerup", pointerId: 8, isPrimary: true },
    );

    expect(onChange).toHaveBeenCalledOnce();
    expect(lastBrightness()).toBeCloseTo(FAR_VALUE, -1);
  });

  async function open(): Promise<void> {
    document.body.replaceChildren();
    followCorePlatform(platform);
    await page.viewport(width, height);
    await render(LightSliders, { light: LIGHT, onChange });
  }
}
