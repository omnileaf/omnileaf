const CONTROLS = [
  "a[href]",
  "button:not(:disabled)",
  "input:not(:disabled):not([type='hidden'])",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "[tabindex]",
  "[contenteditable='true']",
].join(", ");

function isReachable(control: HTMLElement): boolean {
  return (
    control.tabIndex >= 0 &&
    control.getClientRects().length > 0 &&
    control.closest("[inert]") === null
  );
}

export function firstControlIn(
  container: HTMLElement,
  passedOver: Element | null,
): HTMLElement | undefined {
  return [...container.querySelectorAll<HTMLElement>(CONTROLS)].find(
    (control) => control !== passedOver && isReachable(control),
  );
}
