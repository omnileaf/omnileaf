import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

import { TOUCH_SLOP_PX } from "#lib/components/ui/touch-slop.ts";
import type { MotionTiming } from "#lib/page/android-motion.svelte.ts";

import {
  askedPastLimits,
  askedPull,
  shownPastLimits,
  shownPull,
  type ZoomRange,
} from "./zoom-limits.ts";

export const EDGE_GIVE = "reader-edge-give";

/** How far a page can still move to show more on either side, in px. */
export interface PanRoom {
  readonly before: number;
  readonly after: number;
}

export interface PanRooms {
  readonly across: PanRoom | undefined;
  readonly down: PanRoom | undefined;
}

interface GiveOptions {
  /** The way the page can still pan, or nothing while it gives no way at its edges. */
  readonly rooms: () => PanRooms | undefined;
  /** The browser's own pinch and its limits, or nothing where the browser follows no pinch. */
  readonly browserPinch: () =>
    { readonly scale: number; readonly range: ZoomRange } | undefined;
  readonly timing: (element: Element) => MotionTiming;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Pinching {
  readonly centre: Point;
  gap: number;
  at: Point;
  /** How far past the browser's limit the fingers went, 1 being the limit itself. */
  past: number;
}

type Hold =
  | { readonly kind: "still" }
  | { readonly kind: "finger"; readonly from: Point; at: Point; pulls: boolean }
  | ({ readonly kind: "pinch" } & Pinching);

/** What is left of a limit the browser holds by itself, so that all of a pinch past it shows here. */
const AT_LIMIT: ZoomRange = { least: 1, most: 1 };
const NEAR_LIMIT = 0.01;
const AT_EDGE_PX = 1;
const REST = { translate: "0px 0px", scale: "1" } as const;

function px(length: number): string {
  return `${String(length)}px`;
}

function pointOf(touch: Touch): Point {
  return { x: touch.clientX, y: touch.clientY };
}

/** How far past an edge a finger has pulled once it moves on by `by`: nothing while the page itself can still follow. */
function pulledOn(pull: number, by: number, room: PanRoom | undefined): number {
  if (room === undefined) {
    return 0;
  }
  if (pull === 0) {
    const left = by > 0 ? room.before : room.after;
    return left < AT_EDGE_PX ? by : 0;
  }
  const pulled = pull + by;
  return Math.sign(pulled) === Math.sign(pull) ? pulled : 0;
}

interface GivenWay {
  /** Where a point that rests at `at` is drawn now. */
  readonly drawn: (at: Point) => Point;
  /** Where a point drawn at `at` comes to rest. */
  readonly atRest: (at: Point) => Point;
}

const NOT_GIVEN: GivenWay = { drawn: (at) => at, atRest: (at) => at };

function shownAway(element: Element): {
  readonly shown: Point;
  readonly scale: number;
} {
  const style = getComputedStyle(element);
  const [x = 0, y = 0] = style.translate
    .split(" ")
    .map((length) => Number.parseFloat(length) || 0);
  return { shown: { x, y }, scale: Number.parseFloat(style.scale) || 1 };
}

/** How far the page around an element is drawn from where it rests, for a place measured while it gives way. */
export function givenWayAround(element: Element | null | undefined): GivenWay {
  const page = element?.closest("[data-reader-preview]");
  if (page === null || page === undefined) {
    return NOT_GIVEN;
  }
  const { shown, scale } = shownAway(page);
  if (shown.x === 0 && shown.y === 0 && scale === 1) {
    return NOT_GIVEN;
  }
  const { left, top, width, height } = page.getBoundingClientRect();
  const centre = {
    x: left + width / 2 - shown.x,
    y: top + height / 2 - shown.y,
  };
  return {
    drawn: (at) => ({
      x: centre.x + shown.x + (at.x - centre.x) * scale,
      y: centre.y + shown.y + (at.y - centre.y) * scale,
    }),
    atRest: (at) => ({
      x: centre.x + (at.x - shown.x - centre.x) / scale,
      y: centre.y + (at.y - shown.y - centre.y) / scale,
    }),
  };
}

/** Lets a page the browser pans or pinches follow the fingers a little past its edges and limits, and eases it back once they lift. */
export function givesAtEdges({
  rooms,
  browserPinch,
  timing,
}: GiveOptions): Attachment<HTMLElement> {
  return (element) => {
    let hold: Hold = { kind: "still" };
    let pull: Point = { x: 0, y: 0 };
    let settling: Animation | undefined;

    function draw(translate: Point, scale: number): void {
      element.style.translate = `${px(translate.x)} ${px(translate.y)}`;
      element.style.scale = String(scale);
    }

    function isDrawnAway(): boolean {
      return element.style.translate !== "" || element.style.scale !== "";
    }

    function clear(): void {
      element.style.removeProperty("translate");
      element.style.removeProperty("scale");
      element.style.removeProperty("will-change");
    }

    /** Stops the page where a move back has got to. */
    function caught(): { readonly shown: Point; readonly scale: number } {
      if (settling === undefined) {
        return { shown: { x: 0, y: 0 }, scale: 1 };
      }
      const away = shownAway(element);
      settling.cancel();
      settling = undefined;
      draw(away.shown, away.scale);
      return away;
    }

    function settle(): void {
      hold = { kind: "still" };
      pull = { x: 0, y: 0 };
      if (!isDrawnAway()) {
        return;
      }
      const from = {
        translate: element.style.translate,
        scale: element.style.scale,
      };
      clear();
      const { duration, easing } = timing(element);
      if (duration === 0) {
        return;
      }
      const motion = element.animate([from, REST], {
        id: EDGE_GIVE,
        duration,
        easing,
      });
      settling = motion;
      motion.addEventListener("finish", () => {
        if (settling === motion) {
          settling = undefined;
        }
      });
    }

    function startPinch(one: Touch, other: Touch): void {
      const { scale } = caught();
      const { left, top, width, height } = element.getBoundingClientRect();
      const [a, b] = [pointOf(one), pointOf(other)];
      hold = {
        kind: "pinch",
        centre: { x: left + width / 2, y: top + height / 2 },
        gap: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        past: askedPastLimits(scale, AT_LIMIT),
      };
    }

    function onStart(event: TouchEvent): void {
      const [one, other] = event.touches;
      if (one !== undefined && other !== undefined) {
        if (browserPinch() !== undefined) {
          startPinch(one, other);
        } else {
          hold = { kind: "still" };
        }
        return;
      }
      if (one === undefined) {
        return;
      }
      const isCaught = settling !== undefined;
      const { shown } = caught();
      pull = {
        x: askedPull(shown.x, element.offsetWidth),
        y: askedPull(shown.y, element.offsetHeight),
      };
      const at = pointOf(one);
      hold = { kind: "finger", from: at, at, pulls: isCaught };
    }

    function followFinger(
      finger: Extract<Hold, { kind: "finger" }>,
      at: Point,
    ): void {
      const by = { x: at.x - finger.at.x, y: at.y - finger.at.y };
      finger.at = at;
      if (!finger.pulls) {
        finger.pulls =
          Math.hypot(at.x - finger.from.x, at.y - finger.from.y) >=
          TOUCH_SLOP_PX;
        return;
      }
      const room = rooms();
      const pulled = {
        x: pulledOn(pull.x, by.x, room?.across),
        y: pulledOn(pull.y, by.y, room?.down),
      };
      if (pulled.x === 0 && pulled.y === 0) {
        if (isDrawnAway()) {
          clear();
        }
      } else {
        element.style.willChange = "translate, scale";
        draw(
          {
            x: shownPull(pulled.x, element.offsetWidth),
            y: shownPull(pulled.y, element.offsetHeight),
          },
          1,
        );
      }
      pull = pulled;
    }

    function followPinch(
      pinch: Extract<Hold, { kind: "pinch" }>,
      one: Touch,
      other: Touch,
    ): void {
      const browser = browserPinch();
      if (browser === undefined) {
        return;
      }
      const [a, b] = [pointOf(one), pointOf(other)];
      const gap = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const spread = gap / pinch.gap;
      pinch.gap = gap;
      const { scale, range } = browser;
      const isPast =
        (spread < 1 && scale <= range.least + NEAR_LIMIT) ||
        (spread > 1 && scale >= range.most - NEAR_LIMIT);
      if (pinch.past === 1) {
        pinch.past = isPast ? spread : 1;
      } else {
        const past = pinch.past * spread;
        pinch.past = past > 1 === pinch.past > 1 ? past : 1;
      }
      if (pinch.past === 1) {
        clear();
        return;
      }
      const shown = shownPastLimits(pinch.past, AT_LIMIT);
      element.style.willChange = "translate, scale";
      draw(
        {
          x: (pinch.at.x - pinch.centre.x) * (1 - shown),
          y: (pinch.at.y - pinch.centre.y) * (1 - shown),
        },
        shown,
      );
    }

    function onMove(event: TouchEvent): void {
      const [one, other] = event.touches;
      if (one === undefined) {
        return;
      }
      if (hold.kind === "finger" && other === undefined) {
        followFinger(hold, pointOf(one));
      } else if (hold.kind === "pinch" && other !== undefined) {
        followPinch(hold, one, other);
      }
    }

    function onLift(event: TouchEvent): void {
      if (event.touches.length === 0 || hold.kind === "pinch") {
        settle();
      }
    }

    const passive = { passive: true } as const;
    const off = [
      on(element, "touchstart", onStart, passive),
      on(element, "touchmove", onMove, passive),
      on(element, "touchend", onLift, passive),
      on(element, "touchcancel", onLift, passive),
    ];
    return () => {
      for (const stop of off) {
        stop();
      }
      settling?.cancel();
      clear();
    };
  };
}
