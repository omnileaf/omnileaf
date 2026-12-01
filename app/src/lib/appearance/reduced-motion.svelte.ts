import { followReducedMotion } from "#lib/page/display-modes.ts";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

export class ReducedMotion {
  #removedBySystem = $state(false);

  get isRemovedBySystem(): boolean {
    return this.#removedBySystem;
  }

  get isReduced(): boolean {
    return this.#removedBySystem || window.matchMedia(REDUCED_MOTION).matches;
  }

  followSystem(isRemoved: boolean): void {
    this.#removedBySystem = isRemoved;
    followReducedMotion(isRemoved);
  }
}

export const reducedMotion = new ReducedMotion();
