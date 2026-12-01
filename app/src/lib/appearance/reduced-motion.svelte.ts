import { SvelteSet } from "svelte/reactivity";

import { followReducedMotion } from "#lib/page/display-modes.ts";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

const SYSTEM = "system";

export class ReducedMotion {
  readonly #removedBy = new SvelteSet<typeof SYSTEM>();

  get isRemovedBySystem(): boolean {
    return this.#removedBy.has(SYSTEM);
  }

  get isReduced(): boolean {
    return this.isRemovedBySystem || window.matchMedia(REDUCED_MOTION).matches;
  }

  followSystem(isRemoved: boolean): void {
    if (isRemoved) {
      this.#removedBy.add(SYSTEM);
    } else {
      this.#removedBy.delete(SYSTEM);
    }
    followReducedMotion(isRemoved);
  }
}

export const reducedMotion = new ReducedMotion();
