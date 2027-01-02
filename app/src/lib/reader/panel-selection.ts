import { assertNever } from "#lib/assert-never.ts";
import type {
  PagePanelRect,
  PanelPreviewRequest,
  PanelTurn,
} from "#lib/ipc/bindings.ts";
import type { Size } from "./page-fit.ts";
import {
  type PageRotation,
  type PageShare,
  turnedPageSize,
} from "./page-rotation.ts";

/** Whole pixels of the page at its own size and as the reader has turned it, with the right and bottom edges left out. */
export interface Selection {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface CropPage {
  readonly path: PanelPreviewRequest["path"];
  readonly index: number;
  /** How the page was turned when its crop was opened, which the crop keeps however it is turned later. */
  readonly rotation: PageRotation;
  /** The part of the page the reader is showing, which the selection starts from. */
  readonly shown?: PagePanelRect | undefined;
}

export const CORNERS = [
  "topLeft",
  "topRight",
  "bottomLeft",
  "bottomRight",
] as const;
export type Corner = (typeof CORNERS)[number];

/** The share of the page left out on each side of a selection the reader has not changed yet. */
const FIRST_MARGIN = 1 / 8;

const isLeft = (corner: Corner): boolean =>
  corner === "topLeft" || corner === "bottomLeft";
const isTop = (corner: Corner): boolean =>
  corner === "topLeft" || corner === "topRight";

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function firstSelection(size: Size, shown?: PagePanelRect): Selection {
  if (shown !== undefined) {
    return {
      left: shown.x,
      top: shown.y,
      right: shown.x + shown.width,
      bottom: shown.y + shown.height,
    };
  }
  return {
    left: Math.floor(size.width * FIRST_MARGIN),
    top: Math.floor(size.height * FIRST_MARGIN),
    right: Math.ceil(size.width * (1 - FIRST_MARGIN)),
    bottom: Math.ceil(size.height * (1 - FIRST_MARGIN)),
  };
}

const TURNS: Readonly<Record<PageRotation, PanelTurn>> = {
  0: "upright",
  90: "quarter",
  180: "half",
  270: "threeQuarters",
};

type CropArea = Omit<PanelPreviewRequest, "path" | "generation">;

function unturned(
  { left, top, right, bottom }: Selection,
  { width, height }: Size,
  rotation: PageRotation,
): Selection {
  switch (rotation) {
    case 0:
      return { left, top, right, bottom };
    case 90:
      return {
        left: top,
        top: width - right,
        right: bottom,
        bottom: width - left,
      };
    case 180:
      return {
        left: width - right,
        top: height - bottom,
        right: width - left,
        bottom: height - top,
      };
    case 270:
      return {
        left: height - bottom,
        top: left,
        right: height - top,
        bottom: right,
      };
    default:
      return assertNever(rotation);
  }
}

/** Finds a selection on the page as it is before the reader turns it, for the app's core to cut out and turn the same way. */
export function cropArea(
  selection: Selection,
  shownSize: Size,
  rotation: PageRotation,
): CropArea {
  const { left, top, right, bottom } = unturned(selection, shownSize, rotation);
  const page = turnedPageSize(shownSize, rotation);
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    pageWidth: page.width,
    pageHeight: page.height,
    turn: TURNS[rotation],
  };
}

/** The part of a page as its file has it that `part` of the turned page shows, in shares of the page. */
export function unturnedShare(
  { x, y, width, height }: PagePanelRect,
  turnedSize: Size,
  rotation: PageRotation,
): PageShare {
  const area = cropArea(
    { left: x, top: y, right: x + width, bottom: y + height },
    turnedSize,
    rotation,
  );
  return {
    x: area.x / area.pageWidth,
    y: area.y / area.pageHeight,
    width: area.width / area.pageWidth,
    height: area.height / area.pageHeight,
  };
}

export function pagePoint(box: DOMRect, size: Size, point: Point): Point {
  return {
    x: clamp(((point.x - box.left) * size.width) / box.width, 0, size.width),
    y: clamp(((point.y - box.top) * size.height) / box.height, 0, size.height),
  };
}

export function selectionBetween(start: Point, end: Point): Selection {
  return {
    left: Math.min(start.x, end.x),
    top: Math.min(start.y, end.y),
    right: Math.max(start.x, end.x),
    bottom: Math.max(start.y, end.y),
  };
}

export function isEmpty(selection: Selection): boolean {
  return selection.left >= selection.right || selection.top >= selection.bottom;
}

export function cornerPoint(selection: Selection, corner: Corner): Point {
  return {
    x: isLeft(corner) ? selection.left : selection.right,
    y: isTop(corner) ? selection.top : selection.bottom,
  };
}

export function nearestCorner(selection: Selection, point: Point): Corner {
  const isNearLeft = 2 * point.x < selection.left + selection.right;
  const isNearTop = 2 * point.y < selection.top + selection.bottom;
  if (isNearTop) {
    return isNearLeft ? "topLeft" : "topRight";
  }
  return isNearLeft ? "bottomLeft" : "bottomRight";
}

/** Moves one corner, which stops a pixel short of the edges across from it and at the edges of the page. */
export function moveCorner(
  selection: Selection,
  { corner, to }: { readonly corner: Corner; readonly to: Point },
  size: Size,
): Selection {
  const { left, top, right, bottom } = selection;
  return {
    left: isLeft(corner) ? clamp(to.x, 0, right - 1) : left,
    right: isLeft(corner) ? right : clamp(to.x, left + 1, size.width),
    top: isTop(corner) ? clamp(to.y, 0, bottom - 1) : top,
    bottom: isTop(corner) ? bottom : clamp(to.y, top + 1, size.height),
  };
}
