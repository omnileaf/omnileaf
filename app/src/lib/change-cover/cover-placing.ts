import type { CoverPlacement } from "#lib/ipc/bindings.ts";
import type { Size } from "#lib/reader/page-fit.ts";
import type { PageShare } from "#lib/reader/page-rotation.ts";

/** The part of an upright picture the frame shows, in the picture's own pixels; the cover's shape gives its height. */
export interface Placing {
  readonly left: number;
  readonly top: number;
  readonly width: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Two fingers on the frame, measured in widths of the frame from its top left. */
export interface FingerPair {
  readonly middle: Point;
  readonly apart: number;
}

export interface FirstPlace {
  /** Where a picture wider than it is high starts, which is the side read first for a page. */
  readonly startsAt: "left" | "middle" | "right";
  /** The part of the page the reader is showing. */
  readonly shown?: PageShare | undefined;
}

export const COVER_HEIGHT_PER_WIDTH = 1.5;
export const LEAST_ZOOM = 100;
export const MOST_ZOOM = 400;
export const ZOOM_STEP = 25;
const PARTS = 1_000_000;
/** About what the series page's cover draws on a sharp phone. */
const SMALL_WIDTH = 400;

const between = (value: number, least: number, most: number): number =>
  Math.max(least, Math.min(most, value));

const widestPart = ({ width, height }: Size): number =>
  Math.min(width, height / COVER_HEIGHT_PER_WIDTH);

/** The size of a whole picture in the shape it is drawn in, which for a page whose file says it is turned is the other way round than the size known of it. */
export function wholeSize(drawn: Size, known: Size | undefined): Size {
  if (known === undefined) {
    return drawn;
  }
  const isTurned =
    (known.width - known.height) * (drawn.width - drawn.height) < 0;
  return isTurned ? { width: known.height, height: known.width } : known;
}

/** Holds the frame inside the picture, so the picture always fills it. */
function held({ left, top, width }: Placing, size: Size): Placing {
  return {
    left: between(left, 0, size.width - width),
    top: between(top, 0, size.height - width * COVER_HEIGHT_PER_WIDTH),
    width,
  };
}

function aroundMiddle(
  { left, top, width }: Placing,
  size: Size,
  to: number,
): Placing {
  const grown = (width - to) / 2;
  return held(
    {
      left: left + grown,
      top: top + grown * COVER_HEIGHT_PER_WIDTH,
      width: to,
    },
    size,
  );
}

export function firstPlacing(
  size: Size,
  { startsAt, shown }: FirstPlace,
): Placing {
  const width = widestPart(size);
  const middle = (size.width - width) / 2;
  if (shown !== undefined) {
    return held(
      {
        left: (shown.x + shown.width / 2) * size.width - width / 2,
        top: shown.y * size.height,
        width,
      },
      size,
    );
  }
  const starts = { left: 0, middle, right: size.width - width };
  return {
    left: size.width > size.height ? starts[startsAt] : middle,
    top: 0,
    width,
  };
}

export function zoomOf({ width }: Placing, size: Size): number {
  return (LEAST_ZOOM * widestPart(size)) / width;
}

export function zoomedTo(placing: Placing, size: Size, zoom: number): Placing {
  return aroundMiddle(
    placing,
    size,
    (LEAST_ZOOM * widestPart(size)) / between(zoom, LEAST_ZOOM, MOST_ZOOM),
  );
}

export function movedBy(placing: Placing, size: Size, by: Point): Placing {
  return held(
    { ...placing, left: placing.left + by.x, top: placing.top + by.y },
    size,
  );
}

export function centredOn(placing: Placing, size: Size, spot: Point): Placing {
  const { width } = placing;
  return held(
    {
      left: spot.x - width / 2,
      top: spot.y - (width * COVER_HEIGHT_PER_WIDTH) / 2,
      width,
    },
    size,
  );
}

export function pinched(
  placing: Placing,
  size: Size,
  { from, to }: { readonly from: FingerPair; readonly to: FingerPair },
): Placing {
  if (from.apart <= 0 || to.apart <= 0) {
    return placing;
  }
  const widest = widestPart(size);
  const width = between(
    (placing.width * from.apart) / to.apart,
    (widest * LEAST_ZOOM) / MOST_ZOOM,
    widest,
  );
  return held(
    {
      left: placing.left + from.middle.x * placing.width - to.middle.x * width,
      top: placing.top + from.middle.y * placing.width - to.middle.y * width,
      width,
    },
    size,
  );
}

export function isSmall({ width }: Placing): boolean {
  return width < SMALL_WIDTH;
}

/** Rounds so that the part never reaches past the picture's edges, which the library refuses. */
export function coverPlacement(
  { left, top, width }: Placing,
  size: Size,
): CoverPlacement {
  const parts = {
    left: Math.floor((left * PARTS) / size.width),
    top: Math.floor((top * PARTS) / size.height),
  };
  const toFoot =
    ((PARTS - parts.top) * size.height) / (COVER_HEIGHT_PER_WIDTH * size.width);
  return {
    ...parts,
    width: Math.max(
      1,
      Math.floor(
        Math.min((width * PARTS) / size.width, PARTS - parts.left, toFoot),
      ),
    ),
  };
}

/** Draws the whole picture behind a frame of the cover's shape, moved and enlarged by a transform alone so that a drag lays nothing out again. */
export function drawnBehindFrame(placing: Placing, size: Size): string {
  const widest = widestPart(size);
  const zoom = widest / placing.width;
  const percent = (part: number, whole: number): string =>
    `${String((100 * part) / whole)}%`;
  return [
    "max-inline-size: none",
    `inline-size: ${percent(size.width, widest)}`,
    `block-size: ${percent(size.height, widest * COVER_HEIGHT_PER_WIDTH)}`,
    `transform: translate(${percent(-placing.left * zoom, size.width)}, ${percent(-placing.top * zoom, size.height)}) scale(${String(zoom)})`,
  ].join("; ");
}
