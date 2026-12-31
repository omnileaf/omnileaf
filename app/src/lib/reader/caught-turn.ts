import {
  copyWithItsScroll,
  type ScreenCopy,
} from "#lib/navigation/previous-screens.ts";
import type { SlideUnderWay } from "#lib/reader/page-flight.ts";

/** A page turn into the next book, caught on its way so the next book's own reader carries it on. */
export interface CaughtTurn {
  readonly screenLeft: ScreenCopy;
  /** Absent when the turn was still holding for the next book. */
  readonly slide: SlideUnderWay | undefined;
  /** How far across the next page still is, in pixels. */
  readonly shift: number;
}

export interface TurningReader {
  readonly letTurnStart: () => Promise<void>;
  readonly catchTurn: () => CaughtTurn | undefined;
}

export function caughtTurn(
  turned: HTMLElement,
  slide: SlideUnderWay | undefined,
  shift: number,
): CaughtTurn {
  const screenLeft = copyWithItsScroll(turned);
  screenLeft.content.style.cssText = turned.style.cssText;
  screenLeft.content.style.translate = "none";
  return { screenLeft, slide, shift };
}
