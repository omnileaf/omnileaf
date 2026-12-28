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
  #swiper: number | undefined;
  #countsFrom = 0;

  constructor(private readonly minDistancePx: number) {}

  started(event: PointerEvent): void {
    const { pointerId, clientX: x, clientY: y } = event;
    this.#start =
      event.timeStamp < this.#countsFrom ? undefined : { pointerId, x, y };
    this.#swiper = undefined;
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
    this.#swiper = event.pointerId;
    return across < 0 ? "next" : "previous";
  }

  /** Leaves out every finger that landed before then, even one a busy page tells of only after it. */
  countsFrom(time: number): void {
    this.#start = undefined;
    this.#countsFrom = time;
  }

  cancelled(): void {
    this.#start = undefined;
    this.#swiper = undefined;
  }

  /** Says yes once, to the click of the finger that swiped, since a busy page can get the click of an earlier tap after the swipe. */
  isClickASwipe(clickedBy = this.#swiper): boolean {
    const isSwipe = this.#swiper !== undefined && clickedBy === this.#swiper;
    if (isSwipe) {
      this.#swiper = undefined;
    }
    return isSwipe;
  }
}
