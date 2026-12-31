import type { AnimationsSetting } from "#lib/appearance/animations.svelte.ts";
import type { PhonePlatform } from "#lib/page/platform.ts";
import { durationMs } from "#lib/library/settle-row.ts";

import type { PageTurnStyle } from "./reader-settings.svelte.ts";

export const PAGE_TURN_DURATION = {
  instant: 0,
  fast: 220,
  normal: 350,
  slow: 500,
} as const satisfies Record<Exclude<PageTurnStyle, "slide">, number>;

export function canSlidePageTurn(
  speed: PageTurnStyle,
  animations: AnimationsSetting,
  phone: PhonePlatform | undefined,
): boolean {
  return (
    speed !== "instant" &&
    !animations.isMotionReduced &&
    (speed !== "slide" || phone === "android" || animations.isOn("reader"))
  );
}

export interface SlidePath {
  readonly from: number;
  readonly to: number;
}

export interface TurnsOnScreen {
  readonly low: number;
  readonly high: number;
}

const ONLY_THE_PAGE: TurnsOnScreen = { low: 0, high: 0 };
const SLIDE_EASINGS = {
  fromRest: "--ease-emphasized",
  inMotion: "--ease-out",
} as const satisfies Record<string, string>;

export type SlideStart = keyof typeof SLIDE_EASINGS;

export type SlideSettle = "curve" | "spring";

interface SettleTokens {
  readonly duration: string;
  readonly easings: Record<SlideStart, string>;
}

const SETTLES = {
  curve: { duration: "--transition-duration-slide", easings: SLIDE_EASINGS },
  spring: {
    duration: "--transition-duration-fast-spatial",
    easings: {
      fromRest: "--ease-fast-spatial",
      inMotion: "--ease-fast-spatial",
    },
  },
} as const satisfies Record<SlideSettle, SettleTokens>;

export interface SlideTiming {
  readonly duration: number;
  readonly easing: string;
  readonly overshoot: number;
}

/** A slide already moving, told so that another page stack can go on with it from where it has got to. */
export interface SlideUnderWay {
  readonly from: number;
  readonly timing: SlideTiming;
  readonly startedAt: CSSNumberish;
}

export function turnsOnScreen(
  path: SlidePath,
  width: number,
  nextSide: number,
): TurnsOnScreen {
  if (width <= 0) {
    return ONLY_THE_PAGE;
  }
  const nearest = Math.min(path.from, path.to) / width;
  const farthest = Math.max(path.from, path.to) / width;
  const leftmost = Math.floor(-1 - farthest) + 1;
  const rightmost = Math.ceil(1 - nearest) - 1;
  const ends = [leftmost * nextSide + 0, rightmost * nextSide + 0];
  return { low: Math.min(...ends), high: Math.max(...ends) };
}

interface SlideMotion {
  readonly start: SlideStart;
  readonly settle: SlideSettle;
}

export function slideTiming(
  element: Element,
  { start, settle }: SlideMotion,
  pageTurn: PageTurnStyle = "slide",
): SlideTiming {
  const style = getComputedStyle(element);
  const tokens = SETTLES[settle];
  const easing = style.getPropertyValue(tokens.easings[start]).trim();
  const tokenDuration = durationMs(style.getPropertyValue(tokens.duration));
  return {
    duration:
      tokenDuration <= 0 || pageTurn === "slide"
        ? tokenDuration
        : PAGE_TURN_DURATION[pageTurn],
    easing,
    overshoot: overshootOf(easing),
  };
}

/** How far past its end a `linear()` easing carries, as a share of the whole move, so a spring's bounce never uncovers the screen. */
export function overshootOf(easing: string): number {
  const stops = /^linear\((?<stops>.*)\)$/.exec(easing)?.groups?.stops;
  if (stops === undefined) {
    return 0;
  }
  const outputs = stops.split(",").map((stop) => Number.parseFloat(stop));
  return Math.max(0, ...outputs.filter(Number.isFinite).map((out) => out - 1));
}
