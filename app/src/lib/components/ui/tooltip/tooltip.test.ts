import { flushSync } from "svelte";
import { afterEach, expect, test, vi } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import TooltipHarness from "./TooltipHarness.svelte";

const LONG_PRESS_MS = 500;

function touch(element: Element, type: string): boolean {
  return element.dispatchEvent(
    new PointerEvent(type, {
      pointerType: "touch",
      bubbles: true,
      cancelable: true,
    }),
  );
}

function releaseClick(element: HTMLElement): void {
  element.dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
  );
}

function tap(element: HTMLElement): void {
  touch(element, "pointerdown");
  touch(element, "pointerup");
  element.click();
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

async function showLabelledAction(
  label: string | undefined,
  onclick: () => void,
  onpointerup?: () => void,
) {
  const screen = await render(TooltipHarness, { onclick, label, onpointerup });
  const action = screen.getByRole("button", { name: "Rescan Sample Comics" });
  await expect.element(action).toBeVisible();
  return { action };
}

function shownLabel(): Locator {
  return page.getByText("Rescan", { exact: true });
}

function showAction(onclick: () => void = () => undefined) {
  return showLabelledAction("Rescan", onclick);
}

test("shows the label while the pointer rests on the action", async () => {
  const { action } = await showAction();

  await userEvent.hover(action);

  await expect.element(shownLabel()).toBeVisible();
});

test("shows the label when the keyboard reaches the action", async () => {
  await showAction();

  await userEvent.tab();

  await expect.element(shownLabel()).toBeVisible();
});

test("keeps the action's own name and describes it with the label", async () => {
  const { action } = await showAction();

  await userEvent.tab();

  await expect.element(shownLabel()).toBeVisible();
  await expect.element(action).toHaveAccessibleName("Rescan Sample Comics");
  await expect.element(action).toHaveAccessibleDescription("Rescan");
});

test("Escape puts the label away and still reaches the page's own shortcuts", async () => {
  const wasTaken = vi.fn<(isTaken: boolean) => void>();
  const listen = (event: KeyboardEvent) => {
    wasTaken(event.defaultPrevented);
  };
  const { action } = await showAction();
  await userEvent.hover(action);
  await expect.element(shownLabel()).toBeVisible();
  window.addEventListener("keydown", listen);

  await userEvent.keyboard("{Escape}");
  window.removeEventListener("keydown", listen);

  expect(wasTaken.mock.calls).toEqual([[false]]);
  await expect.element(shownLabel()).not.toBeInTheDocument();
});

test("puts the label away when the window's size changes", async () => {
  const { action } = await showAction();
  await userEvent.hover(action);
  await expect.element(shownLabel()).toBeVisible();

  window.dispatchEvent(new Event("resize"));

  await expect.element(shownLabel()).not.toBeInTheDocument();
});

test("leaves focus on the action while the label shows", async () => {
  const { action } = await showAction();

  await userEvent.tab();

  await expect.element(shownLabel()).toBeVisible();
  await expect.element(action).toHaveFocus();
});

test("shows the label once a finger has been held on the action", async () => {
  const { action } = await showAction();

  holdFor(action.element(), LONG_PRESS_MS);

  await expect.element(shownLabel()).toBeVisible();
});

test("doesn't run the action a long press ends with", async () => {
  const onclick = vi.fn();
  const { action } = await showAction(onclick);
  const element = action.element() as HTMLElement;
  holdFor(element, LONG_PRESS_MS);
  await expect.element(shownLabel()).toBeVisible();

  touch(element, "pointerup");
  releaseClick(element);

  expect(onclick).not.toHaveBeenCalled();
});

test("keeps the lift that ends a long press from the action's own pointer handler", async () => {
  const onpointerup = vi.fn();
  const { action } = await showLabelledAction("Rescan", vi.fn(), onpointerup);
  const element = action.element() as HTMLElement;
  holdFor(element, LONG_PRESS_MS);
  await expect.element(shownLabel()).toBeVisible();

  const isLiftLetThrough = touch(element, "pointerup");

  expect(onpointerup).not.toHaveBeenCalled();
  expect(isLiftLetThrough).toBe(false);
});

test("passes a tap's lift on to the action's own pointer handler", async () => {
  const onpointerup = vi.fn();
  const { action } = await showLabelledAction("Rescan", vi.fn(), onpointerup);

  tap(action.element() as HTMLElement);

  expect(onpointerup).toHaveBeenCalledOnce();
});

test("runs the action on a tap without showing the label", async () => {
  const onclick = vi.fn();
  const { action } = await showAction(onclick);

  vi.useFakeTimers();
  tap(action.element() as HTMLElement);
  vi.advanceTimersByTime(LONG_PRESS_MS * 2);
  flushSync();
  vi.useRealTimers();

  expect(onclick).toHaveBeenCalledOnce();
  await expect.element(shownLabel()).not.toBeInTheDocument();
});

test("shows nothing for an action left without a label", async () => {
  const onclick = vi.fn();
  const { action } = await showLabelledAction(undefined, onclick);
  await userEvent.hover(action);
  await userEvent.tab();
  holdFor(action.element(), LONG_PRESS_MS);

  (action.element() as HTMLElement).click();

  expect(onclick).toHaveBeenCalledOnce();
  await expect.element(shownLabel()).not.toBeInTheDocument();
});

test("runs the action when an assistive click activates it after a long press that never got its release click", async () => {
  const onclick = vi.fn();
  const { action } = await showAction(onclick);
  const element = action.element() as HTMLElement;
  holdFor(element, LONG_PRESS_MS);
  await expect.element(shownLabel()).toBeVisible();

  element.click();

  expect(onclick).toHaveBeenCalledOnce();
});
