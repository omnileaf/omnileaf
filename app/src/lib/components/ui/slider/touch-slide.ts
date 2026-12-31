import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

import { TOUCH_SLOP_PX } from "../touch-slop.ts";

type Going = "undecided" | "sideways" | "elsewhere";

interface Touch {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  going: Going;
  asked: number | undefined;
}

/** Holds back what a touch asks of a slider until the finger lifts where it landed or moves sideways, so a scroll that starts on the slider leaves its value alone. */
export class TouchSlide {
  readonly #change: (value: number) => void;
  #touch: Touch | undefined;

  constructor(change: (value: number) => void) {
    this.#change = change;
  }

  /** Whether the value was taken now. */
  ask(value: number): boolean {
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
      on(slider, "pointerdown", this.#land),
      on(slider, "pointermove", this.#move),
      on(slider, "pointerup", this.#lift),
      on(slider, "pointercancel", this.#lose),
    ];
    return () => {
      this.#touch = undefined;
      for (const stop of stops) {
        stop();
      }
    };
  };

  readonly #land = (event: PointerEvent): void => {
    if (event.pointerType === "mouse" || this.#touch !== undefined) {
      return;
    }
    this.#touch = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      going: "undecided",
      asked: undefined,
    };
  };

  readonly #move = (event: PointerEvent): void => {
    const touch = this.#touch;
    if (touch?.pointerId !== event.pointerId || touch.going !== "undecided") {
      return;
    }
    const across = Math.abs(event.clientX - touch.x);
    const along = Math.abs(event.clientY - touch.y);
    if (Math.max(across, along) > TOUCH_SLOP_PX) {
      touch.going = across > along ? "sideways" : "elsewhere";
    }
  };

  readonly #lift = (event: PointerEvent): void => {
    const touch = this.#touch;
    if (touch?.pointerId !== event.pointerId) {
      return;
    }
    this.#touch = undefined;
    if (touch.going === "undecided" && touch.asked !== undefined) {
      this.#change(touch.asked);
    }
  };

  /** bits-ui's slider has no pointercancel handler and would follow the next finger anywhere, so a pointerup on the document ends its drag. */
  readonly #lose = (event: PointerEvent): void => {
    if (this.#touch?.pointerId !== event.pointerId) {
      return;
    }
    this.#touch = undefined;
    document.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
      }),
    );
  };
}
