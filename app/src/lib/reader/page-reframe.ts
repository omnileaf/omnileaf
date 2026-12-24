import { type MotionTiming } from "#lib/page/android-motion.svelte.ts";
import { measurableScaleOf } from "#lib/page/shown-scale.ts";

import { isSideways, type PageRotation } from "./page-rotation.ts";

export const PAGE_REFRAME = "reader-page-reframe";

const FULL_TURN = 360;
const HALF_TURN = 180;
const FRAMED_IMAGE = "img[data-guided-panel]";
const ARTWORK = "img[data-page-artwork]";

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Edges {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** How one page is drawn: whole, at an angle and a width measured along its own top edge, or as the part of it inside a frame. */
type PageView =
  | {
      readonly kind: "whole";
      readonly centre: Point;
      readonly angle: number;
      readonly width: number;
    }
  | {
      readonly kind: "part";
      readonly image: DOMRect;
      readonly frame: Edges;
    };

/** The point of the screen that stays where it is, and which way round a page turns about it. */
export interface Hold {
  readonly held: Point;
  readonly way: TurnWay;
}

export type PageViews = ReadonlyMap<HTMLImageElement, PageView>;

function centreOf(box: DOMRect): Point {
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/** The four insets of a computed `inset()`, which leaves out the sides that repeat. */
function insetsOf(clipPath: string): Edges {
  const lengths = /^inset\((?<sides>[^)]*)\)/
    .exec(clipPath)
    ?.groups?.sides?.split(" ")
    .map((side) => Number.parseFloat(side)) ?? [0];
  const [top = 0, right = top, bottom = top, left = right] = lengths;
  return { top, right, bottom, left };
}

function frameShown(box: HTMLElement, shownScale: number): Edges {
  const style = getComputedStyle(box);
  const scale =
    shownScale * (style.scale === "none" ? 1 : Number.parseFloat(style.scale));
  const inset = insetsOf(style.clipPath);
  const { top, right, bottom, left } = box.getBoundingClientRect();
  return {
    top: top + inset.top * scale,
    right: right - inset.right * scale,
    bottom: bottom - inset.bottom * scale,
    left: left + inset.left * scale,
  };
}

function wholeView(
  box: HTMLElement,
  angle: PageRotation,
  shownScale: number,
): PageView {
  const style = getComputedStyle(box);
  const scale = style.scale === "none" ? 1 : Number.parseFloat(style.scale);
  const turned = style.rotate === "none" ? 0 : Number.parseFloat(style.rotate);
  const length = isSideways(angle) ? box.offsetHeight : box.offsetWidth;
  return {
    kind: "whole",
    centre: centreOf(box.getBoundingClientRect()),
    angle: angle + turned,
    width: length * scale * shownScale,
  };
}

export type TurnWay = "clockwise" | "shorter";

/** How far back from `to` a page starts when it turns there from `from`. */
function turnBetween(from: number, to: number, way: TurnWay): number {
  const onward = (((to - from) % FULL_TURN) + FULL_TURN) % FULL_TURN;
  return way === "shorter" && onward > HALF_TURN
    ? FULL_TURN - onward
    : 0 - onward;
}

function px(...lengths: readonly number[]): string {
  return lengths.map((length) => `${String(length)}px`).join(" ");
}

function wholeFrames(
  box: HTMLElement,
  from: Extract<PageView, { kind: "whole" }>,
  to: Extract<PageView, { kind: "whole" }>,
  { held, way }: Hold,
  shownScale: number,
): Keyframe[] | undefined {
  const scale = from.width / to.width;
  const turn = turnBetween(from.angle, to.angle, way);
  const radians = (turn * Math.PI) / HALF_TURN;
  const away = { x: to.centre.x - held.x, y: to.centre.y - held.y };
  const moved = {
    x:
      from.centre.x -
      held.x -
      scale * (away.x * Math.cos(radians) - away.y * Math.sin(radians)),
    y:
      from.centre.y -
      held.y -
      scale * (away.x * Math.sin(radians) + away.y * Math.cos(radians)),
  };
  const still = { translate: "0px 0px", rotate: "0deg", scale: "1" };
  const start = {
    translate: px(moved.x / shownScale, moved.y / shownScale),
    rotate: `${String(turn)}deg`,
    scale: String(scale),
  };
  if (!Number.isFinite(scale) || (turn === 0 && Math.abs(scale - 1) < 0.001)) {
    return undefined;
  }
  const { left, top } = box.getBoundingClientRect();
  const transformOrigin = px(
    (held.x - left) / shownScale,
    (held.y - top) / shownScale,
  );
  return [
    { transformOrigin, ...start },
    { transformOrigin, ...still },
  ];
}

/** Moves the box a part of the page is framed in as a camera would, its image starting where it was drawn and its edges starting at the frame it had. */
function partFrames(
  box: HTMLElement,
  from: Extract<PageView, { kind: "part" }>,
  to: Extract<PageView, { kind: "part" }>,
  shownScale: number,
): Keyframe[] | undefined {
  const scale = from.image.width / to.image.width;
  if (!Number.isFinite(scale)) {
    return undefined;
  }
  const { left, top, width, height } = box.getBoundingClientRect();
  const start = {
    x: from.image.left - scale * (to.image.left - left),
    y: from.image.top - scale * (to.image.top - top),
  };
  const inset = px(
    (from.frame.top - start.y) / scale / shownScale,
    (width - (from.frame.right - start.x) / scale) / shownScale,
    (height - (from.frame.bottom - start.y) / scale) / shownScale,
    (from.frame.left - start.x) / scale / shownScale,
  );
  const placed = { transformOrigin: "0px 0px", overflow: "visible" };
  return [
    {
      ...placed,
      translate: px(
        (start.x - left) / shownScale,
        (start.y - top) / shownScale,
      ),
      scale: String(scale),
      clipPath: `inset(${inset})`,
    },
    {
      ...placed,
      translate: "0px 0px",
      scale: "1",
      clipPath: "inset(0px 0px 0px 0px)",
    },
  ];
}

/** Carries the pages in view from how they were drawn to how they are drawn now, whether turned, fitted anew or framed on another part. */
export class PageReframe {
  #playing: Animation[] = [];

  get isPlaying(): boolean {
    return this.#playing.some(
      ({ playState }) => playState === "running" || playState === "paused",
    );
  }

  views(cell: Element, angle: PageRotation): PageViews {
    const shownScale = measurableScaleOf(cell);
    const views = new Map<HTMLImageElement, PageView>();
    if (shownScale === undefined) {
      return views;
    }
    for (const image of cell.querySelectorAll<HTMLImageElement>(ARTWORK)) {
      const box = image.parentElement;
      if (box !== null) {
        views.set(
          image,
          image.matches(FRAMED_IMAGE)
            ? {
                kind: "part",
                image: image.getBoundingClientRect(),
                frame: frameShown(box, shownScale),
              }
            : wholeView(box, angle, shownScale),
        );
      }
    }
    return views;
  }

  /** Measures the pages where they are laid out rather than where a move has got to, and lets the move go on undisturbed. */
  asLaidOut<Result>(measure: () => Result): Result {
    const moving = this.#playing
      .filter(({ playState }) => playState !== "finished")
      .map((motion) => ({ motion, at: motion.currentTime }));
    for (const { motion } of moving) {
      motion.currentTime = motion.effect?.getComputedTiming().endTime ?? null;
    }
    const measured = measure();
    for (const { motion, at } of moving) {
      motion.currentTime = at;
    }
    return measured;
  }

  /** Starts every page off where it was drawn, holding still the point of it that `hold` names. */
  play(
    cell: Element,
    before: PageViews,
    angle: PageRotation,
    hold: Hold,
    { duration, easing }: MotionTiming,
  ): void {
    this.stop();
    const shownScale = measurableScaleOf(cell);
    if (duration === 0 || shownScale === undefined) {
      return;
    }
    for (const [image, to] of this.views(cell, angle)) {
      const from = before.get(image);
      const box = image.parentElement;
      if (from === undefined || box === null) {
        continue;
      }
      const frames =
        from.kind === "whole" && to.kind === "whole"
          ? wholeFrames(box, from, to, hold, shownScale)
          : from.kind === "part" && to.kind === "part"
            ? partFrames(box, from, to, shownScale)
            : undefined;
      if (frames !== undefined) {
        this.#playing.push(
          box.animate(frames, { id: PAGE_REFRAME, duration, easing }),
        );
      }
    }
  }

  stop(): void {
    for (const motion of this.#playing) {
      motion.cancel();
    }
    this.#playing = [];
  }
}
