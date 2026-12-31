import { on } from "svelte/events";

import {
  isSidewaysDrag,
  type SwipeOutcome,
  type SwipeSide,
  swipeOutcome,
  travelToward,
} from "./swipe";

type Direction = "ltr" | "rtl";

interface Press {
  readonly pointerId: number;
  readonly key: string;
  readonly row: HTMLElement;
  readonly x: number;
  readonly y: number;
  readonly base: number;
  readonly direction: Direction;
  readonly width: number;
  readonly stopWatching: () => void;
}

interface Movement {
  readonly across: number;
  readonly down: number;
}

interface Revealed {
  readonly key: string;
  readonly side: SwipeSide;
  readonly offset: number;
}

export const REVEALED_PX = 112;
export const ACT_PAST_OPEN_PX = 48;

export interface OpenAction {
  readonly revealPx: () => number;
  readonly actPastOpenPx: number;
  readonly closedRowClearsItsActions?: boolean;
  /** Asked of the whole way the finger went, and a swipe it turns down opens the row instead. */
  readonly actsOn?: (across: number, down: number) => boolean;
}

export function fixedAction(revealPx: number): OpenAction {
  return { revealPx: () => revealPx, actPastOpenPx: 0 };
}

const FIXED_ACTION = fixedAction(REVEALED_PX);

function directionOf(row: HTMLElement): Direction {
  return getComputedStyle(row).direction === "rtl" ? "rtl" : "ltr";
}

function revealedOffset(
  side: SwipeSide,
  direction: Direction,
  revealedPx: number,
): number {
  return travelToward(
    side === "towardEnd" ? revealedPx : -revealedPx,
    direction,
  );
}

/** Follows one finger swiping one row of a list sideways, and the row left open on its action. */
export class RowSwipe {
  isDragging = $state(false);
  #movedRight = $state(0);
  #press: Press | undefined = $state();
  #revealed: Revealed | undefined = $state();
  #isClickSwallowed = false;
  #movement: Movement = { across: 0, down: 0 };

  constructor(private readonly canSwipe: (side: SwipeSide) => boolean) {}

  offsetOf(key: string): number {
    if (this.#press?.key === key && this.isDragging) {
      return this.#movedRight;
    }
    return this.#revealed?.key === key ? this.#revealed.offset : 0;
  }

  sideOf(key: string): SwipeSide | undefined {
    const press = this.#press;
    if (press?.key === key && this.isDragging && this.#movedRight !== 0) {
      return travelToward(this.#movedRight, press.direction) > 0
        ? "towardEnd"
        : "towardStart";
    }
    return this.#revealed?.key === key ? this.#revealed.side : undefined;
  }

  isRevealed(key: string): boolean {
    return this.#revealed?.key === key && !this.isDragging;
  }

  pressed(event: PointerEvent, key: string, row: HTMLElement): void {
    if (event.pointerType === "mouse" || !event.isPrimary) {
      return;
    }
    this.cancelled();
    this.#isClickSwallowed = false;
    this.#press = {
      pointerId: event.pointerId,
      key,
      row,
      x: event.clientX,
      y: event.clientY,
      base: this.offsetOf(key),
      direction: directionOf(row),
      width: row.getBoundingClientRect().width,
      stopWatching: this.#watchThePage(),
    };
    this.#movement = { across: 0, down: 0 };
    this.#movedRight = this.#press.base;
  }

  #watchThePage(): () => void {
    const stops = [
      this.#watchForAnotherFinger(),
      this.#letGoOnceNoRowHears("pointerup"),
      this.#letGoOnceNoRowHears("pointercancel"),
    ];
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }

  /** Two fingers are no swipe, wherever the second one lands, unless the first was already swiping. */
  #watchForAnotherFinger(): () => void {
    return on(
      window,
      "pointerdown",
      () => {
        if (!this.isDragging) {
          this.cancelled();
        }
      },
      { capture: true },
    );
  }

  /** Chromium takes a finger off its row when the row is moved in the list, so the finger may leave the glass where no row is. */
  #letGoOnceNoRowHears(ending: "pointerup" | "pointercancel"): () => void {
    return on(window, ending, (event) => {
      if (this.follows(event)) {
        this.cancelled();
      }
    });
  }

  /** Tells the one finger being followed from any other that touches the list meanwhile. */
  follows(event: PointerEvent): boolean {
    return this.#press?.pointerId === event.pointerId;
  }

  /** Chromium gives a finger whose row is moved in the list to the row it finds under it. */
  hasPressOn(key: string): boolean {
    return this.#press?.key === key;
  }

  /** Returns whether the press has become a sideways drag. */
  moved(
    event: PointerEvent,
    isDrag: (across: number, down: number) => boolean = isSidewaysDrag,
  ): boolean {
    const press = this.#press;
    if (press?.pointerId !== event.pointerId) {
      return false;
    }
    const across = event.clientX - press.x;
    const down = event.clientY - press.y;
    if (!this.isDragging && !isDrag(across, down)) {
      return false;
    }
    this.isDragging = true;
    this.#movement = { across, down };
    this.#movedRight = this.#heldToSwipeableSides(
      press.base + across,
      press.direction,
    );
    return true;
  }

  #heldToSwipeableSides(movedRight: number, direction: Direction): number {
    const travel = travelToward(movedRight, direction);
    const side: SwipeSide = travel > 0 ? "towardEnd" : "towardStart";
    return travel === 0 || this.canSwipe(side) ? movedRight : 0;
  }

  letGoOutcome(key: string, action: OpenAction = FIXED_ACTION): SwipeOutcome {
    const press = this.#press;
    if (press?.key !== key || !this.isDragging) {
      return { kind: "rest" };
    }
    return this.#outcomeOf(press, action);
  }

  #outcomeOf(press: Press, action: OpenAction): SwipeOutcome {
    const outcome = swipeOutcome(
      {
        travel: travelToward(this.#movedRight, press.direction),
        rowWidth: press.width,
        openPx: Math.abs(press.base),
        actPastOpenPx: action.actPastOpenPx,
        closedActPx:
          action.closedRowClearsItsActions === true
            ? action.revealPx() + action.actPastOpenPx
            : 0,
      },
      this.canSwipe,
    );
    const { across, down } = this.#movement;
    return outcome.kind === "act" && action.actsOn?.(across, down) === false
      ? { kind: "reveal", side: outcome.side }
      : outcome;
  }

  released(
    action: OpenAction = FIXED_ACTION,
    releaseClick: "swallow" | "handledByCaller" = "swallow",
  ): SwipeOutcome {
    const press = this.#press;
    this.#letGo();
    if (press === undefined || !this.isDragging) {
      return { kind: "rest" };
    }
    this.isDragging = false;
    this.#isClickSwallowed = releaseClick === "swallow";
    const outcome = this.#outcomeOf(press, action);
    this.#revealed =
      outcome.kind === "reveal"
        ? {
            key: press.key,
            side: outcome.side,
            offset: revealedOffset(
              outcome.side,
              press.direction,
              action.revealPx(),
            ),
          }
        : undefined;
    return outcome;
  }

  #letGo(): void {
    this.#press?.stopWatching();
    this.#press = undefined;
  }

  cancelled(): void {
    this.#letGo();
    this.isDragging = false;
  }

  /** Lets go of a finger once the row it pressed leaves the page. */
  readonly watchRow = (row: HTMLElement): (() => void) => {
    return () => {
      if (this.#press?.row === row) {
        this.cancelled();
      }
    };
  };

  reveal(
    key: string,
    side: SwipeSide,
    row: HTMLElement,
    action: OpenAction = FIXED_ACTION,
  ): void {
    this.#revealed = {
      key,
      side,
      offset: revealedOffset(side, directionOf(row), action.revealPx()),
    };
  }

  close(): void {
    this.#revealed = undefined;
  }

  /** Swallows the click that ends a swipe, and the tap that closes an open row. */
  clicked(event: MouseEvent, key: string): void {
    const isClosingTap = this.#revealed?.key === key;
    if (this.#isClickSwallowed || isClosingTap) {
      this.#isClickSwallowed = false;
      event.preventDefault();
      event.stopPropagation();
      this.close();
    }
  }
}
