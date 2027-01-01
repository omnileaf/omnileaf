import type { Attachment } from "svelte/attachments";

import {
  type AndroidMotionAllowed,
  fadeIn,
  settleTiming,
} from "#lib/page/android-motion.svelte.ts";

export const UP_NEXT_FADES = "up-next-fades";
export const UP_NEXT_RISES = "up-next-rises";
export const TICK_DRAWS = "up-next-tick-draws";

const RISE_PX = 30;
/** The share of the drawing that the tick's short stroke takes, as long as it is beside the long one. */
const SHORT_STROKE_SHARE = 1 / 3;
const STROKES = {
  short: { starts: 0, ends: SHORT_STROKE_SHARE, slopeDeg: 45 },
  long: { starts: SHORT_STROKE_SHARE, ends: 1, slopeDeg: -45 },
} as const;

export type TickStroke = keyof typeof STROKES;

function easeOut(share: number): number {
  return 1 - (1 - share) ** 3;
}

function strokeFrames({
  starts,
  ends,
  slopeDeg,
}: (typeof STROKES)[TickStroke]): Keyframe[] {
  const drawn = (share: number) =>
    `rotate(${String(slopeDeg)}deg) scaleX(${String(share)}) rotate(${String(-slopeDeg)}deg)`;
  return [
    { offset: 0, transform: drawn(0) },
    { offset: starts, transform: drawn(0) },
    { offset: ends, transform: drawn(1) },
    { offset: 1, transform: drawn(1) },
  ];
}

/** Marks a book just finished on an Android phone, once each time it is opened: the tick draws itself and the figures count up to what was read. */
export class BookFinish {
  readonly #allowed: () => AndroidMotionAllowed;
  readonly #strokes: Partial<Record<TickStroke, Element | undefined>> = {};
  #counted = $state(0);
  #isMarked = $state(false);
  #frame: number | undefined;

  constructor(allowed: () => AndroidMotionAllowed) {
    this.#allowed = allowed;
  }

  get isTickDrawn(): boolean {
    return this.#isMarked || this.#allowed() !== "moves";
  }

  /** How much of each figure is shown, from none to all of it. */
  get counted(): number {
    return this.#allowed() === "moves" ? this.#counted : 1;
  }

  stroke(stroke: TickStroke): Attachment {
    return (element) => {
      this.#strokes[stroke] = element;
      return () => {
        this.#strokes[stroke] = undefined;
      };
    };
  }

  mark(screen: Element): void {
    if (this.#isMarked) {
      return;
    }
    this.#isMarked = true;
    if (this.#allowed() !== "moves") {
      this.#counted = 1;
      return;
    }
    const { duration } = settleTiming(screen);
    for (const stroke of ["short", "long"] as const) {
      this.#strokes[stroke]?.animate(strokeFrames(STROKES[stroke]), {
        id: TICK_DRAWS,
        duration,
      });
    }
    this.#countUp(duration);
  }

  #countUp(duration: number): void {
    const started = performance.now();
    const count = (now: number) => {
      const share = Math.min(1, Math.max(0, now - started) / duration);
      this.#counted = easeOut(share);
      this.#frame = share < 1 ? requestAnimationFrame(count) : undefined;
    };
    this.#frame = requestAnimationFrame(count);
  }

  stop(): void {
    if (this.#frame !== undefined) {
      cancelAnimationFrame(this.#frame);
      this.#frame = undefined;
    }
    this.#counted = 1;
  }
}

/** Brings the end of a book in where no page turn carries it: its ground fades in and what it says rises on it. */
export function riseIn(
  screen: Element,
  words: Element,
  allowed: AndroidMotionAllowed,
): void {
  fadeIn(screen, UP_NEXT_FADES, allowed);
  if (allowed !== "moves") {
    return;
  }
  words.animate(
    [{ translate: `0 ${String(RISE_PX)}px` }, { translate: "0 0" }],
    { id: UP_NEXT_RISES, ...settleTiming(words) },
  );
}
