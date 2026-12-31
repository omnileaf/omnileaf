import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

import { TOUCH_SLOP_PX } from "#lib/components/ui/touch-slop.ts";

export interface TouchPoint {
  readonly x: number;
  readonly y: number;
}

interface Fingers extends TouchPoint {
  readonly gap: number;
}

type Pair = readonly [Touch, Touch];

type Hold =
  | {
      readonly kind: "landed";
      readonly by: Pair;
      readonly from: Fingers;
    }
  | {
      readonly kind: "pinching";
      readonly by: Pair;
      readonly from: Fingers;
      at: TouchPoint;
    }
  | { readonly kind: "oneLeft"; from: TouchPoint; pans: boolean };

interface PinchHandlers {
  /** Says when two fingers take the element and when the last of them has left it. */
  readonly holding: (isHeld: boolean) => void;
  /** Two fingers are down, which is no tap and no swipe. */
  readonly landed: () => void;
  /** The fingers moved, and the page answers whether it can follow them yet. */
  readonly started: (at: TouchPoint) => boolean;
  readonly moved: (at: TouchPoint, spread: number) => void;
  readonly ended: (at: TouchPoint) => void;
  /** The finger left on the glass moves the page on and answers what it used of the way. */
  readonly pannedOn: (by: TouchPoint, event: TouchEvent) => TouchPoint;
  readonly lifted: (event: TouchEvent) => void;
}

function middleOf([one, other]: Pair): Fingers {
  return {
    x: (one.clientX + other.clientX) / 2,
    y: (one.clientY + other.clientY) / 2,
    gap: Math.hypot(one.clientX - other.clientX, one.clientY - other.clientY),
  };
}

function touchesOn(element: Element, event: TouchEvent): readonly Touch[] {
  return [...event.touches].filter(
    ({ target }) => target instanceof Node && element.contains(target),
  );
}

/** The same two fingers where they are now, or nothing once one of them has left. */
function stillDown(
  [one, other]: Pair,
  touches: readonly Touch[],
): Pair | undefined {
  const now = (finger: Touch) =>
    touches.find(({ identifier }) => identifier === finger.identifier);
  const [first, second] = [now(one), now(other)];
  return first === undefined || second === undefined
    ? undefined
    : [first, second];
}

function hasMoved(from: Fingers, to: Fingers): boolean {
  return (
    Math.abs(to.gap - from.gap) >= TOUCH_SLOP_PX ||
    Math.hypot(to.x - from.x, to.y - from.y) >= TOUCH_SLOP_PX
  );
}

/** Follows two fingers on an element in place of the browser, whose own pinch no script can undo on Android. */
export function followsPinch(handlers: PinchHandlers): Attachment<HTMLElement> {
  return (element) => {
    let hold: Hold | undefined;

    function become(next: Hold | undefined): void {
      const wasHeld = hold !== undefined;
      hold = next;
      if (wasHeld !== (next !== undefined)) {
        handlers.holding(!wasHeld);
      }
    }

    function take(event: TouchEvent): void {
      if (event.cancelable) {
        event.preventDefault();
      }
    }

    function endPinch(): void {
      if (hold?.kind === "pinching") {
        handlers.ended(hold.at);
      }
      become(undefined);
    }

    function pairIn(touches: readonly Touch[]): Pair | undefined {
      return hold === undefined || hold.kind === "oneLeft"
        ? undefined
        : stillDown(hold.by, touches);
    }

    function land(by: Pair): void {
      become({ kind: "landed", by, from: middleOf(by) });
    }

    function onStart(event: TouchEvent): void {
      const touches = touchesOn(element, event);
      const [one, other] = touches;
      const isHeld = pairIn(touches) !== undefined;
      if (!isHeld) {
        endPinch();
      }
      if (one === undefined || other === undefined) {
        return;
      }
      take(event);
      handlers.landed();
      if (!isHeld) {
        land([one, other]);
      }
    }

    /** Waits for the finger to set out by itself, as fingers seldom lift at once and the page would move as the last one goes. */
    function panOn(
      left: Extract<Hold, { kind: "oneLeft" }>,
      at: TouchPoint,
      event: TouchEvent,
    ): void {
      const by = { x: left.from.x - at.x, y: left.from.y - at.y };
      if (!left.pans) {
        left.pans = Math.hypot(by.x, by.y) >= TOUCH_SLOP_PX;
        left.from = left.pans ? at : left.from;
        return;
      }
      const used = handlers.pannedOn(by, event);
      left.from = { x: left.from.x - used.x, y: left.from.y - used.y };
    }

    function onMove(event: TouchEvent): void {
      const touches = touchesOn(element, event);
      const [one] = touches;
      if (hold === undefined || one === undefined) {
        return;
      }
      if (hold.kind === "oneLeft") {
        if (event.cancelable) {
          event.preventDefault();
          panOn(hold, { x: one.clientX, y: one.clientY }, event);
        }
        return;
      }
      const by = pairIn(touches);
      if (by === undefined) {
        return;
      }
      take(event);
      const fingers = middleOf(by);
      if (hold.kind === "landed") {
        if (hasMoved(hold.from, fingers) && handlers.started(fingers)) {
          become({ kind: "pinching", by, from: fingers, at: fingers });
        }
        return;
      }
      hold.at = fingers;
      handlers.moved(fingers, fingers.gap / Math.max(1, hold.from.gap));
    }

    function onLift(event: TouchEvent): void {
      const touches = touchesOn(element, event);
      const [one, other] = touches;
      if (hold === undefined || pairIn(touches) !== undefined) {
        return;
      }
      if (one === undefined && hold.kind === "oneLeft" && hold.pans) {
        handlers.lifted(event);
      }
      endPinch();
      if (one === undefined) {
        return;
      }
      if (other !== undefined) {
        land([one, other]);
        return;
      }
      become({
        kind: "oneLeft",
        from: { x: one.clientX, y: one.clientY },
        pans: false,
      });
    }

    const blocking = { passive: false } as const;
    const off = [
      on(element, "touchstart", onStart, blocking),
      on(element, "touchmove", onMove, blocking),
      on(element, "touchend", onLift),
      on(element, "touchcancel", onLift),
    ];
    return () => {
      for (const stop of off) {
        stop();
      }
      endPinch();
    };
  };
}
