import { flushSync } from "svelte";
import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import TooltipWaitingHarness from "./TooltipWaitingHarness.svelte";

const LONG_PRESS_MS = 500;
const TRIGGER = "[data-tooltip-trigger]";

function touch(element: Element, type: string): void {
  element.dispatchEvent(
    new PointerEvent(type, {
      pointerType: "touch",
      bubbles: true,
      cancelable: true,
    }),
  );
}

function holdFor(element: Element, heldMs: number): void {
  vi.useFakeTimers();
  touch(element, "pointerdown");
  vi.advanceTimersByTime(heldMs);
  flushSync();
  vi.useRealTimers();
}

afterEach(() => {
  vi.useRealTimers();
});

async function showWaitingAction(onclick: () => void = () => undefined) {
  const screen = await render(TooltipWaitingHarness, {
    isWaiting: true,
    onclick,
  });
  const action = screen.getByRole("button", { name: "Rescan Sample Comics" });
  await expect.element(action).toBeVisible();
  return { screen, action };
}

function shownLabel() {
  return page.getByText("Rescan", { exact: true });
}

test("mounts no tooltip while tooltips wait, yet runs the action on a tap", async () => {
  const onclick = vi.fn();
  const { action } = await showWaitingAction(onclick);

  (action.element() as HTMLElement).click();

  expect(onclick).toHaveBeenCalledOnce();
  expect(document.querySelector(TRIGGER)).toBeNull();
});

test("doesn't run the action a long press ends with while tooltips wait", async () => {
  const onclick = vi.fn();
  const { action } = await showWaitingAction(onclick);
  const element = action.element() as HTMLElement;
  holdFor(element, LONG_PRESS_MS);

  touch(element, "pointerup");
  element.dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
  );

  expect(onclick).not.toHaveBeenCalled();
});

test("shows the label of a finger held once tooltips mount", async () => {
  const { screen, action } = await showWaitingAction();
  await screen.rerender({ isWaiting: false });
  await expect.element(action).toHaveAttribute("data-tooltip-trigger");

  holdFor(action.element(), LONG_PRESS_MS);

  await expect.element(shownLabel()).toBeVisible();
});

test("keeps the keyboard on the action and shows its label once tooltips mount", async () => {
  const { screen, action } = await showWaitingAction();
  await userEvent.tab();
  await userEvent.tab();
  await expect.element(action).toHaveFocus();

  await screen.rerender({ isWaiting: false });

  await expect.element(action).toHaveAttribute("data-tooltip-trigger");
  await expect.element(action).toHaveFocus();
  await expect.element(shownLabel()).toBeVisible();
});
