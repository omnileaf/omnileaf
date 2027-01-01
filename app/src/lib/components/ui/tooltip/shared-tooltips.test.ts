import { flushSync } from "svelte";
import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import { followCorePlatform } from "#lib/page/platform.ts";

import SharedTooltipsHarness from "./SharedTooltipsHarness.svelte";
import TooltipHarness from "./TooltipHarness.svelte";

const LONG_PRESS_MS = 500;

function touch(element: Element, type: string): void {
  element.dispatchEvent(
    new PointerEvent(type, {
      pointerType: "touch",
      bubbles: true,
      cancelable: true,
    }),
  );
}

afterEach(() => {
  vi.useRealTimers();
  delete document.documentElement.dataset.platform;
});

async function showSharedActions(onclick: () => void = () => undefined) {
  const screen = await render(SharedTooltipsHarness, { onclick });
  const action = screen.getByRole("button", { name: "Rescan Sample Comics" });
  await expect.element(action).toBeVisible();
  return { action };
}

function shownLabel() {
  return page.getByText("Rescan", { exact: true });
}

test("shows a shared tooltip's label while the pointer rests on its action", async () => {
  const { action } = await showSharedActions();

  await userEvent.hover(action);

  await expect.element(shownLabel()).toBeVisible();
});

test("shows a shared tooltip's label the first time the keyboard reaches its action", async () => {
  const { action } = await showSharedActions();

  await userEvent.tab();

  await expect.element(action).toHaveFocus();
  await expect.element(shownLabel()).toBeVisible();
});

test("shows a shared tooltip's label the first time a finger is held on its action", async () => {
  const { action } = await showSharedActions();

  vi.useFakeTimers();
  touch(action.element(), "pointerdown");
  vi.advanceTimersByTime(LONG_PRESS_MS);
  flushSync();
  vi.useRealTimers();

  await expect.element(shownLabel()).toBeVisible();
});

test("runs a shared tooltip's action on a tap and makes no label for it", async () => {
  const onclick = vi.fn();
  const { action } = await showSharedActions(onclick);

  (action.element() as HTMLElement).click();

  expect(onclick).toHaveBeenCalledOnce();
  expect(document.querySelector("[data-tooltip-content]")).toBeNull();
});

test("gives an Android action of its own a place for its label only once that is shown", async () => {
  followCorePlatform("android");
  const before = document.body.childNodes.length;
  const screen = await render(TooltipHarness, {
    label: "Rescan",
    onclick: () => undefined,
  });
  const action = screen.getByRole("button", { name: "Rescan Sample Comics" });
  await expect.element(action).toBeVisible();

  expect([...document.body.childNodes].slice(before)).toEqual([
    screen.container,
  ]);

  await userEvent.tab();

  await expect.element(shownLabel()).toBeVisible();
});
