/** How far a chosen Android cover sits inside its tile at its sides and top. */
export const COVER_INSIDE_TILE = 2;

/** How far the words of a chosen Android tile rise with its smaller cover. */
const PICKED_LIFT = 4;

/** The box a chosen tile's frame fills, read from the tile's `::before`. */
export function frameOf(tile: Element): DOMRect {
  const frame = getComputedStyle(tile, "::before");
  const box = tile.getBoundingClientRect();
  return new DOMRect(
    box.left + Number.parseFloat(frame.left),
    box.top + Number.parseFloat(frame.top),
    Number.parseFloat(frame.width),
    Number.parseFloat(frame.height),
  );
}

/** Every element's box under `root`, rounded to whole pixels, keyed by its place in the tree. */
export function boxesUnder(root: Element): Map<Element, readonly number[]> {
  return new Map(
    [...root.querySelectorAll("*")].map((element) => {
      const box = element.getBoundingClientRect();
      return [
        element,
        [box.left, box.top, box.width, box.height].map(Math.round),
      ] as const;
    }),
  );
}

/** Whether a part stands where it did, or higher by the lift when its tile is the chosen one. */
export function isWhereItBelongs(
  isChosen: boolean,
  was: readonly number[] | undefined,
  now: readonly number[],
): boolean {
  if (was === undefined) {
    return false;
  }
  const [left, top, width, height] = was;
  const lift = isChosen ? PICKED_LIFT : 0;
  return [left, (top ?? 0) - lift, width, height].join() === now.join();
}
