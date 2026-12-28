export type SwipeTurn = "next" | "previous";

interface Point {
  readonly x: number;
  readonly y: number;
}

interface SwipeStart extends Point {
  readonly pointerId: number;
}

export class Swipe {
  #start: SwipeStart | undefined;
  #isClickSwallowed = false;

  constructor(private readonly minDistancePx: number) {}

  started(event: PointerEvent): void {
    const { pointerId, clientX: x, clientY: y } = event;
    this.#start = { pointerId, x, y };
    this.#isClickSwallowed = false;
  }

  isMadeBy(event: PointerEvent): boolean {
    return this.#start?.pointerId === event.pointerId;
  }

  moved(event: PointerEvent): number | undefined {
    const start = this.#start;
    if (start?.pointerId !== event.pointerId) {
      return undefined;
    }
    const across = event.clientX - start.x;
    const down = event.clientY - start.y;
    return Math.abs(across) > Math.abs(down) ? across : undefined;
  }

  ended(event: PointerEvent): SwipeTurn | undefined {
    const start = this.#start;
    if (start?.pointerId !== event.pointerId) {
      return undefined;
    }
    this.#start = undefined;
    const across = event.clientX - start.x;
    const down = event.clientY - start.y;
    if (
      Math.abs(across) < this.minDistancePx ||
      Math.abs(across) <= Math.abs(down)
    ) {
      return undefined;
    }
    this.#isClickSwallowed = true;
    return across < 0 ? "next" : "previous";
  }

  cancelled(): void {
    this.#start = undefined;
    this.#isClickSwallowed = false;
  }

  isClickASwipe(): boolean {
    const isSwipe = this.#isClickSwallowed;
    this.#isClickSwallowed = false;
    return isSwipe;
  }
}
