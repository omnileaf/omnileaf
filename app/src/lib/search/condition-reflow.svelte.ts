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
interface ConditionRow {
  readonly root: HTMLElement | null;
  readonly conditions: readonly string[];
  readonly isComposing: boolean;
}

interface Drawn {
  readonly height: number;
  readonly places: ReadonlyMap<HTMLElement, DOMRect>;
}

function itemsIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(REFLOW_ITEM));
}

function drawnIn(root: HTMLElement): Drawn {
  return {
    height: root.getBoundingClientRect().height,
    places: new SvelteMap(
      itemsIn(root).map((item) => [item, item.getBoundingClientRect()]),
    ),
  };
}

/** How far `after` starts past where `before` started, along the reading direction. */
function gapBefore(before: DOMRect, after: DOMRect, isRtl: boolean): number {
  return isRtl ? after.right - before.right : before.left - after.left;
}

/** Slides a condition from where it was, without the snapping that would scroll its strip along with it. */
function conditionSlide(
  before: DOMRect,
  after: DOMRect,
  isRtl: boolean,
): Keyframe[] | undefined {
  const gap = gapBefore(before, after, isRtl);
  const x = isRtl ? -gap : gap;
  const y = before.top - after.top;
  return x === 0 && y === 0
    ? undefined
    : [
        {
          translate: `${String(x)}px ${String(y)}px`,
          scrollSnapAlign: "none",
        },
        { translate: "0px 0px", scrollSnapAlign: "none" },
      ];
}

/** Slides the words inside the query's own box, since moving the box would push its far end out of the field. */
function querySlide(
  before: DOMRect,
  after: DOMRect,
  isRtl: boolean,
): Keyframe[] | undefined {
  const gap = gapBefore(before, after, isRtl);
  return gap > 0
    ? [{ textIndent: `${String(gap)}px` }, { textIndent: "0px" }]
    : undefined;
}

/** Moves the conditions that stay into the space a change leaves and fades new ones in; the query moves only to close a gap, since moving it past a new condition would draw it over that condition. A row that grows or loses a line settles at once, since sliding would draw its conditions over what is below. */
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

  function play(root: HTMLElement, { height, places }: Drawn): void {
    const style = getComputedStyle(root);
    const duration = durationMs(
      style.getPropertyValue("--transition-duration-move"),
    );
    if (duration === 0) {
      return;
    }
    const easing = style.getPropertyValue("--ease-emphasized").trim();
    const isRtl = style.direction === "rtl";
    const items = itemsIn(root);
    const hasNew = items.some((item) => !places.has(item));
    const isSameHeight = root.getBoundingClientRect().height === height;
    playing = items
      .flatMap((item) => {
        const before = places.get(item);
        if (before === undefined) {
          return [{ item, frames: [{ opacity: 0 }, { opacity: 1 }] }];
        }
        const isQuery = item.dataset.conditionReflow === QUERY;
        if (!isSameHeight || (isQuery && hasNew)) {
          return [];
        }
        const slide = isQuery ? querySlide : conditionSlide;
        const frames = slide(before, item.getBoundingClientRect(), isRtl);
        return frames === undefined ? [] : [{ item, frames }];
      })
      .map(({ item, frames }) => item.animate(frames, { duration, easing }));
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

    const drawn = drawnIn(root);
    settle();
    const current = revision;
    void tick().then(() => {
      if (current === revision && root.isConnected) {
        play(root, drawn);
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
