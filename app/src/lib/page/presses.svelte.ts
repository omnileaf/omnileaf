/** How long after a finger lifts its click may still come before the press counts as over without one. */
const CLICK_FOLLOWS_MS = 300;

/** A mouse let go over a system menu or another window is never heard letting go. */
function isMouseWithNothingPressed(event: PointerEvent): boolean {
  return event.pointerType === "mouse" && event.buttons === 0;
}

/** The time on the clock events are stamped with. */
export function eventClockNow(): number {
  return new Event("now").timeStamp;
}

/** Follows each press from the finger landing to the end of its click, so a page can hold still under it. */
export class Presses {
  isInProgress: boolean = $state(false);
  #beganAt: number | undefined;
  #hasClicked = false;
  #ending: ReturnType<typeof setTimeout> | undefined;
  #waiting: (() => void)[] = [];

  /** When the press being handled began, which for a key or a screen reader is its click. */
  get beganAt(): number {
    return this.#beganAt ?? eventClockNow();
  }

  /** Resolves once no press is in progress, at once when none is. */
  async over(): Promise<void> {
    while (this.isInProgress) {
      await new Promise<void>((resolve) => {
        this.#waiting.push(resolve);
      });
    }
  }

  /** Asks at once and gives the answer once no press is in progress, so what it shows moves nothing under one. */
  heldBack<Asked extends unknown[], Answer>(
    ask: (...asked: Asked) => Promise<Answer>,
  ): (...asked: Asked) => Promise<Answer> {
    return async (...asked) => {
      const answer = await ask(...asked);
      await this.over();
      return answer;
    };
  }

  follow(target: EventTarget): () => void {
    const listening = new AbortController();
    const options = {
      capture: true,
      passive: true,
      signal: listening.signal,
    };
    const listen = (
      type: string,
      heard: (event: PointerEvent) => void,
    ): void => {
      target.addEventListener(
        type,
        (event) => {
          heard(event as PointerEvent);
        },
        options,
      );
    };
    listen("pointerdown", (event) => {
      if (event.isPrimary) {
        clearTimeout(this.#ending);
        this.#beganAt = event.timeStamp;
        this.#hasClicked = false;
        this.isInProgress = true;
      }
    });
    listen("pointerup", (event) => {
      if (event.isPrimary) {
        this.#endIn(CLICK_FOLLOWS_MS);
      }
    });
    listen("pointercancel", (event) => {
      if (event.isPrimary) {
        this.#endIn(0);
      }
    });
    listen("pointermove", (event) => {
      if (this.isInProgress && isMouseWithNothingPressed(event)) {
        this.#endIn(0);
      }
    });
    target.addEventListener(
      "blur",
      (event) => {
        if (event.target === target) {
          this.#endIn(0);
        }
      },
      options,
    );
    listen("click", (event) => {
      if (this.#beganAt === undefined || this.#hasClicked) {
        this.#beganAt = event.timeStamp;
      }
      this.#hasClicked = true;
      this.#endIn(0);
    });
    return () => {
      listening.abort();
      clearTimeout(this.#ending);
      this.#end();
    };
  }

  #endIn(ms: number): void {
    clearTimeout(this.#ending);
    this.#ending = setTimeout(() => {
      this.#end();
    }, ms);
  }

  #end(): void {
    this.isInProgress = false;
    this.#beganAt = undefined;
    this.#hasClicked = false;
    for (const resolve of this.#waiting.splice(0)) {
      resolve();
    }
  }
}
