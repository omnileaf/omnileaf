/** Puts focus back on the button or menu that a cover's change starts from. */
export function focusWayIn(opener: string): void {
  document.querySelector<HTMLElement>(opener)?.focus({ preventScroll: true });
}
