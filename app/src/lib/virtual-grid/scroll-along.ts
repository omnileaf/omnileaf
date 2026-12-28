import { tick } from "svelte";

import { scrollerOf } from "./scroller";

interface Move {
  readonly from: number;
  by: number;
  waiting: number;
}

const moves = new WeakMap<Element, Move>();

/** Scrolls along with rows about to change height above what is shown, from where the page stands now, since the browser clamps the scroll position of a page that grows shorter. Grids that change at once move the page by all of them together. */
export async function scrollAlong(rows: Element, by: number): Promise<void> {
  const scroller = scrollerOf(rows);
  const move = moves.get(scroller) ?? {
    from: scroller.scrollTop,
    by: 0,
    waiting: 0,
  };
  moves.set(scroller, move);
  move.by += by;
  move.waiting += 1;
  await tick();
  move.waiting -= 1;
  if (move.waiting === 0) {
    moves.delete(scroller);
  }
  if (rows.isConnected) {
    scroller.scrollTo({ top: move.from + move.by });
  } else {
    move.by -= by;
  }
}
