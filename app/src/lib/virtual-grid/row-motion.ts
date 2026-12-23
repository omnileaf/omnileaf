import type { Platform } from "#lib/ipc/bindings.ts";
import { durationMs } from "#lib/library/settle-row.ts";
import { currentPlatform } from "#lib/page/platform.ts";

export interface Timing {
  readonly duration: number;
  readonly easing: string;
}

interface TimingTokens {
  readonly duration: string;
  readonly easing: string;
}

export interface MovedBy {
  readonly x: number;
  readonly y: number;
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

function timingOf(style: CSSStyleDeclaration, tokens: TimingTokens): Timing {
  const easing = style.getPropertyValue(tokens.easing).trim();
  return {
    duration: durationMs(style.getPropertyValue(tokens.duration)),
    easing: CSS.supports("animation-timing-function", easing)
      ? easing
      : style.getPropertyValue("--ease-out").trim(),
  };
}

export function moveTiming(style: CSSStyleDeclaration): Timing {
  return timingOf(style, MOVES[currentPlatform()]);
}

export function fadeTiming(
  style: CSSStyleDeclaration,
  isReduced: boolean,
): Timing {
  return timingOf(style, isReduced ? REDUCED_FADE : FADE);
}

const STILL_WITHIN_PX = 1;

/** Whether a row is where it was, for scrolling holds it only to the nearest pixel. */
export function isInPlace(was: DOMRect, now: DOMRect): boolean {
  return (
    Math.abs(was.left - now.left) < STILL_WITHIN_PX &&
    Math.abs(was.top - now.top) < STILL_WITHIN_PX
  );
}

/** How far a row drawn at `scale` stood from where it is laid out now. */
export function movedBy(was: DOMRect, now: DOMRect, scale: number): MovedBy {
  return { x: (was.left - now.left) / scale, y: (was.top - now.top) / scale };
}

export function translated({ x, y }: MovedBy): string {
  return `${String(x)}px ${String(y)}px`;
}

export const IN_PLACE = "0px 0px";
