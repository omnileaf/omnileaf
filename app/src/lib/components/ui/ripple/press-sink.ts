import { TOUCH_SLOP_PX } from "../touch-slop.ts";
import { PRESS_ENDS } from "./press-end.ts";

/** Has a control sink a little under the finger on an Android phone. */
export const SINKS = "sinks";

interface Press {
  readonly control: HTMLElement;
  readonly by: number;
  readonly x: number;
  readonly y: number;
}

/** Marks the control a finger rests on, until it lifts or goes on to scroll. */
export function followPressSinks(root: Document): () => void {
  let press: Press | undefined;

  function release(): void {
    if (press !== undefined) {
      delete press.control.dataset.pressed;
      press = undefined;
    }
  }

  function pressed(event: PointerEvent): void {
    if (!event.isPrimary || event.button > 0) {
      return;
    }
    release();
    const control =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>(`.${SINKS}`)
        : null;
    if (control === null || control.closest("[inert]") !== null) {
      return;
    }
    control.dataset.pressed = "";
    press = {
      control,
      by: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
  }

  function moved(event: PointerEvent): void {
    if (
      press?.by === event.pointerId &&
      Math.max(
        Math.abs(event.clientX - press.x),
        Math.abs(event.clientY - press.y),
      ) > TOUCH_SLOP_PX
    ) {
      release();
    }
  }

  function lifted(event: PointerEvent): void {
    if (press?.by === event.pointerId) {
      release();
    }
  }

  const options = { capture: true, passive: true };
  root.addEventListener("pointerdown", pressed, options);
  root.addEventListener("pointermove", moved, options);
  root.addEventListener("pointerup", lifted, options);
  root.addEventListener("pointercancel", lifted, options);
  root.addEventListener(PRESS_ENDS, release, options);
  return () => {
    release();
    root.removeEventListener("pointerdown", pressed, options);
    root.removeEventListener("pointermove", moved, options);
    root.removeEventListener("pointerup", lifted, options);
    root.removeEventListener("pointercancel", lifted, options);
    root.removeEventListener(PRESS_ENDS, release, options);
  };
}
