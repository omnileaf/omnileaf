const OVERLAYS = "[role=menu], [role=dialog], [role=alertdialog]";

/** Whether an element is in a menu or a dialog opened over a list, and not in one that holds the list itself. */
export function isOpenedOver(list: Element, element: Element | null): boolean {
  const overlay = element?.closest(OVERLAYS);
  return overlay != null && !overlay.contains(list);
}

/** Tells when the focus moves on from whatever was opened over a list to anything but the list. */
export function onceFocusMovesOn(list: Element, then: () => void): () => void {
  const stop = (): void => {
    document.removeEventListener("focusin", look);
  };
  const look = ({ target }: FocusEvent): void => {
    if (!(target instanceof Element) || isOpenedOver(list, target)) {
      return;
    }
    stop();
    if (!list.contains(target)) {
      then();
    }
  };
  document.addEventListener("focusin", look);
  return stop;
}
