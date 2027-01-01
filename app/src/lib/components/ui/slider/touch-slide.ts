import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

import { dragStartFrom } from "../drawer/drag.ts";

const GLIDE_GAP_MS = 100;
/** One scroll alone is a jump, such as to a row that takes the focus. */
const GLIDES_FROM = 2;

type Going = "undecided" | "sideways" | "elsewhere";

interface Touch {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  going: Going;
  asked: number | undefined;
}

/** A sheet that springs back or takes another height carries its sliders along without a scroll. */
function isSheetMoving(target: EventTarget | null): boolean {
  const sheet =
    target instanceof Element ? target.closest('[role="dialog"]') : null;
  return sheet !== null && sheet.getAnimations().length > 0;
}

/** Holds back what a touch asks of a slider until the finger lifts where it landed or moves sideways, so a scroll that starts on the slider leaves its value alone, as does a finger that lands while the rows around it glide or its sheet moves. */
export class TouchSlide {
  readonly #change: (value: number) => void;
  #touch: Touch | undefined;
  #stopsHearing: (() => void) | undefined;
  #isPointerHeard = false;
  #isTouchRefused = false;
  #scrollsInARow = 0;
  #glideEnding: ReturnType<typeof setTimeout> | undefined;

  constructor(change: (value: number) => void) {
    this.#change = change;
  }

  /** Whether the value was taken now. */
  ask(value: number): boolean {
    if (this.#isTouchRefused) {
      return false;
    }
    const touch = this.#touch;
    if (touch === undefined || touch.going === "sideways") {
      this.#change(value);
      return true;
    }
    if (touch.going === "undecided") {
      touch.asked = value;
    }
    return false;
  }

  readonly follow: Attachment<HTMLElement> = (slider) => {
    const stops = [
      on(slider, "pointerdown", this.#hearPointer),
      on(slider, "pointerdown", this.#land),
      on(slider, "pointermove", this.#move),
      on(slider, "touchstart", this.#refuseWithoutPointer, { passive: true }),
      on(slider, "touchend", this.#endRefusal),
      on(slider, "touchcancel", this.#endRefusal),
      on(
        window,
        "scroll",
        ({ target }) => {
          if (target instanceof Element && target.contains(slider)) {
            this.#noteGlide(1);
          }
        },
        { capture: true },
      ),
      on(window, "pointercancel", this.#noteTakenTouch, { capture: true }),
    ];
    return () => {
      this.#leave();
      clearTimeout(this.#glideEnding);
      this.#scrollsInARow = 0;
      this.#endRefusal();
      for (const stop of stops) {
        stop();
      }
    };
  };

  readonly #land = (event: PointerEvent): void => {
    if (event.pointerType !== "touch" || this.#isSecondFinger(event)) {
      return;
    }
    this.#leave();
    this.#touch = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      going:
        this.#scrollsInARow >= GLIDES_FROM || isSheetMoving(event.target)
          ? "elsewhere"
          : "undecided",
      asked: undefined,
    };
    this.#stopsHearing = this.#hearEndings();
  };

  /** A finger and a stylus send touches after their pointer, and a mouse sends none. */
  readonly #hearPointer = ({ pointerType }: PointerEvent): void => {
    this.#isPointerHeard = pointerType !== "mouse";
    this.#endRefusal();
  };

  /** A touch that no pointerdown came before is another finger's while the first one scrolls, and it moves a range input all the same. */
  readonly #refuseWithoutPointer = (): void => {
    this.#isTouchRefused = !this.#isPointerHeard;
    this.#isPointerHeard = false;
  };

  readonly #endRefusal = (): void => {
    this.#isTouchRefused = false;
  };

  /** A browser takes a touch away to scroll with it, and a busy page hears that before it hears the scrolls. */
  readonly #noteTakenTouch = ({ pointerType }: PointerEvent): void => {
    if (pointerType === "touch") {
      this.#noteGlide(GLIDES_FROM);
    }
  };

  /** A glide goes on until a frame has come without more of it, however long the frames take. */
  #noteGlide(scrolls: number): void {
    this.#scrollsInARow += scrolls;
    clearTimeout(this.#glideEnding);
    const ending = setTimeout(() => {
      requestAnimationFrame(() => {
        if (this.#glideEnding === ending) {
          this.#scrollsInARow = 0;
        }
      });
    }, GLIDE_GAP_MS);
    this.#glideEnding = ending;
  }

  /** A primary touch lands only when no other finger is down, so an earlier touch whose end was never heard is over. */
  #isSecondFinger(event: PointerEvent): boolean {
    return this.#touch !== undefined && !event.isPrimary;
  }

  /** A sheet that takes the pointer capture for its own drag also takes the end of the touch, so the window hears it wherever it lands. */
  #hearEndings(): () => void {
    const stops = [
      on(window, "pointerup", this.#lift, { capture: true }),
      on(window, "pointercancel", this.#lose, { capture: true }),
    ];
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }

  #leave(): void {
    this.#touch = undefined;
    this.#stopsHearing?.();
    this.#stopsHearing = undefined;
  }

  /** A sheet around the slider decides the same way, so one finger never moves both. */
  readonly #move = (event: PointerEvent): void => {
    const touch = this.#touch;
    if (touch?.pointerId !== event.pointerId || touch.going !== "undecided") {
      return;
    }
    const travel = { x: event.clientX - touch.x, y: event.clientY - touch.y };
    const sheetStart = dragStartFrom(travel, event.pointerType);
    if (sheetStart !== "undecided") {
      touch.going = sheetStart === "dragging" ? "elsewhere" : "sideways";
    }
  };

  readonly #lift = (event: PointerEvent): void => {
    const touch = this.#touch;
    if (touch?.pointerId !== event.pointerId) {
      return;
    }
    this.#leave();
    if (touch.going === "undecided" && touch.asked !== undefined) {
      this.#change(touch.asked);
    }
  };

  /** bits-ui's slider has no pointercancel handler and would follow the next finger anywhere, so a pointerup on the document ends its drag. */
  readonly #lose = (event: PointerEvent): void => {
    if (this.#touch?.pointerId !== event.pointerId) {
      return;
    }
    this.#leave();
    document.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
      }),
    );
  };
}
