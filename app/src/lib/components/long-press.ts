import { touchChoices } from "#lib/accessibility/touch-choices.svelte.ts";

interface Hold {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class LongPress {
  #holding: Hold | undefined;
  #wasHeld = false;

  constructor(
    private readonly heldMs: () => number = () => touchChoices.longPressMs,
  ) {}

  get wasHeld(): boolean {
    return this.#wasHeld;
  }

  pressed(event: PointerEvent, onHeld: () => void): void {
    if (event.pointerType === "mouse") {
      return;
    }
    this.released();
    this.#holding = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      timer: setTimeout(() => {
        this.#holding = undefined;
        this.#wasHeld = true;
        onHeld();
      }, this.heldMs()),
    };
  }

  moved(event: PointerEvent, crossesSlop: (travel: number) => boolean): void {
    const hold = this.#holding;
    if (hold?.pointerId !== event.pointerId) {
      return;
    }
    const across = Math.abs(event.clientX - hold.x);
    const down = Math.abs(event.clientY - hold.y);
    if (crossesSlop(Math.max(across, down))) {
      this.released();
    }
  }

  released(): void {
    clearTimeout(this.#holding?.timer);
    this.#holding = undefined;
  }

  pointerWentDown(): void {
    this.#wasHeld = false;
  }

  clicked(event: MouseEvent): void {
    const endsHold = this.#wasHeld && event.detail > 0;
    this.#wasHeld = false;
    if (endsHold) {
      event.preventDefault();
      event.stopPropagation();
    }
  }
}
