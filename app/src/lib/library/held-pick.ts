let held: { readonly id: unknown } | undefined;

function endHold(): void {
  held = undefined;
  window.removeEventListener("pointerdown", endHold, true);
}

export function noteHeld(id: unknown): void {
  held = { id };
  window.addEventListener("pointerdown", endHold, true);
}

export function isReleaseOfHold(id: unknown): boolean {
  const isRelease = held !== undefined && held.id === id;
  endHold();
  return isRelease;
}
