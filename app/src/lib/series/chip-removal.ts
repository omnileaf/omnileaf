import { tick } from "svelte";

const REMOVE_BUTTON = "[data-chip-remove]";

export async function focusAfterRemoval(
  chips: HTMLElement | undefined,
  removedAt: number,
): Promise<void> {
  await tick();
  if (chips === undefined) {
    return;
  }
  const removeButtons = [...chips.querySelectorAll<HTMLElement>(REMOVE_BUTTON)];
  const buttons = [...chips.querySelectorAll<HTMLElement>("button")];
  const next =
    removeButtons[removedAt] ?? removeButtons[removedAt - 1] ?? buttons.at(-1);
  next?.focus();
}
