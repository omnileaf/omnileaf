import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

import { TOUCH_SLOP_PX } from "#lib/components/ui/touch-slop.ts";
import { focusPageHeading } from "#lib/navigation/page-heading.ts";

import type { Notices } from "./notices";

const SWIPED = ["--swipe-amount-x", "--swipe-amount-y"] as const;

interface Place {
  readonly x: number;
  readonly y: number;
}

interface Press extends Place {
  readonly pointerId: number;
}

let mouseWasAt: Place | undefined;

/** Browsers report a mouse at rest again once something slides in under it, and nobody pointed at that, so the first word of a mouse only tells where it is. */
function hasMouseMoved({ clientX: x, clientY: y }: PointerEvent): boolean {
  const hasMoved =
    mouseWasAt !== undefined && (mouseWasAt.x !== x || mouseWasAt.y !== y);
  mouseWasAt = { x, y };
  return hasMoved;
}

function isFromKeyboard(target: EventTarget | null): boolean {
  return target instanceof Element && target.matches(":focus-visible");
}

/** A browser counts the presses behind a click, and counts none for one made with a key, where the reader has to see where the focus lands. */
function isPressed(click: MouseEvent): boolean {
  return click.detail > 0;
}

/** The toast library dismisses on the speed of a release alone, so a tap that drifts a few pixels would count as a swipe. */
function forgetSwipe(target: EventTarget | null): HTMLElement | undefined {
  const toast =
    target instanceof Element
      ? target.closest<HTMLElement>("[data-sonner-toast]")
      : null;
  for (const amount of SWIPED) {
    toast?.style.setProperty(amount, "0px");
  }
  return toast ?? undefined;
}

/** The toast library never hears that the browser took a touch over to scroll, and would hold the notice and its time until another touch ends. */
function endSwipe(target: EventTarget | null): void {
  const toast = forgetSwipe(target);
  toast?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
}

export class NoticeRegion {
  element: HTMLElement | undefined;
  #cameFrom: HTMLElement | undefined;
  #isPointerOver = $state(false);
  #isFocusWithin = $state(false);
  #isTapped = $state(false);
  #touched: Node | undefined;
  #press: Press | undefined;
  readonly #notices: Notices;
  readonly #holdsOnlyWhileTouched: () => boolean;

  constructor(notices: Notices, holdsOnlyWhileTouched = () => false) {
    this.#notices = notices;
    this.#holdsOnlyWhileTouched = holdsOnlyWhileTouched;

    $effect(() =>
      on(window, "pointermove", this.#followMouse, { capture: true }),
    );

    $effect(() => {
      if (notices.onScreen.length === 0) {
        this.#isPointerOver = false;
        this.#isFocusWithin = false;
        this.#isTapped = false;
        this.#touched = undefined;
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

  #isFocusFromTouch(target: EventTarget | null): boolean {
    return (
      this.#touched !== undefined &&
      target instanceof Node &&
      target.contains(this.#touched)
    );
  }

  noteFocusArriving = (event: FocusEvent): void => {
    this.#isFocusWithin =
      !this.#isFocusFromTouch(event.target) || isFromKeyboard(event.target);
    this.#touched = undefined;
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
      this.#returnFocus({
        preventScroll: this.#holdsOnlyWhileTouched() && isPressed(event),
      });
    }
  };

  noteTap = (event: PointerEvent): void => {
    if (event.pointerType !== "mouse") {
      this.#isTapped = true;
    }
    if (!this.#holdsOnlyWhileTouched()) {
      return;
    }
    if (event.pointerType !== "mouse" && event.target instanceof Node) {
      this.#touched = event.target;
    }
    this.#press = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
  };

  holdShortSwipe = (event: PointerEvent): void => {
    const press = this.#press;
    if (press?.pointerId !== event.pointerId) {
      return;
    }
    this.#press = undefined;
    const travel = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (travel <= TOUCH_SLOP_PX) {
      forgetSwipe(event.target);
    }
  };

  forgetPress = (event: PointerEvent): void => {
    if (this.#press?.pointerId === event.pointerId) {
      this.#press = undefined;
    }
    endSwipe(event.target);
  };

  noteLift = (event: PointerEvent): void => {
    if (event.pointerType !== "mouse" && this.#holdsOnlyWhileTouched()) {
      this.#isTapped = false;
    }
  };

  forgetTapElsewhere = (event: PointerEvent): void => {
    if (!this.#isInside(event.target)) {
      this.#isTapped = false;
      this.#touched = undefined;
    }
  };

  readonly #followMouse = (event: PointerEvent): void => {
    if (event.pointerType === "mouse" && hasMouseMoved(event)) {
      this.#isPointerOver = this.#isInside(event.target);
    }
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
      on(element, "pointerleave", this.notePointerLeaving),
    ];
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  };

  undoFromKeyboard = (): void => {
    if (!this.#notices.isUndoShown) {
      return;
    }
    this.#returnFocus();
    this.#notices.undo();
  };

  #returnFocus(options?: FocusOptions): void {
    if (!this.#isInside(document.activeElement)) {
      return;
    }
    if (this.#cameFrom?.isConnected === true) {
      this.#cameFrom.focus(options);
    } else {
      focusPageHeading(options);
    }
  }
}
