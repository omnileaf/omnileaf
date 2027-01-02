import { isMenuKey } from "#lib/page/menu-keys.ts";

const OVERLAYS = "[role=menu], [role=dialog], [role=alertdialog]";
const OPENERS: Readonly<Record<string, string>> = {
  Enter: "[aria-haspopup]",
  " ": "[aria-haspopup]",
  ArrowDown: "[aria-haspopup=menu]",
};

/** Whether a key is about to open a menu or a dialog from the control it is pressed on. */
export function opensOverlay(event: KeyboardEvent): boolean {
  const opener = OPENERS[event.key];
  return (
    isMenuKey(event) ||
    (opener !== undefined &&
      event.target instanceof Element &&
      event.target.closest(opener) !== null)
  );
}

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
