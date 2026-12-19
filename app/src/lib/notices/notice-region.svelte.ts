import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

import { focusPageHeading } from "#lib/navigation/page-heading.ts";

import type { Notices } from "./notices";

function isFromKeyboard(target: EventTarget | null): boolean {
  return target instanceof Element && target.matches(":focus-visible");
}

export class NoticeRegion {
  element: HTMLElement | undefined;
  #cameFrom: HTMLElement | undefined;
  #isPointerOver = $state(false);
  #isFocusWithin = $state(false);
  #isTapped = $state(false);
  readonly #notices: Notices;
  readonly #holdsOnlyWhileTouched: () => boolean;

  constructor(notices: Notices, holdsOnlyWhileTouched = () => false) {
    this.#notices = notices;
    this.#holdsOnlyWhileTouched = holdsOnlyWhileTouched;

    $effect(() => {
      if (notices.onScreen.length === 0) {
        this.#isPointerOver = false;
        this.#isFocusWithin = false;
        this.#isTapped = false;
      }
    });

    $effect(() => {
      if (this.isSpread) {
        notices.hold();
      } else {
        notices.release();
      }
    });
  }

  get isSpread(): boolean {
    return this.#isPointerOver || this.#isFocusWithin || this.#isTapped;
  }

  #isInside(target: EventTarget | null): boolean {
    return target instanceof Node && this.element?.contains(target) === true;
  }

  noteFocusArriving = (event: FocusEvent): void => {
    this.#isFocusWithin =
      !this.#holdsOnlyWhileTouched() || isFromKeyboard(event.target);
    const from = event.relatedTarget;
    if (from instanceof HTMLElement && !this.#isInside(from)) {
      this.#cameFrom = from;
    }
  };

  noteFocusLeaving = (event: FocusEvent): void => {
    if (!this.#isInside(event.relatedTarget)) {
      this.#isFocusWithin = false;
    }
  };

  returnFocusFromButton = (event: MouseEvent): void => {
    if (event.target instanceof Element && event.target.closest("button")) {
      this.#returnFocus();
    }
  };

  noteTap = (event: PointerEvent): void => {
    if (event.pointerType !== "mouse") {
      this.#isTapped = true;
    }
  };

  noteLift = (event: PointerEvent): void => {
    if (event.pointerType !== "mouse" && this.#holdsOnlyWhileTouched()) {
      this.#isTapped = false;
    }
  };

  forgetTapElsewhere = (event: PointerEvent): void => {
    if (!this.#isInside(event.target)) {
      this.#isTapped = false;
    }
  };

  notePointerEntering = (event: PointerEvent): void => {
    this.#isPointerOver = event.pointerType === "mouse";
  };

  notePointerLeaving = (): void => {
    this.#isPointerOver = false;
  };

  watches: Attachment<HTMLElement> = (element) => {
    this.element = element;
    const stops = [
      on(element, "focusin", this.noteFocusArriving),
      on(element, "focusout", this.noteFocusLeaving),
      on(element, "click", this.returnFocusFromButton, { capture: true }),
      on(element, "pointerdown", this.noteTap),
      on(element, "pointerenter", this.notePointerEntering),
      on(element, "pointerleave", this.notePointerLeaving),
    ];
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  };

  undoFromKeyboard = (): void => {
    if (this.#notices.undoOffer === undefined) {
      return;
    }
    this.#returnFocus();
    this.#notices.undo();
  };

  #returnFocus(): void {
    if (!this.#isInside(document.activeElement)) {
      return;
    }
    if (this.#cameFrom?.isConnected === true) {
      this.#cameFrom.focus();
    } else {
      focusPageHeading();
    }
  }
}
