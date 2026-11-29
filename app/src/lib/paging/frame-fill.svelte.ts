import { flushSync, untrack } from "svelte";

const FILL_MS_PER_FRAME = 8;

export interface FillClock {
  readonly now: () => number;
  readonly nextFrame: (fill: () => void) => number;
  readonly cancel: (frame: number) => void;
}

const FRAME_CLOCK: FillClock = {
  now: () => performance.now(),
  nextFrame: (fill) => requestAnimationFrame(fill),
  cancel: (frame) => {
    cancelAnimationFrame(frame);
  },
};

export interface FilledList {
  readonly total: () => number;
  readonly isHeld: () => boolean;
}

export class FrameFill {
  #filled = $state(0);
  #frame: number | undefined;
  readonly #list: FilledList;
  readonly #clock: FillClock;

  constructor(list: FilledList, clock: FillClock = FRAME_CLOCK) {
    this.#list = list;
    this.#clock = clock;
    $effect(() => {
      if (this.#list.isHeld()) {
        return undefined;
      }
      if (this.#list.total() > untrack(() => this.#filled)) {
        this.#fillFromTheNextFrame();
      }
      return () => {
        this.#stop();
      };
    });
  }

  get shown(): number {
    return Math.min(this.#filled, this.#list.total());
  }

  #fillFromTheNextFrame(): void {
    this.#frame ??= this.#clock.nextFrame(this.#fillOneFrame);
  }

  readonly #fillOneFrame = (): void => {
    this.#frame = undefined;
    const until = this.#clock.now() + FILL_MS_PER_FRAME;
    do {
      this.#filled += 1;
      flushSync();
    } while (this.#filled < this.#list.total() && this.#clock.now() < until);
    if (this.#filled < this.#list.total()) {
      this.#fillFromTheNextFrame();
    }
  };

  #stop(): void {
    if (this.#frame !== undefined) {
      this.#clock.cancel(this.#frame);
      this.#frame = undefined;
    }
  }
}
