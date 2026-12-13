/** The element that opened a menu, which bits-ui points at the open menu with `aria-controls`. */
export function openerOf(menu: HTMLElement): HTMLElement | null {
  return menu.id === ""
    ? null
    : menu.ownerDocument.querySelector<HTMLElement>(
        `[aria-controls~="${CSS.escape(menu.id)}"]`,
      );
}

export function watchForOpener(
  menu: HTMLElement,
  onFound: (opener: HTMLElement) => void,
): () => void {
  const report = (): boolean => {
    const opener = openerOf(menu);
    if (opener !== null) {
      onFound(opener);
    }
    return opener !== null;
  };
  if (report()) {
    return () => undefined;
  }
  const watcher = new MutationObserver(() => {
    if (report()) {
      watcher.disconnect();
    }
  });
  watcher.observe(menu.ownerDocument.body, {
    subtree: true,
    attributeFilter: ["aria-controls"],
  });
  return () => {
    watcher.disconnect();
  };
}
