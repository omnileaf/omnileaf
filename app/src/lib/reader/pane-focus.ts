import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

export type PaneName = "settings" | "jump";

function isDrawn(element: HTMLElement): boolean {
  return element.getClientRects().length > 0;
}

function drawnTrigger(pane: PaneName): HTMLElement | undefined {
  return [
    ...document.querySelectorAll<HTMLElement>(`[data-pane="${pane}"]`),
  ].find(isDrawn);
}

export function focusPaneTrigger(pane: PaneName): void {
  drawnTrigger(pane)?.focus({ preventScroll: true });
}

export function holdsFocusFor(pane: PaneName): Attachment<HTMLElement> {
  return (element) => {
    element.querySelector("button")?.focus({ preventScroll: true });
    return () => {
      focusPaneTrigger(pane);
    };
  };
}

export function isFocusLost(): boolean {
  const focused = document.activeElement;
  return focused === null || focused === document.body;
}

/** Whether a press came from a keyboard or a screen reader, which clicks on Android with the main button still down. */
export function isPressedWithoutTouch(event: MouseEvent): boolean {
  return event.detail === 0 || event.buttons !== 0;
}

export interface PaneFocus {
  readonly takesFocus: boolean;
  /** Whether the button went out of sight with its bar, which taking the focus would bring back over the page. */
  readonly isTriggerAway?: boolean;
  readonly focusWithoutTrigger: () => void;
}

/** Gives the focus back to the button of `pane` once its panel goes with it, or elsewhere while no such button is drawn, and moves it into the panel only if it `takesFocus` as it opens. */
export function returnsFocusFrom(
  pane: PaneName,
  focus: () => PaneFocus,
): Attachment<HTMLElement> {
  return (element) => {
    if (untrack(focus).takesFocus) {
      element.querySelector("button")?.focus({ preventScroll: true });
    }
    return () => {
      if (!isFocusLost()) {
        return;
      }
      const { isTriggerAway, focusWithoutTrigger } = focus();
      if (isTriggerAway === true || drawnTrigger(pane) === undefined) {
        focusWithoutTrigger();
      } else {
        focusPaneTrigger(pane);
      }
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
