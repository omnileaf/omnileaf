import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

export type PaneName = "settings" | "jump";

function isDrawn(element: HTMLElement): boolean {
  return element.getClientRects().length > 0;
}

export function focusPaneTrigger(pane: PaneName): void {
  [...document.querySelectorAll<HTMLElement>(`[data-pane="${pane}"]`)]
    .find(isDrawn)
    ?.focus({ preventScroll: true });
}

export function holdsFocusFor(pane: PaneName): Attachment<HTMLElement> {
  return (element) => {
    element.querySelector("button")?.focus({ preventScroll: true });
    return () => {
      focusPaneTrigger(pane);
    };
  };
}

export function closesPaneOnEscape(
  pane: PaneName,
  close: () => void,
): Attachment<HTMLElement> {
  return (element) =>
    on(element, "keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing)
        return;
      event.preventDefault();
      event.stopPropagation();
      close();
      focusPaneTrigger(pane);
    });
}
