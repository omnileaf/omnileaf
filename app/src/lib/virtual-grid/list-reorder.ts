import {
  type AnimationsSetting,
  getAnimationsSetting,
  hasAnimationsSetting,
} from "#lib/appearance/animations.svelte.ts";
import { measurableScaleOf } from "#lib/page/shown-scale.ts";

import {
  areaOf,
  HeldFocus,
  type HeldRow,
  isIn,
  lookedAt,
  viewOver,
} from "./held-row";
import {
  fadeTiming,
  IN_PLACE,
  isInPlace,
  movedBy,
  moveTiming,
  type Timing,
  translated,
} from "./row-motion";
import { scrollerOf } from "./scroller";

export interface DrawnRow {
  readonly key: string;
  readonly element: HTMLElement;
  readonly holdsPlace: boolean;
}

interface Shown {
  readonly box: DOMRect;
  readonly opacity: number;
}

interface Placed {
  readonly row: HeldRow;
  readonly scrollTop: number;
}

const PLACE_SLACK_PX = 1;
const FURTHEST_MOVE_IN_ROWS = 2.5;
const OVER_ITS_NEIGHBOURS: Keyframe = { zIndex: 1 };
const FADE_IN: readonly Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];

function movingPartOf(row: DrawnRow): HTMLElement {
  const [content] = row.element.children;
  return row.element instanceof HTMLLIElement && content instanceof HTMLElement
    ? content
    : row.element;
}

function isStill({ box, opacity }: Shown, now: DOMRect): boolean {
  return opacity === 1 && isInPlace(box, now);
}

function isNear({ box }: Shown, now: DOMRect): boolean {
  return (
    Math.abs(box.left - now.left) <= now.width * FURTHEST_MOVE_IN_ROWS &&
    Math.abs(box.top - now.top) <= now.height * FURTHEST_MOVE_IN_ROWS
  );
}

function movedFrom(
  { box, opacity }: Shown,
  now: DOMRect,
  scale: number,
): readonly Keyframe[] {
  return [
    { translate: translated(movedBy(box, now, scale)), opacity },
    { translate: IN_PLACE, opacity: 1 },
  ];
}

function played(
  part: HTMLElement,
  frames: readonly Keyframe[],
  { duration, easing }: Timing,
): Animation[] {
  return duration === 0
    ? []
    : [part.animate([...frames], { duration, easing })];
}

/** Keeps the book a reader is looking at in its place while its list is put in another order, and moves the rows around it into theirs. */
export class ListReorder {
  readonly #animations: AnimationsSetting | undefined;
  #before = new Map<string, Shown>();
  readonly #focus = new HeldFocus();
  #placed: Placed | undefined;
  #motions: Animation[] = [];

  constructor(animations: AnimationsSetting | undefined) {
    this.#animations = animations;
  }

  /** Notes where the rows stand before they are put in another order, and names the ones to hold in place, the one looked at first and none when the list is seen from its start. */
  leave(
    list: HTMLElement,
    rows: readonly DrawnRow[],
    isFromStart: boolean,
  ): readonly HeldRow[] {
    this.#before = new Map(
      rows.map((row) => {
        const part = movingPartOf(row);
        return [
          row.key,
          {
            box: part.getBoundingClientRect(),
            opacity: Number(getComputedStyle(part).opacity),
          },
        ];
      }),
    );
    this.stop();
    const scroller = scrollerOf(list);
    const view = viewOver(list, scroller);
    const active = document.activeElement;
    this.#focus.note(list);
    const inView = rows
      .filter(({ holdsPlace }) => holdsPlace)
      .map(({ key, element }) => ({
        key,
        element,
        box: element.getBoundingClientRect(),
      }))
      .filter(({ box }) => isIn(view, box));
    const byPlace = inView.map(({ key, box }) => ({
      key,
      topFor: () => box.top,
    }));

    const focused = inView.findIndex(({ element }) => element.contains(active));
    if (focused !== -1) {
      return this.#startingAt(byPlace, focused);
    }
    const placed = this.#stillPlaced(scroller, rows);
    if (placed !== undefined) {
      return [placed, ...byPlace.filter(({ key }) => key !== placed.key)];
    }
    const [first] = rows;
    if (
      isFromStart &&
      first !== undefined &&
      first.element.getBoundingClientRect().top >= view.top
    ) {
      return [];
    }
    return this.#startingAt(
      byPlace,
      lookedAt(
        view,
        inView.map(({ box }) => box),
      ),
    );
  }

  returnFocus(): void {
    this.#focus.giveBack();
  }

  /** Remembers the row just held, for the next change to hold it again if nothing has scrolled since. */
  landed(list: HTMLElement, held: HeldRow): void {
    this.#placed = { row: held, scrollTop: scrollerOf(list).scrollTop };
  }

  /** Moves the rows beside the held one into place under it, or every row close by when none is held, and fades in the others. */
  arrive(
    list: HTMLElement,
    rows: readonly DrawnRow[],
    held: HeldRow | undefined,
  ): void {
    const before = this.#before;
    this.#before = new Map();
    const scale = measurableScaleOf(list);
    if (this.#animations?.isOn("navigation") === false || scale === undefined) {
      return;
    }
    const isReduced = this.#animations?.isMotionReduced === true;
    const style = getComputedStyle(list);
    const view = areaOf(scrollerOf(list));
    const move = moveTiming(style);
    const fade = fadeTiming(style, isReduced);
    const heldAt = rows.findIndex(({ key }) => key === held?.key);
    this.#motions = rows.flatMap((row, at) => {
      const part = movingPartOf(row);
      const box = part.getBoundingClientRect();
      const was = before.get(row.key);
      if (!isIn(view, box) && (was === undefined || !isIn(view, was.box))) {
        return [];
      }
      if (was !== undefined && isStill(was, box)) {
        return row.key === held?.key && !isReduced
          ? played(
              row.element,
              [OVER_ITS_NEIGHBOURS, OVER_ITS_NEIGHBOURS],
              move,
            )
          : [];
      }
      const isNeighbour = heldAt === -1 || Math.abs(at - heldAt) === 1;
      return was === undefined || isReduced || !isNeighbour || !isNear(was, box)
        ? played(part, FADE_IN, fade)
        : played(part, movedFrom(was, box, scale), move);
    });
  }

  stop(): void {
    for (const motion of this.#motions) {
      motion.cancel();
    }
    this.#motions = [];
  }

  #startingAt(rows: readonly HeldRow[], index: number): readonly HeldRow[] {
    return index === -1
      ? []
      : [...rows.slice(index), ...rows.slice(0, index).toReversed()];
  }

  #stillPlaced(
    scroller: Element,
    rows: readonly DrawnRow[],
  ): HeldRow | undefined {
    const placed = this.#placed;
    this.#placed = undefined;
    return placed !== undefined &&
      Math.abs(scroller.scrollTop - placed.scrollTop) <= PLACE_SLACK_PX &&
      rows.some(({ key }) => key === placed.row.key)
      ? placed.row
      : undefined;
  }
}

/** Reads the animation setting from its context, so it is called while a component initialises. */
export function listReorder(): ListReorder {
  return new ListReorder(
    hasAnimationsSetting() ? getAnimationsSetting() : undefined,
  );
}
