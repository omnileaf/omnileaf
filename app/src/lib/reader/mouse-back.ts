import { on } from "svelte/events";

/** The button a mouse's back button reports, which webviews otherwise take as going back through history. */
const MOUSE_BACK_BUTTON = 3;

export function mouseBack(goBack: () => void): (target: Window) => () => void {
  return (target) =>
    on(target, "mouseup", (event) => {
      if (event.button === MOUSE_BACK_BUTTON) {
        event.preventDefault();
        goBack();
      }
    });
}
