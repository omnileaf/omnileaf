import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import TooltipHarness from "./TooltipHarness.svelte";

const STATUS_BAR = 68;
const SIDE_INSET = 48;
const UNDER_THE_STATUS_BAR = 80;
const OUTLASTS_THE_TEST = "600s";

type Inset = "--system-inset-top" | "--system-inset-left";

async function hoverActionInsetBy(
  inset: Inset,
  size: number,
): Promise<DOMRect> {
  return (await hoverTooltipInsetBy(inset, size)).getBoundingClientRect();
}

async function hoverTooltipInsetBy(
  inset: Inset,
  size: number,
): Promise<HTMLElement> {
  document.documentElement.style.setProperty(inset, `${String(size)}px`);
  document.body.style.paddingTop = `${String(UNDER_THE_STATUS_BAR)}px`;
  document.body.style.paddingLeft = `${String(SIDE_INSET)}px`;
  const screen = await render(TooltipHarness, {
    label: "Rescan every linked folder now",
    onclick: () => undefined,
  });
  const action = screen.getByRole("button", { name: "Rescan Sample Comics" });
  await expect.element(action).toBeVisible();
  await userEvent.hover(action);
  const label = page.getByText("Rescan every linked folder now", {
    exact: true,
  });
  await expect.element(label).toBeVisible();
  const tooltip = (label.element() as HTMLElement).parentElement;
  if (tooltip === null) {
    throw new Error("the tooltip's label has no box around it");
  }
  await expect
    .poll(() => getComputedStyle(tooltip).opacity, { timeout: 2000 })
    .toBe("1");
  return tooltip;
}

function nextFrame(): Promise<number> {
  return new Promise(requestAnimationFrame);
}

afterEach(() => {
  document.documentElement.style.removeProperty("--system-inset-top");
  document.documentElement.style.removeProperty("--system-inset-left");
  document.body.style.removeProperty("padding-top");
  document.body.style.removeProperty("padding-left");
  document.body.replaceChildren();
});

test("keeps a tooltip out from under the status bar", async () => {
  const tooltip = await hoverActionInsetBy("--system-inset-top", STATUS_BAR);

  expect(tooltip.top).toBeGreaterThanOrEqual(STATUS_BAR);
});

test("keeps a tooltip clear of a side inset", async () => {
  const tooltip = await hoverActionInsetBy("--system-inset-left", SIDE_INSET);

  expect(tooltip.left).toBeGreaterThanOrEqual(SIDE_INSET);
});

test("keeps a tooltip clear of the status bar while it fades out", async () => {
  const tooltip = await hoverTooltipInsetBy("--system-inset-top", STATUS_BAR);
  const shown = tooltip.getBoundingClientRect().top;
  tooltip.style.transitionDuration = OUTLASTS_THE_TEST;

  await userEvent.unhover(
    page.getByRole("button", { name: "Rescan Sample Comics" }),
  );
  await expect.poll(() => tooltip.dataset.state).toBe("closed");
  window.dispatchEvent(new Event("resize"));
  await nextFrame();
  await nextFrame();

  expect(tooltip.isConnected).toBe(true);
  expect(tooltip.getBoundingClientRect().top).toBe(shown);
});
