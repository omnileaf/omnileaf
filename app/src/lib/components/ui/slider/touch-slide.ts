import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

import { dragStartFrom } from "../drawer/drag.ts";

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
  #stopsHearing: (() => void) | undefined;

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
    ];
    return () => {
      this.#leave();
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
      going: "undecided",
      asked: undefined,
    };
    this.#stopsHearing = this.#hearEndings();
  };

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
