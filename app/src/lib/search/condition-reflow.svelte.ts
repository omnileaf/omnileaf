import { onDestroy, tick } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import {
  getAnimationsSetting,
  hasAnimationsSetting,
} from "#lib/appearance/animations.svelte.ts";
import { reducedMotion } from "#lib/appearance/reduced-motion.svelte.ts";
import { durationMs } from "#lib/library/settle-row.ts";

const REFLOW_ITEM = "[data-condition-reflow]";

export function followConditionReflow(
  root: () => HTMLElement | null,
  conditions: () => string,
  paused: () => boolean = () => false,
): void {
  const settings = hasAnimationsSetting() ? getAnimationsSetting() : undefined;
  let previousRoot: HTMLElement | null = null;
  let previousConditions = "";
  let revision = 0;
  let playing: readonly Animation[] = [];

  function cancel(): void {
    revision++;
    for (const animation of playing) {
      animation.cancel();
    }
    playing = [];
  }

  $effect.pre(() => {
    const container = root();
    const nextConditions = conditions();
    const moves = settings?.moves("navigation") ?? !reducedMotion.isReduced;
    const mounted = container !== previousRoot;
    const changed = nextConditions !== previousConditions;
    previousRoot = container;
    previousConditions = container === null ? "" : nextConditions;

    if (!moves || container === null) {
      cancel();
      return;
    }
    if (paused()) {
      revision++;
      for (const animation of playing) {
        if (animation.playState === "running") {
          animation.pause();
        }
      }
      return;
    }
    if (!changed) {
      for (const animation of playing) {
        if (animation.playState === "paused") {
          animation.play();
        }
      }
      return;
    }

    const positions = new SvelteMap(
      mounted
        ? []
        : Array.from(
            container.querySelectorAll<HTMLElement>(REFLOW_ITEM),
            (item) => [item, item.getBoundingClientRect()],
          ),
    );
    cancel();
    const current = revision;

    void tick().then(() => {
      if (current !== revision || !container.isConnected) {
        return;
      }
      const style = getComputedStyle(container);
      const duration = durationMs(
        style.getPropertyValue("--transition-duration-move"),
      );
      if (duration === 0) {
        return;
      }
      const easing = style.getPropertyValue("--ease-emphasized").trim();
      const rtl = style.direction === "rtl";
      const shifted = Array.from(
        container.querySelectorAll<HTMLElement>(REFLOW_ITEM),
        (item) => {
          const before = positions.get(item);
          if (before === undefined) {
            return { item, frames: [{ opacity: 0 }, { opacity: 1 }] };
          }
          const after = item.getBoundingClientRect();
          const x = rtl ? before.right - after.right : before.left - after.left;
          const y = before.y - after.y;
          return x === 0 && y === 0
            ? undefined
            : {
                item,
                frames: [
                  { translate: `${String(x)}px ${String(y)}px` },
                  { translate: "0 0" },
                ],
              };
        },
      );
      playing = shifted.flatMap((shift) =>
        shift === undefined
          ? []
          : [shift.item.animate(shift.frames, { duration, easing })],
      );
    });
  });

  onDestroy(cancel);
}
