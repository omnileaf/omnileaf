import type { TextDirection } from "#lib/navigation/back-swipe.ts";

import { durationMs } from "./settle-row";

const COMMITTING_SHARE = 0.25;
const FLICK_PX_PER_MS = 0.5;
const TAB_SWIPE_SLOP_PX = 8;
const SIDEWAYS_RATIO = 2;

export function crossesTabSwipeSlop(travel: number): boolean {
  return travel >= TAB_SWIPE_SLOP_PX;
}

export function isAcross({ x, y }: { x: number; y: number }): boolean {
  return (
    crossesTabSwipeSlop(Math.abs(x)) &&
    Math.abs(x) >= SIDEWAYS_RATIO * Math.abs(y)
  );
}

function textDirectionOf(area: HTMLElement): TextDirection {
  return getComputedStyle(area).direction === "rtl" ? "rtl" : "ltr";
}

function stepOf(moved: number, direction: TextDirection): 1 | -1 {
  const towardsStart = moved < 0;
  return (direction === "ltr") === towardsStart ? 1 : -1;
}

export function tabSwipedTo({
  moved,
  width,
  velocity,
  direction,
}: {
  moved: number;
  width: number;
  velocity: number;
  direction: TextDirection;
}): -1 | 0 | 1 {
  const isFar = Math.abs(moved) > width * COMMITTING_SHARE;
  const isFlick =
    Math.abs(velocity) > FLICK_PX_PER_MS &&
    Math.sign(velocity) === Math.sign(moved);
  if (moved === 0 || (!isFar && !isFlick)) {
    return 0;
  }
  return stepOf(moved, direction);
}

export function pagesAlong(count: number, stride: string): string {
  return `calc(${String(count)} * (${stride}))`;
}

export function settlesAt({
  moved,
  stride,
  step,
}: {
  moved: number;
  stride: string;
  step: -1 | 0 | 1;
}): string {
  return pagesAlong(step === 0 ? 0 : Math.sign(moved), stride);
}

const EDGE_PX = 24;
const SETTLE_DURATION = "--native-duration-grow";
const SETTLE_EASING = "--native-ease-out";
const LATE_FRAME_FACTOR = 2;

interface SwipeStart {
  readonly x: number;
  readonly y: number;
  readonly at: number;
  readonly pointer: number;
  readonly direction: TextDirection;
}

/** Leaves a touch that starts at the screen's edge to the system's own back gesture. */
function isAtEdge(x: number): boolean {
  return x < EDGE_PX || x > document.documentElement.clientWidth - EDGE_PX;
}

const SCROLLING_OVERFLOWS: ReadonlySet<string> = new Set(["auto", "scroll"]);

function scrollsSideways(element: Element): boolean {
  return (
    element.scrollWidth > element.clientWidth &&
    SCROLLING_OVERFLOWS.has(getComputedStyle(element).overflowX)
  );
}

function startsOnSidewaysScroller(
  target: EventTarget | null,
  area: HTMLElement,
): boolean {
  for (
    let element = target instanceof Element ? target : null;
    element !== null && element !== area;
    element = element.parentElement
  ) {
    if (scrollsSideways(element)) {
      return true;
    }
  }
  return false;
}

export interface TabSwipe {
  readonly onHold?: () => void;
  readonly onSwipe: (step: 1 | -1) => void;
  readonly canStep: (step: 1 | -1) => boolean;
  readonly settlesSmoothly: () => boolean;
  readonly track: () => HTMLElement | null;
  readonly stride: string;
}

export function swipesBetweenTabs({
  onHold,
  onSwipe,
  canStep,
  settlesSmoothly,
  track,
  stride,
}: TabSwipe): (area: HTMLElement) => () => void {
  return (area) => {
    let start: SwipeStart | undefined;
    let dragged: HTMLElement | null = null;
    let isSwiping = false;
    let isSettling = false;
    let settling: Animation | undefined;

    const reset = () => {
      settling?.cancel();
      settling = undefined;
      if (dragged !== null) {
        dragged.style.translate = "";
        delete dragged.dataset.swiping;
      }
      dragged = null;
      start = undefined;
      isSwiping = false;
      isSettling = false;
    };
    const settle = (
      moving: HTMLElement,
      from: number,
      to: string,
    ): Promise<boolean> => {
      isSettling = true;
      start = undefined;
      const toOffset = `${to} 0`;
      const style = getComputedStyle(moving);
      const duration = durationMs(style.getPropertyValue(SETTLE_DURATION));
      settling = moving.animate(
        [{ translate: `${String(from)}px 0` }, { translate: toOffset }],
        { duration, easing: style.getPropertyValue(SETTLE_EASING).trim() },
      );
      moving.style.translate = toOffset;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          resolve(true);
        }, duration * LATE_FRAME_FACTOR);
        void settling?.finished.then(
          () => {
            clearTimeout(timer);
            resolve(true);
          },
          () => {
            clearTimeout(timer);
            resolve(false);
          },
        );
      });
    };
    const down = (event: PointerEvent) => {
      if (
        isSettling ||
        event.pointerType !== "touch" ||
        isAtEdge(event.clientX) ||
        startsOnSidewaysScroller(event.target, area)
      ) {
        return;
      }
      start = {
        x: event.clientX,
        y: event.clientY,
        at: event.timeStamp,
        pointer: event.pointerId,
        direction: textDirectionOf(area),
      };
      dragged = track();
    };
    const move = (event: PointerEvent) => {
      if (start?.pointer !== event.pointerId) {
        return;
      }
      const moved = { x: event.clientX - start.x, y: event.clientY - start.y };
      if (!isSwiping && !isAcross(moved)) {
        if (Math.abs(moved.y) > Math.abs(moved.x)) {
          reset();
        }
        return;
      }
      if (!isSwiping) {
        onHold?.();
      }
      isSwiping = true;
      if (dragged === null) {
        return;
      }
      dragged.dataset.swiping = "";
      const isHeld = !canStep(stepOf(moved.x, start.direction));
      dragged.style.translate = isHeld ? "" : `${String(moved.x)}px 0`;
    };
    const up = (event: PointerEvent) => {
      if (start?.pointer !== event.pointerId) {
        return;
      }
      const moved = event.clientX - start.x;
      const step = isSwiping
        ? tabSwipedTo({
            moved,
            width: area.getBoundingClientRect().width,
            velocity: moved / Math.max(event.timeStamp - start.at, 1),
            direction: start.direction,
          })
        : 0;
      const committed = step !== 0 && canStep(step) ? step : 0;
      const finish = () => {
        reset();
        if (committed !== 0) {
          onSwipe(committed);
        }
      };
      const moving = dragged;
      const isDragged = moving !== null && moving.style.translate !== "";
      if (!isSwiping || !isDragged || !settlesSmoothly()) {
        finish();
        return;
      }
      void settle(
        moving,
        moved,
        settlesAt({ moved, stride, step: committed }),
      ).then((isFinished) => {
        if (isFinished) {
          finish();
        }
      });
    };

    area.addEventListener("pointerdown", down);
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerup", up);
    area.addEventListener("pointercancel", reset);
    return () => {
      area.removeEventListener("pointerdown", down);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerup", up);
      area.removeEventListener("pointercancel", reset);
      reset();
    };
  };
}
