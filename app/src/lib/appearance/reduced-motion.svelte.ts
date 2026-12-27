import { MediaQuery } from "svelte/reactivity";

import {
  followSystemMotion,
  type SystemMotion,
} from "#lib/page/display-modes.ts";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

interface MotionQuery {
  readonly current: boolean;
}

export class ReducedMotion {
  readonly #query: MotionQuery;
  #reported: SystemMotion | undefined = $state();

  constructor(query: MotionQuery = new MediaQuery(REDUCED_MOTION)) {
    this.#query = query;
  }

  get isReduced(): boolean {
    return this.#reported === undefined
      ? this.#query.current
      : this.#reported === "removed";
  }

  /** Whether the phone's Remove animations is on, which plays no fade where reduced motion keeps a short one. */
  get isRemoved(): boolean {
    return this.#reported === "removed";
  }

  followSystem(isRemoved: boolean): void {
    this.#reported = isRemoved ? "removed" : "kept";
    followSystemMotion(this.#reported);
  }
}

export const reducedMotion = new ReducedMotion();
