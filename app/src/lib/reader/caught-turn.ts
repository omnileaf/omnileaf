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
  /** Whether the book left turns its pages from right to left. */
  readonly isReversed: boolean;
}

export interface TurningReader {
  readonly letTurnStart: () => Promise<void>;
  readonly catchTurn: () => CaughtTurn | undefined;
}

const PICTURE_PLACE = "picture-place";

/** A copied picture is fetched again and stays blank until it comes, so the copy takes the ones already drawn from the screen about to go. */
function copyTakingPictures(turned: HTMLElement): ScreenCopy {
  const pictures = [...turned.querySelectorAll("img")];
  for (const picture of pictures) {
    picture.replaceWith(document.createElement(PICTURE_PLACE));
  }
  const copy = copyWithItsScroll(turned);
  const places = copy.content.querySelectorAll(PICTURE_PLACE);
  for (const [index, place] of places.entries()) {
    place.replaceWith(...pictures.slice(index, index + 1));
  }
  return copy;
}

export function caughtTurn(
  turned: HTMLElement,
  { slide, shift, isReversed }: Omit<CaughtTurn, "screenLeft">,
): CaughtTurn {
  const screenLeft = copyTakingPictures(turned);
  screenLeft.content.style.cssText = turned.style.cssText;
  screenLeft.content.style.translate = "none";
  return { screenLeft, slide, shift, isReversed };
}
