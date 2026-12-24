import type { LibrarySeries } from "#lib/ipc/bindings.ts";
import { measurableScaleOf } from "#lib/page/shown-scale.ts";
import { areaOf, isIn } from "#lib/virtual-grid/held-row.ts";
import {
  IN_PLACE,
  isInPlace,
  movedBy,
  moveTiming,
  translated,
} from "#lib/virtual-grid/row-motion.ts";
import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

export const COVER_MOVE = "library-cover-move";
export const VIEW_FADE = "library-view-fade";

const CELL = "[data-series-id]";
const FARTHEST_OF_VIEW = 0.75;

type Places = ReadonlyMap<string, DOMRect>;

interface Move {
  readonly cell: HTMLElement;
  readonly was: DOMRect;
  readonly now: DOMRect;
}

function cellsInView(host: HTMLElement): Map<string, HTMLElement> {
  const view = areaOf(scrollerOf(host));
  return new Map(
    [...host.querySelectorAll<HTMLElement>(CELL)].flatMap((cell) => {
      const { seriesId } = cell.dataset;
      const box = cell.getBoundingClientRect();
      return seriesId !== undefined && box.width > 0 && isIn(view, box)
        ? [[seriesId, cell] as const]
        : [];
    }),
  );
}

/** Moves the covers in view from where they were to where a change to the list put them. */
export class CoverMoves {
  readonly #playing = new Set<Animation>();

  /** Puts every cover where it belongs at once, and says whether any was still on its way. */
  stop(): boolean {
    const wasMoving = this.#playing.size > 0;
    for (const move of this.#playing) {
      move.cancel();
    }
    this.#playing.clear();
    return wasMoving;
  }

  places(host: HTMLElement, movable: readonly LibrarySeries[]): Places {
    const cells = cellsInView(host);
    return new Map(
      movable.flatMap(({ id }) => {
        const cell = cells.get(id);
        return cell === undefined
          ? []
          : [[id, cell.getBoundingClientRect()] as const];
      }),
    );
  }

  /** Settles without moving when a cover would cross most of the view, which is a new list rather than the same one closing up. */
  play(host: HTMLElement, from: Places): void {
    const { duration, easing } = moveTiming(getComputedStyle(host));
    const shownScale = measurableScaleOf(host);
    if (duration === 0 || shownScale === undefined) {
      return;
    }
    const moves = this.#movesFrom(host, from);
    const { top, bottom } = areaOf(scrollerOf(host));
    const farthest = (bottom - top) * FARTHEST_OF_VIEW;
    if (moves.some(({ was, now }) => Math.abs(was.top - now.top) > farthest)) {
      return;
    }
    for (const { cell, was, now } of moves) {
      const move = cell.animate(
        [
          {
            transformOrigin: "top left",
            translate: translated(movedBy(was, now, shownScale)),
            scale: String(was.width / now.width),
          },
          { transformOrigin: "top left", translate: IN_PLACE, scale: "1" },
        ],
        { id: COVER_MOVE, duration, easing },
      );
      this.#playing.add(move);
      const settled = (): void => {
        this.#playing.delete(move);
      };
      move.addEventListener("finish", settled);
      move.addEventListener("cancel", settled);
    }
  }

  #movesFrom(host: HTMLElement, from: Places): Move[] {
    return [...cellsInView(host)].flatMap(([id, cell]) => {
      const was = from.get(id);
      if (was === undefined) {
        return [];
      }
      const now = cell.getBoundingClientRect();
      return isInPlace(was, now) && was.width === now.width
        ? []
        : [{ cell, was, now }];
    });
  }
}
