/** The element that opened a menu, which bits-ui points at the open menu with `aria-controls`. */
export function openerOf(menu: HTMLElement): HTMLElement | null {
  return menu.id === ""
    ? null
    : menu.ownerDocument.querySelector<HTMLElement>(
        `[aria-controls~="${CSS.escape(menu.id)}"]`,
      );
}
