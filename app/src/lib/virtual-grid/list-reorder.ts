import {
  type AnimationsSetting,
  getAnimationsSetting,
  hasAnimationsSetting,
} from "#lib/appearance/animations.svelte.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import { durationMs } from "#lib/library/settle-row.ts";
import { currentPlatform } from "#lib/page/platform.ts";
import { measurableScaleOf } from "#lib/page/shown-scale.ts";

import { scrollerOf } from "./scroller";

export interface DrawnRow {
  readonly key: string;
  readonly element: HTMLElement;
  readonly holdsPlace: boolean;
}

/** A row and how far below the top of the window it stands. */
export interface HeldRow {
  readonly key: string;
  readonly top: number;
}

interface Timing {
  readonly duration: number;
  readonly easing: string;
}

interface TimingTokens {
  readonly duration: string;
  readonly easing: string;
}

interface View {
  readonly top: number;
  readonly bottom: number;
}

interface Shown {
  readonly box: DOMRect;
  readonly opacity: number;
}

interface Placed {
  readonly row: HeldRow;
  readonly scrollTop: number;
}

const DESKTOP_MOVE: TimingTokens = {
  duration: "--transition-duration-grow",
  easing: "--ease-out",
};

const MOVES: Readonly<Record<Platform, TimingTokens>> = {
  android: {
    duration: "--transition-duration-fast-spatial",
    easing: "--ease-fast-spatial",
  },
  ios: {
    duration: "--transition-duration-move",
    easing: "--ease-emphasized",
  },
  linux: DESKTOP_MOVE,
  macos: DESKTOP_MOVE,
  windows: DESKTOP_MOVE,
};
const FADE: TimingTokens = {
  duration: "--transition-duration-fade",
  easing: "--ease-out",
};
const REDUCED_FADE: TimingTokens = {
  duration: "--transition-duration-fade-reduced",
  easing: "--ease-out",
};
const PLACE_SLACK_PX = 1;
const MOST_CORRECTIONS = 4;
const FURTHEST_MOVE_IN_ROWS = 2.5;
const OVER_ITS_NEIGHBOURS: Keyframe = { zIndex: 1 };
const FADE_IN: readonly Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
const PINNED: readonly string[] = ["sticky", "fixed"];

function timingOf(style: CSSStyleDeclaration, tokens: TimingTokens): Timing {
  const easing = style.getPropertyValue(tokens.easing).trim();
  return {
    duration: durationMs(style.getPropertyValue(tokens.duration)),
    easing: CSS.supports("animation-timing-function", easing)
      ? easing
      : style.getPropertyValue("--ease-out").trim(),
  };
}

function areaOf(scroller: Element): View {
  if (scroller === document.scrollingElement) {
    return { top: 0, bottom: window.innerHeight };
  }
  const { top, bottom } = scroller.getBoundingClientRect();
  return { top, bottom: Math.min(bottom, window.innerHeight) };
}

function isPinnedOver(element: Element, top: number): boolean {
  const { position, visibility } = getComputedStyle(element);
  if (!PINNED.includes(position) || visibility === "hidden") {
    return false;
  }
  const box = element.getBoundingClientRect();
  return box.top <= top && box.bottom > top;
}

function viewOver(list: HTMLElement, scroller: Element): View {
  const area = areaOf(scroller);
  let top = area.top;
  for (
    let at: Element = list;
    at !== scroller && at.parentElement !== null;
    at = at.parentElement
  ) {
    for (const beside of at.parentElement.children) {
      if (beside !== at && isPinnedOver(beside, top)) {
        top = beside.getBoundingClientRect().bottom;
      }
    }
  }
  return { top, bottom: area.bottom };
}

function isIn(view: View, box: DOMRect): boolean {
  return box.bottom > view.top && box.top < view.bottom;
}

function isWholeIn(view: View, box: DOMRect): boolean {
  return box.top >= view.top && box.bottom <= view.bottom;
}

function movingPartOf(row: DrawnRow): HTMLElement {
  const [content] = row.element.children;
  return row.element instanceof HTMLLIElement && content instanceof HTMLElement
    ? content
    : row.element;
}

function isStill({ box, opacity }: Shown, now: DOMRect): boolean {
  return (
    opacity === 1 &&
    Math.abs(box.left - now.left) < PLACE_SLACK_PX &&
    Math.abs(box.top - now.top) < PLACE_SLACK_PX
  );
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
  const x = (box.left - now.left) / scale;
  const y = (box.top - now.top) / scale;
  return [
    { translate: `${String(x)}px ${String(y)}px`, opacity },
    { translate: "0px 0px", opacity: 1 },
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
  #focused: HTMLElement | undefined;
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
    this.#focused =
      active instanceof HTMLElement && list.contains(active)
        ? active
        : undefined;
    const inView = rows
      .filter(({ holdsPlace }) => holdsPlace)
      .map(({ key, element }) => ({
        key,
        element,
        box: element.getBoundingClientRect(),
      }))
      .filter(({ box }) => isIn(view, box));
    const byPlace = inView.map(({ key, box }) => ({ key, top: box.top }));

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
    const whole = inView.findIndex(({ box }) => isWholeIn(view, box));
    return this.#startingAt(
      byPlace,
      whole === -1 ? inView.findIndex(({ box }) => box.top < view.top) : whole,
    );
  }

  /** WebKit scrolls to a focused element a moment later unless the focus comes before the scrolling. */
  returnFocus(): void {
    const focused = this.#focused;
    this.#focused = undefined;
    if (
      focused?.isConnected === true &&
      (document.activeElement === document.body ||
        document.activeElement === null)
    ) {
      focused.focus({ preventScroll: true });
    }
  }

  /** Scrolls until the held row stands where it stood, looking again after each scroll at which rows are drawn. */
  async hold(
    list: HTMLElement,
    held: HeldRow,
    rowOf: () => Element | undefined,
    look: () => Promise<void>,
  ): Promise<void> {
    const scroller = scrollerOf(list);
    for (let pass = 0; pass < MOST_CORRECTIONS; pass += 1) {
      const row = rowOf();
      const scale = measurableScaleOf(scroller);
      if (row === undefined || scale === undefined || !list.isConnected) {
        break;
      }
      const before = scroller.scrollTop;
      scroller.scrollTop =
        before + (row.getBoundingClientRect().top - held.top) / scale;
      if (Math.abs(scroller.scrollTop - before) < PLACE_SLACK_PX) {
        break;
      }
      await look();
    }
    this.#placed = { row: held, scrollTop: scroller.scrollTop };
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
    const move = timingOf(style, MOVES[currentPlatform()]);
    const fade = timingOf(style, isReduced ? REDUCED_FADE : FADE);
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
