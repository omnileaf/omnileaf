const CLICK_STEPS = 4;
const CLICK_STEP_MS = 25;
/** Longer than Android's WebView takes to make a click of a finger lifted, which it makes none of after some touches. */
export const CLICK_WAIT_MS = CLICK_STEPS * CLICK_STEP_MS;
/** Android and the page each round the time of a touch, a few milliseconds apart at most. */
const ROUNDING_MS = 20;

function madeAt(event: Event): number {
  return Date.now() - performance.now() + event.timeStamp;
}

/** Knows which touches have reached the page with all they do, since a question from Android can overtake a touch made before it. */
export class TouchesHeard {
  #heardUntil = 0;

  constructor(page: EventTarget = window) {
    const listen = { capture: true, passive: true };
    page.addEventListener(
      "click",
      (event) => {
        this.#hear(madeAt(event));
      },
      listen,
    );
    for (const end of ["pointerup", "pointercancel"]) {
      page.addEventListener(
        end,
        (event) => {
          if (event instanceof PointerEvent && event.pointerType === "touch") {
            this.#waitForClick(madeAt(event), CLICK_STEPS);
          }
        },
        listen,
      );
    }
  }

  /** Whether the page has taken in a touch that began then, in milliseconds since 1970. */
  has(touchedAt: number): boolean {
    return this.#heardUntil >= touchedAt - ROUNDING_MS;
  }

  #hear(at: number): void {
    this.#heardUntil = Math.max(this.#heardUntil, at);
  }

  /** Waits in steps, since a single wait can be over by the time a busy page is free to take the click. */
  #waitForClick(at: number, steps: number): void {
    if (steps === 0) {
      this.#hear(at);
      return;
    }
    setTimeout(() => {
      this.#waitForClick(at, steps - 1);
    }, CLICK_STEP_MS);
  }
}
