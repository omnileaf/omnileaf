/** Past the 15 px Chromium lets a finger move and still tap, more than Android's 8 dp or iOS's 10 pt, so no touch is both a tap and a swipe. */
const TAP_SLOP_PX = 16;

type Finger = Pick<Touch, "clientX" | "clientY">;

/** Follows one finger over a strip, by touch events since a browser cancels a finger's pointer events once it may scroll. */
export class StripEndSwipe {
  #start: Finger | undefined;

  started({ touches }: TouchEvent, isAtEnd: boolean): void {
    this.#start = isAtEnd && touches.length === 1 ? touches[0] : undefined;
  }

  moved({ touches }: TouchEvent): void {
    const [finger] = touches;
    if (
      touches.length !== 1 ||
      (this.#start !== undefined &&
        finger !== undefined &&
        finger.clientY - this.#start.clientY > TAP_SLOP_PX)
    ) {
      this.#start = undefined;
    }
  }

  /** Whether the only finger down lifted having gone up past the end, and never scrolled the strip back on the way. */
  ended({ touches, changedTouches }: TouchEvent): boolean {
    const start = this.#start;
    const [finger] = changedTouches;
    this.#start = undefined;
    if (start === undefined || finger === undefined || touches.length > 0) {
      return false;
    }
    const up = start.clientY - finger.clientY;
    return up > TAP_SLOP_PX && up > Math.abs(finger.clientX - start.clientX);
  }

  cancelled(): void {
    this.#start = undefined;
  }
}
