import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import TooltipHarness from "../tooltip/TooltipHarness.svelte";
import { buttonClasses } from "./looks.ts";

function touch(element: Element, type: string): void {
  element.dispatchEvent(
    new PointerEvent(type, {
      pointerType: "touch",
      bubbles: true,
      cancelable: true,
    }),
  );
}

async function showHeaderControl(
  platform: Platform,
  width: "compact" | "medium" = "compact",
): Promise<HTMLElement> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  await page.viewport(width === "compact" ? 390 : 820, 844);
  const screen = await render(TooltipHarness, {
    label: "Back to Sample Series",
    onclick: () => undefined,
    class: buttonClasses("header-control", platform, { width }),
  });
  const control = screen.getByRole("button", { name: "Rescan Sample Comics" });
  await expect.element(control).toBeVisible();
  return control.element() as HTMLElement;
}

function drawn(element: Element): string[] {
  const style = getComputedStyle(element);
  return [style.backgroundImage, style.borderTopLeftRadius];
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("keeps an Android phone's top bar control pressed while a finger stays on it, without the browser's :active", async () => {
  const control = await showHeaderControl("android");
  const resting = drawn(control);

  touch(control, "pointerdown");

  await expect.poll(() => drawn(control)).not.toEqual(resting);
  expect(getComputedStyle(control).backgroundImage).toContain(
    "linear-gradient",
  );
  touch(control, "pointerup");
  await expect.poll(() => drawn(control)).toEqual(resting);
});

test("lets go of the pressed look when the system cancels the touch", async () => {
  const control = await showHeaderControl("android");
  const resting = drawn(control);
  touch(control, "pointerdown");
  await expect.poll(() => drawn(control)).not.toEqual(resting);

  touch(control, "pointercancel");

  await expect.poll(() => drawn(control)).toEqual(resting);
});

test("leaves the iPhone's top bar control as it is while a finger stays on it", async () => {
  const control = await showHeaderControl("ios");
  const resting = getComputedStyle(control).opacity;

  touch(control, "pointerdown");

  expect(getComputedStyle(control).opacity).toBe(resting);
  touch(control, "pointerup");
});

test("leaves an Android tablet's top bar control as it is while a finger stays on it", async () => {
  const control = await showHeaderControl("android", "medium");
  const resting = drawn(control);

  touch(control, "pointerdown");

  await expect.poll(() => control.dataset.pointerDown).toBe("");
  expect(drawn(control)).toEqual(resting);
  touch(control, "pointerup");
});
