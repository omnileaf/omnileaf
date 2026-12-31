/** Which way a row is swiped, along the reading direction: toward its end is right in left-to-right text. */
export type SwipeSide = "towardEnd" | "towardStart";

export type SwipeOutcome =
  | { readonly kind: "rest" }
  | { readonly kind: "reveal"; readonly side: SwipeSide }
  | { readonly kind: "act"; readonly side: SwipeSide };

const REVEAL_PX = 48;
const ACT_SHARE = 0.5;
const FARTHEST_ACT_SHARE = 0.85;
const ROW_SWIPE_SLOP_PX = 10;
const CLEARLY_SIDEWAYS_RATIO = 2;

export interface SwipeEnd {
  /** Pixels moved toward the row's inline end, negative toward its start. */
  readonly travel: number;
  readonly rowWidth: number;
  readonly openPx: number;
  readonly actPastOpenPx: number;
  readonly closedActPx?: number;
}

export function swipeOutcome(
  swiped: SwipeEnd,
  canSwipe: (side: SwipeSide) => boolean,
): SwipeOutcome {
  const side: SwipeSide = swiped.travel > 0 ? "towardEnd" : "towardStart";
  const distance = Math.abs(swiped.travel);
  if (distance < REVEAL_PX || !canSwipe(side)) {
    return { kind: "rest" };
  }
  const halfRow = swiped.rowWidth * ACT_SHARE;
  const actAt =
    swiped.openPx === 0
      ? Math.max(
          halfRow,
          Math.min(
            swiped.closedActPx ?? 0,
            swiped.rowWidth * FARTHEST_ACT_SHARE,
          ),
        )
      : Math.max(halfRow, swiped.openPx + swiped.actPastOpenPx);
  return distance >= actAt ? { kind: "act", side } : { kind: "reveal", side };
}

export function crossesRowSwipeSlop(travel: number): boolean {
  return travel > ROW_SWIPE_SLOP_PX;
}

export function isSidewaysDrag(across: number, down: number): boolean {
  return (
    crossesRowSwipeSlop(Math.abs(across)) && Math.abs(across) > Math.abs(down)
  );
}

/** A finger scrolling a list drifts sideways too, so a swipe that removes something waits for a drag no scroll would make. */
export function isClearlySidewaysDrag(across: number, down: number): boolean {
  return (
    isSidewaysDrag(across, down) &&
    Math.abs(across) >= Math.abs(down) * CLEARLY_SIDEWAYS_RATIO
  );
}

export function travelToward(
  movedRight: number,
  direction: "ltr" | "rtl",
): number {
  return direction === "rtl" ? -movedRight : movedRight;
}
