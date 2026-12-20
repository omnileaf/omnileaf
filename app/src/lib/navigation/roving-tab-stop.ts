import type { Attachment } from "svelte/attachments";

const STOP_ITEMS = "a[href], button";

export const rovingTabStop: Attachment<HTMLElement> = (list) => {
  function items(): HTMLElement[] {
    return [...list.querySelectorAll<HTMLElement>(STOP_ITEMS)];
  }

  function stopAt(chosen: HTMLElement | undefined): void {
    for (const item of items()) {
      item.tabIndex = item === chosen ? 0 : -1;
    }
  }

  function follow(event: FocusEvent): void {
    const focused = items().find((item) => item === event.target);
    if (focused !== undefined) {
      stopAt(focused);
    }
  }

  stopAt(items()[0]);
  list.addEventListener("focusin", follow);
  return () => {
    list.removeEventListener("focusin", follow);
  };
};
