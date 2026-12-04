import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

const HELD_PRESS = "data-held-press";

/** Android touch input can leave :active unset while a menu trigger waits for pointerup. */
export const showsTopBarTouchPress: Attachment<HTMLElement> = (control) => {
  let heldPointer: number | undefined;

  const start = on(control, "pointerdown", (event) => {
    if (event.pointerType === "touch" && event.isPrimary) {
      heldPointer = event.pointerId;
      control.setAttribute(HELD_PRESS, "");
    }
  });

  function clear(event: PointerEvent): void {
    if (event.pointerId === heldPointer) {
      heldPointer = undefined;
      control.removeAttribute(HELD_PRESS);
    }
  }

  const end = on(control, "pointerup", clear);
  const cancel = on(control, "pointercancel", clear);
  const loseCapture = on(control, "lostpointercapture", clear);

  return () => {
    start();
    end();
    cancel();
    loseCapture();
    control.removeAttribute(HELD_PRESS);
  };
};
