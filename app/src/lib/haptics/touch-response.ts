import { commands, type TouchFeedback } from "#lib/ipc/bindings.ts";

interface TouchPress {
  isAnswered: boolean;
}

export type TouchResponse = (feedback: TouchFeedback) => void;

let lastTouch: TouchPress | undefined;

function pressed(event: PointerEvent): void {
  if (event.isPrimary) {
    lastTouch =
      event.pointerType === "touch" ? { isAnswered: false } : undefined;
  }
}

function keyPressed(): void {
  lastTouch = undefined;
}

export function followTouches(root: Document): () => void {
  const options = { capture: true, passive: true };
  root.addEventListener("pointerdown", pressed, options);
  root.addEventListener("keydown", keyPressed, options);
  return () => {
    root.removeEventListener("pointerdown", pressed, options);
    root.removeEventListener("keydown", keyPressed, options);
    lastTouch = undefined;
  };
}

/** Taken when an action starts, so its later confirmation answers that touch and no newer one, and answers it once at most. */
export function touchResponse(): TouchResponse {
  const touch = lastTouch;
  return (feedback) => {
    if (touch === undefined || touch.isAnswered) {
      return;
    }
    touch.isAnswered = true;
    void commands.playTouchFeedback(feedback).catch(() => undefined);
  };
}
