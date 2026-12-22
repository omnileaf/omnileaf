export function keepSearchInputFocus(
  event: PointerEvent,
  input: HTMLInputElement | null,
): void {
  if (event.button === 0 && input === document.activeElement) {
    event.preventDefault();
  }
}

export function returnSearchInputFocus(
  event: MouseEvent,
  input: HTMLInputElement | null,
): void {
  if (event.currentTarget === document.activeElement) {
    input?.focus({ preventScroll: true });
  }
}
