import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import { afterNextPaint } from "./after-next-paint.ts";
import KeptFocusHarness from "./KeptFocusHarness.svelte";

const button = (name: string) =>
  page.getByRole("button", { name, exact: true }).last();

function focus(name: string): void {
  (button(name).element() as HTMLElement).focus();
}

test("moves on to the control of the same name once the page is drawn anew, and back", async () => {
  const shown = await render(KeptFocusHarness, { isWide: false });
  focus("Choose all");

  await shown.rerender({ isWide: true });
  await expect.element(button("Choose all")).toHaveFocus();
  await shown.rerender({ isWide: false });

  await expect.element(button("Choose all")).toHaveFocus();
});

test("leaves the focus on a control that stays", async () => {
  const shown = await render(KeptFocusHarness, { isWide: false });
  focus("Steady");

  await shown.rerender({ isWide: true });
  await new Promise<void>(afterNextPaint);

  await expect.element(button("Steady")).toHaveFocus();
});

test("leaves the focus where it was moved to in the meantime", async () => {
  const shown = await render(KeptFocusHarness, { isWide: false });
  focus("Choose all");

  await shown.rerender({ isWide: true });
  focus("Cancel");
  await new Promise<void>(afterNextPaint);

  await expect.element(button("Cancel")).toHaveFocus();
});

test("focuses nothing when the page has no such control any more", async () => {
  const shown = await render(KeptFocusHarness, { isWide: false });
  focus("Swap");

  await shown.rerender({ isWide: true });
  await new Promise<void>(afterNextPaint);

  expect(document.activeElement).toBe(document.body);
});
