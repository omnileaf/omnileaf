/** Lets a press beside the field land without taking focus from it, so its selection, its composition and the on-screen keyboard stay. */
export function keepSearchInputFocus(
  event: PointerEvent,
  input: HTMLInputElement | null,
): void {
  if (event.button === 0 && input === document.activeElement) {
    event.preventDefault();
  }
}

/** Sends focus back to the field when a key, which clicks with no count, removes the button that held it. */
export function returnSearchInputFocus(
  event: MouseEvent,
  input: HTMLInputElement | null,
): void {
  if (event.detail === 0 && event.currentTarget === document.activeElement) {
    input?.focus({ preventScroll: true });
  }
}
