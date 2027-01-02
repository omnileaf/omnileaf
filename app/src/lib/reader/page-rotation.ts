import type { SpreadPlace } from "./cropped-pages.ts";
import type { Size } from "./page-fit.ts";

export type PageRotation = 0 | 90 | 180 | 270;

const CLOCKWISE: Record<PageRotation, PageRotation> = {
  0: 90,
  90: 180,
  180: 270,
  270: 0,
};

export function turnPageClockwise(rotation: PageRotation): PageRotation {
  return CLOCKWISE[rotation];
}

export function isSideways(rotation: PageRotation): boolean {
  return rotation === 90 || rotation === 270;
}

export function turnedPageSize(page: Size, rotation: PageRotation): Size {
  return isSideways(rotation)
    ? { width: page.height, height: page.width }
    : page;
}

interface PlacedBox extends Size {
  readonly left: number;
  readonly top: number;
}

/** The box to give a framed image before it is rotated so its rotated picture fills `frame`; a rotated image is placed by its centre. */
export function unturnedBox(
  frame: { readonly image: Size; readonly left: number; readonly top: number },
  rotation: PageRotation,
): PlacedBox {
  const { image, left, top } = frame;
  return rotation === 0
    ? { ...image, left, top }
    : {
        ...turnedPageSize(image, rotation),
        left: left + image.width / 2,
        top: top + image.height / 2,
      };
}

/** A part of a page as its file has it, in shares of the page's width and height. */
export interface PageShare extends Size {
  readonly x: number;
  readonly y: number;
}

export interface ArtworkPoint {
  readonly x: number;
  readonly y: number;
}

export function turnArtworkPoint(
  point: ArtworkPoint,
  from: PageRotation,
  to: PageRotation,
): ArtworkPoint {
  const fullTurn = 360;
  switch ((to - from + fullTurn) % fullTurn) {
    case 90:
      return { x: 1 - point.y, y: point.x };
    case 180:
      return { x: 1 - point.x, y: 1 - point.y };
    case 270:
      return { x: point.y, y: 1 - point.x };
    default:
      return point;
  }
}

/** The same point of a page once the page is shown at another angle. */
export function turnedPlace(
  place: SpreadPlace,
  from: PageRotation,
  to: PageRotation,
): SpreadPlace {
  const { x, y } = turnArtworkPoint(
    { x: place.shareAcross, y: place.shareDown },
    from,
    to,
  );
  return { ...place, shareAcross: x, shareDown: y };
}
