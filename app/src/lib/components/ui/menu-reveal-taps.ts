import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

const TAPPABLE_ITEMS = '[role^="menuitem"]:not([data-disabled])';

function itemAt(
  menu: HTMLElement,
  x: number,
  y: number,
): HTMLElement | undefined {
  return [...menu.querySelectorAll<HTMLElement>(TAPPABLE_ITEMS)].find(
    (item) => {
      const box = item.getBoundingClientRect();
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    },
  );
}

/** A clip-path takes the taps on what it hides, so while a menu's reveal is still uncovering an item a tap on it lands on the wrapper the menu library places around the menu, and is handed to the item under it. */
export const takesTapsUnderReveal: Attachment<HTMLElement> = (menu) => {
  const wrapper = menu.parentElement;
  if (wrapper === null) {
    return undefined;
  }
  let isReleasedOnWrapper = false;
  const stopWatchingReleases = on(wrapper, "pointerup", (event) => {
    isReleasedOnWrapper = event.target === wrapper;
  });
  const stopWatchingTaps = on(wrapper, "click", (event) => {
    if (event.target !== wrapper || !isReleasedOnWrapper) {
      return;
    }
    isReleasedOnWrapper = false;
    itemAt(menu, event.clientX, event.clientY)?.click();
  });
  return () => {
    stopWatchingReleases();
    stopWatchingTaps();
  };
};
