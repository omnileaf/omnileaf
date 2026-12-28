import { tick } from "svelte";

const REMOVE_BUTTON = "[data-chip-remove]";

export async function focusAfterRemoval(
  chips: () => HTMLElement | undefined,
  removedAt: number,
  addControl: () => HTMLElement | undefined,
): Promise<void> {
  await tick();
  const removeButtons = [
    ...(chips()?.querySelectorAll<HTMLElement>(REMOVE_BUTTON) ?? []),
  ];
  const next =
    removeButtons[removedAt] ?? removeButtons[removedAt - 1] ?? addControl();
  next?.focus();
}

/** A browser clicks the focused button again for every repeat of a held Enter key. */
export function ignoreRepeatedPress(event: KeyboardEvent): void {
  if (event.repeat) {
    event.preventDefault();
  }
}
