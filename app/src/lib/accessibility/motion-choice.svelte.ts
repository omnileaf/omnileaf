import {
  ANIMATION_GROUPS,
  getAnimationsSetting,
} from "#lib/appearance/animations.svelte.ts";
import { reducedMotion } from "#lib/appearance/reduced-motion.svelte.ts";

/** One switch over every group of animations, which the system's own setting holds on. */
export class MotionChoice {
  readonly #animations = getAnimationsSetting();

  get isHeldBySystem(): boolean {
    return reducedMotion.isReduced;
  }

  get isReduced(): boolean {
    return (
      this.isHeldBySystem ||
      ANIMATION_GROUPS.every((group) => !this.#animations.isOn(group))
    );
  }

  toggle(): void {
    const plays = this.isReduced;
    for (const group of ANIMATION_GROUPS) {
      this.#animations.turn(group, plays);
    }
  }
}
