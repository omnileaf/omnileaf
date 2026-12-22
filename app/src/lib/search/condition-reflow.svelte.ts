import { onDestroy, tick } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import {
  getAnimationsSetting,
  hasAnimationsSetting,
} from "#lib/appearance/animations.svelte.ts";
import { reducedMotion } from "#lib/appearance/reduced-motion.svelte.ts";
import { durationMs } from "#lib/library/settle-row.ts";
import {
  getScreenshotMode,
  hasScreenshotMode,
} from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

const REFLOW_ITEM = "[data-condition-reflow]";
const QUERY = "query";
const STRIP = "[data-condition-strip]";
/** Keeps a snapping strip where it is while its conditions slide, since a browser snaps to where a condition is drawn and would scroll the slide away. */
const UNSNAPPED: Keyframe[] = [
  { scrollSnapType: "none" },
  { scrollSnapType: "none" },
];

interface ConditionRow {
  readonly root: HTMLElement | null;
  readonly conditions: readonly string[];
  readonly isComposing: boolean;
}

function itemsIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(REFLOW_ITEM));
}

function slideFrom(item: HTMLElement, before: DOMRect): Keyframe[] | undefined {
  const after = item.getBoundingClientRect();
  const isRtl = getComputedStyle(item).direction === "rtl";
  const x = isRtl ? before.right - after.right : before.left - after.left;
  const y = before.top - after.top;
  return x === 0 && y === 0
    ? undefined
    : [
        { translate: `${String(x)}px ${String(y)}px` },
        { translate: "0px 0px" },
      ];
}

/** Moves the conditions that stay into the space a change leaves and fades new ones in; the query moves only to close a gap, since moving it past a new condition would draw it over that condition. */
export function followConditionReflow(row: () => ConditionRow): void {
  const settings = hasAnimationsSetting() ? getAnimationsSetting() : undefined;
  let previousRoot: HTMLElement | null = null;
  let previousConditions = "";
  let revision = 0;
  let playing: readonly Animation[] = [];

  function settle(): void {
    revision++;
    for (const animation of playing) {
      animation.cancel();
    }
    playing = [];
  }

  function play(
    root: HTMLElement,
    places: ReadonlyMap<HTMLElement, DOMRect>,
  ): void {
    const style = getComputedStyle(root);
    const duration = durationMs(
      style.getPropertyValue("--transition-duration-move"),
    );
    if (duration === 0) {
      return;
    }
    const easing = style.getPropertyValue("--ease-emphasized").trim();
    const items = itemsIn(root);
    const hasNew = items.some((item) => !places.has(item));
    const slides = items.flatMap((item) => {
      const before = places.get(item);
      if (before === undefined) {
        return [{ item, frames: [{ opacity: 0 }, { opacity: 1 }] }];
      }
      const isHeld = hasNew && item.dataset.conditionReflow === QUERY;
      const frames = isHeld ? undefined : slideFrom(item, before);
      return frames === undefined ? [] : [{ item, frames }];
    });
    const strip = root.querySelector(STRIP);
    playing = [
      ...(strip === null ? [] : [{ item: strip, frames: UNSNAPPED }]),
      ...slides,
    ].map(({ item, frames }) => item.animate(frames, { duration, easing }));
  }

  $effect.pre(() => {
    const { root, conditions, isComposing } = row();
    const shown = conditions.join(" ");
    const moves = settings?.moves("navigation") ?? !reducedMotion.isReduced;
    const isSameRow = root === previousRoot;
    const isChanged = shown !== previousConditions;
    previousRoot = root;
    previousConditions = shown;

    if (root === null || !isSameRow || !moves || isComposing) {
      settle();
      return;
    }
    if (!isChanged) {
      return;
    }

    const places = new SvelteMap(
      itemsIn(root).map((item) => [item, item.getBoundingClientRect()]),
    );
    settle();
    const current = revision;
    void tick().then(() => {
      if (current === revision && root.isConnected) {
        play(root, places);
      }
    });
  });

  const stopFollowingMask = hasScreenshotMode()
    ? getScreenshotMode().onMaskChanged(settle)
    : undefined;
  onDestroy(() => {
    stopFollowingMask?.();
    settle();
  });
}
