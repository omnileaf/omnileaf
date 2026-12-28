import {
  type AndroidMotionAllowed,
  feedbackTiming,
} from "#lib/page/android-motion.svelte.ts";
import { measurableScaleOf } from "#lib/page/shown-scale.ts";

export const SEARCH_OPENING = "search-field-opening";

/** Carries the Library's search button into the field of the search it opens, which starts where the button stood. */
class SearchOpening {
  #button: DOMRect | undefined;
  #wasLeftByKey = false;

  /** Whether a key was still held as Search was left, as it is when a hardware keyboard leaves it and never when a finger does, however much was typed. */
  get wasLeftByKey(): boolean {
    return this.#wasLeftByKey;
  }

  leave(isByKey: boolean): void {
    this.#wasLeftByKey = isByKey;
  }

  begin(button: Element, complete: Promise<void>): void {
    const box = button.getBoundingClientRect();
    this.#button = box;
    const forget = (): void => {
      if (this.#button === box) {
        this.#button = undefined;
      }
    };
    complete.then(forget, forget);
  }

  arrive(field: HTMLElement, allowed: AndroidMotionAllowed): void {
    const button = this.#button;
    this.#button = undefined;
    const scale = measurableScaleOf(field);
    if (button === undefined || allowed !== "moves" || scale === undefined) {
      return;
    }
    const { duration, easing } = feedbackTiming(field, allowed);
    if (duration === 0) {
      return;
    }
    const box = field.getBoundingClientRect();
    const isRightToLeft = getComputedStyle(field).direction === "rtl";
    const across = isRightToLeft
      ? button.right - box.right
      : button.left - box.left;
    field.animate(
      [
        { translate: `${String(across / scale)}px 0px` },
        { translate: "0px 0px" },
      ],
      { id: SEARCH_OPENING, duration, easing },
    );
  }
}

export const searchOpening = new SearchOpening();
