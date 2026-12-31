import { createSubscriber } from "svelte/reactivity";

import { KEYBOARD_SHOWN_MARK } from "./keyboard-inset";

const TALL_QUERY = "(min-height: 600px)";

function isKeyboardShown(): boolean {
  return document.documentElement.hasAttribute(KEYBOARD_SHOWN_MARK);
}

/** Whether the window is as tall as a tablet's, as it was before the keyboard shortened it; Android marks the page before it resizes the window, both when the keyboard shows and when it goes. */
export class TallWindow {
  #isTall = matchMedia(TALL_QUERY).matches || isKeyboardShown();
  readonly #follow: () => void;

  constructor() {
    let update: (() => void) | undefined;
    window.addEventListener("resize", () => {
      const isTall = matchMedia(TALL_QUERY).matches;
      if (!isKeyboardShown() && isTall !== this.#isTall) {
        this.#isTall = isTall;
        update?.();
      }
    });
    this.#follow = createSubscriber((changed) => {
      update = changed;
      return () => {
        update = undefined;
      };
    });
  }

  get current(): boolean {
    this.#follow();
    return this.#isTall;
  }
}
