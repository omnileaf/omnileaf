const EDITING_KEYS: ReadonlySet<string> = new Set([
  "Backspace",
  "Dead",
  "Delete",
  "Process",
]);

const PICKING_KEYS: ReadonlySet<string> = new Set([
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "End",
  "Enter",
  "Home",
]);

/** Whether a key pressed on a result belongs to the search field, as every letter does but the space that presses a button. */
export function isForField({
  key,
  target,
}: Pick<KeyboardEvent, "key" | "target">): boolean {
  if (key === " " && target instanceof HTMLButtonElement) {
    return false;
  }
  return key.length === 1 || EDITING_KEYS.has(key);
}

export function movesPick({ key }: Pick<KeyboardEvent, "key">): boolean {
  return PICKING_KEYS.has(key);
}
