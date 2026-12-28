import { touchChoices } from "#lib/accessibility/touch-choices.svelte.ts";

const LATE_TIMER_MS = 16;
/** Browsers can run an overdue timer before a touch that already waits, so a page that was busy leaves the touch this long to arrive. */
const WAITING_TOUCH_MS = 50;
const LONGEST_WAIT_FOR_A_TOUCH_MS = 150;

interface PointerOnTarget {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly target: Element | undefined;
}

interface Hold extends PointerOnTarget {
  readonly x: number;
  readonly y: number;
  readonly at: number;
  readonly heldMs: number;
  readonly onHeld: (() => void) | undefined;
}

type SuppressedClick =
  | (Omit<PointerOnTarget, "target"> & { readonly kind: "held" })
  | (PointerOnTarget & {
      readonly kind: "cancelled";
      readonly lifted: boolean;
    });

/** Times a hold by when the finger moved, since a busy page can handle its lift before its own overdue timer. */
function isLiftOfALongHold(event: PointerEvent, hold: Hold): boolean {
  return event.type === "pointerup" && event.timeStamp - hold.at >= hold.heldMs;
}

export function coalescedMoves(event: {
  getCoalescedEvents?(): PointerEvent[];
}): readonly PointerEvent[] {
  return event.getCoalescedEvents?.() ?? [];
}

/** WebKit can report a touch's compatibility click with a mouse pointer ID. */
function isTouchCompatibilityClick(
  event: PointerEvent,
  press: SuppressedClick,
): boolean {
  return (
    press.pointerType === "touch" &&
    event.pointerType === "mouse" &&
    (press.kind === "held" ||
      (press.lifted &&
        event.target instanceof Node &&
        press.target?.contains(event.target) === true))
  );
}

export class LongPress {
  #holding: Hold | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #suppressedClick: SuppressedClick | undefined;

  constructor(
    private readonly heldMs: () => number = () => touchChoices.longPressMs,
  ) {}

  get wasHeld(): boolean {
    return this.#suppressedClick?.kind === "held";
  }

  readonly watchTarget = (target: Element): (() => void) => {
    return () => {
      if (this.#holding?.target === target) {
        this.released();
      }
      if (
        this.#suppressedClick?.kind === "cancelled" &&
        this.#suppressedClick.target === target
      ) {
        this.#suppressedClick = { ...this.#suppressedClick, lifted: true };
      }
    };
  };

  #acceptsDown(event: PointerEvent): boolean {
    const suppressed = this.#suppressedClick;
    const active =
      this.#holding ??
      (suppressed?.kind === "cancelled" && !suppressed.lifted
        ? suppressed
        : undefined);
    return (
      (!event.isTrusted || event.isPrimary) &&
      (active === undefined || active.pointerId === event.pointerId)
    );
  }

  pressed(event: PointerEvent, onHeld?: () => void): void {
    if (
      event.pointerType === "mouse" ||
      this.#holding !== undefined ||
      !this.#acceptsDown(event)
    ) {
      return;
    }
    const heldMs = this.heldMs();
    this.#holding = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      target:
        event.currentTarget instanceof Element
          ? event.currentTarget
          : undefined,
      x: event.clientX,
      y: event.clientY,
      at: event.timeStamp,
      heldMs,
      onHeld,
    };
    if (onHeld !== undefined) {
      this.#startTimer(heldMs);
    }
  }

  /** Waits again only when the page was busy through a whole wait, so a touch that waits had no chance to arrive. */
  #startTimer(
    waitMs: number,
    allowedLateMs = LATE_TIMER_MS,
    lateUntil?: number,
  ): void {
    const dueAt = performance.now() + waitMs;
    this.#timer = setTimeout(() => {
      const now = performance.now();
      const giveUpAt = lateUntil ?? now + LONGEST_WAIT_FOR_A_TOUCH_MS;
      if (now - dueAt > allowedLateMs && now < giveUpAt) {
        this.#startTimer(WAITING_TOUCH_MS, WAITING_TOUCH_MS, giveUpAt);
        return;
      }
      this.#becomeHeld();
    }, waitMs);
  }

  #becomeHeld(): void {
    const hold = this.#holding;
    this.#stopHolding();
    if (
      hold?.onHeld === undefined ||
      (hold.target !== undefined &&
        (!hold.target.isConnected || hold.target.closest("[inert]") !== null))
    ) {
      return;
    }
    this.#suppressedClick = {
      kind: "held",
      pointerId: hold.pointerId,
      pointerType: hold.pointerType,
    };
    hold.onHeld();
  }

  #stopHolding(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#holding = undefined;
  }

  moved(event: PointerEvent, crossesSlop: (travel: number) => boolean): void {
    const hold = this.#holding;
    if (hold?.pointerId !== event.pointerId) {
      return;
    }
    const isPastSlop = (point: PointerEvent) =>
      crossesSlop(
        Math.max(
          Math.abs(point.clientX - hold.x),
          Math.abs(point.clientY - hold.y),
        ),
      );
    if (isPastSlop(event) || coalescedMoves(event).some(isPastSlop)) {
      this.cancelForGesture(event);
    }
  }

  isLongHold(lift: PointerEvent): boolean {
    const hold = this.#holding;
    return (
      hold?.onHeld !== undefined &&
      hold.pointerId === lift.pointerId &&
      isLiftOfALongHold(lift, hold)
    );
  }

  cancelForGesture(event: PointerEvent): boolean {
    const hold = this.#holding;
    if (hold?.pointerId !== event.pointerId) {
      return false;
    }
    this.released();
    this.#suppressedClick = {
      kind: "cancelled",
      pointerId: hold.pointerId,
      pointerType: hold.pointerType,
      target: hold.target,
      lifted: false,
    };
    return true;
  }

  released(event?: PointerEvent): void {
    const hold = this.#holding;
    if (event === undefined) {
      this.#stopHolding();
    } else if (hold?.pointerId === event.pointerId) {
      if (isLiftOfALongHold(event, hold)) {
        this.#becomeHeld();
      } else {
        this.#stopHolding();
      }
    }
    const suppressed = this.#suppressedClick;
    if (
      suppressed?.kind === "cancelled" &&
      (event === undefined || suppressed.pointerId === event.pointerId)
    ) {
      this.#suppressedClick = { ...suppressed, lifted: true };
    }
  }

  pointerWentDown(event?: PointerEvent): void {
    if (event === undefined || this.#acceptsDown(event)) {
      this.#suppressedClick = undefined;
    }
  }

  clicked(event: MouseEvent): void {
    const suppressed = this.#suppressedClick;
    if (event.detail === 0) {
      if (suppressed?.kind === "held") {
        this.#suppressedClick = undefined;
      }
      return;
    }
    if (
      suppressed === undefined ||
      (event instanceof PointerEvent &&
        event.pointerId !== suppressed.pointerId &&
        !isTouchCompatibilityClick(event, suppressed))
    ) {
      return;
    }
    this.#suppressedClick = undefined;
    event.preventDefault();
    event.stopPropagation();
  }
}
