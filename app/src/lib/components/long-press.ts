import { touchChoices } from "#lib/accessibility/touch-choices.svelte.ts";

interface PointerOnTarget {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly target: Element | undefined;
}

interface Hold extends PointerOnTarget {
  readonly x: number;
  readonly y: number;
  readonly timer: ReturnType<typeof setTimeout> | undefined;
}

type SuppressedClick =
  | (Omit<PointerOnTarget, "target"> & { readonly kind: "held" })
  | (PointerOnTarget & {
      readonly kind: "cancelled";
      readonly lifted: boolean;
    });

function coalescedMoves(event: {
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
    const { pointerId, pointerType } = event;
    const target =
      event.currentTarget instanceof Element ? event.currentTarget : undefined;
    this.#holding = {
      pointerId,
      pointerType,
      target,
      x: event.clientX,
      y: event.clientY,
      timer:
        onHeld === undefined
          ? undefined
          : this.#startHold({ pointerId, pointerType, target }, onHeld),
    };
  }

  #startHold(
    press: PointerOnTarget,
    onHeld: () => void,
  ): ReturnType<typeof setTimeout> {
    return setTimeout(() => {
      this.#holding = undefined;
      const { pointerId, pointerType, target } = press;
      if (
        target !== undefined &&
        (!target.isConnected || target.closest("[inert]") !== null)
      ) {
        return;
      }
      this.#suppressedClick = { kind: "held", pointerId, pointerType };
      onHeld();
    }, this.heldMs());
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
    if (event === undefined || this.#holding?.pointerId === event.pointerId) {
      clearTimeout(this.#holding?.timer);
      this.#holding = undefined;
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
