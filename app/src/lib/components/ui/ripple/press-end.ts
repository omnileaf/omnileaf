export const PRESS_ENDS = "pressends";

/** Ends what a press draws on a control though the finger still rests on it, and keeps the control's `:active` shade off until the next press. */
export function endPress(control: HTMLElement): void {
  control.dataset.pressEnded = "";
  control.dispatchEvent(new Event(PRESS_ENDS, { bubbles: true }));
  addEventListener(
    "pointerdown",
    () => {
      delete control.dataset.pressEnded;
    },
    { capture: true, once: true, passive: true },
  );
}
