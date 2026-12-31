import { forgetIds } from "#lib/navigation/previous-screens.ts";
import {
  type AndroidMotionAllowed,
  fadeIn,
  leaveTiming,
  rearrangeTiming,
} from "#lib/page/android-motion.svelte.ts";
import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

const ROWS = "[data-history-day], li";
const UNSEEN_PX = 1;

interface Stood {
  readonly row: HTMLElement;
  readonly box: DOMRect;
}

function isWithin(box: DOMRect, view: DOMRect): boolean {
  return box.height > 0 && box.bottom > view.top && box.top < view.bottom;
}

function rowsOf(list: HTMLElement): HTMLElement[] {
  return [...list.querySelectorAll<HTMLElement>(ROWS)].filter(
    (row) => row.closest("[inert]") === null,
  );
}

/** Has History's rows close the gap a removed book leaves, or open it again for one that comes back. */
export class RowsCloseUp {
  #playing: Animation[] = [];
  readonly #ghosts = new Set<HTMLElement>();

  /** Notes where the rows stand, and gives back what moves them from there once the list has changed. */
  from(list: HTMLElement, allowed: AndroidMotionAllowed): () => void {
    this.stop();
    if (allowed === "still") {
      return () => undefined;
    }
    const view = scrollerOf(list).getBoundingClientRect();
    const stood = rowsOf(list).map((row) => ({
      row,
      box: row.getBoundingClientRect(),
    }));
    return () => {
      this.#play(list, view, stood, allowed);
    };
  }

  /** Stops every move and takes the rows on their way out off the screen. */
  stop(): void {
    for (const animation of this.#playing) {
      animation.cancel();
    }
    this.#playing = [];
    for (const ghost of this.#ghosts) {
      ghost.remove();
    }
    this.#ghosts.clear();
  }

  #play(
    list: HTMLElement,
    view: DOMRect,
    stood: readonly Stood[],
    allowed: Exclude<AndroidMotionAllowed, "still">,
  ): void {
    if (!list.isConnected) {
      return;
    }
    const before = new Map(stood.map(({ row, box }) => [row, box]));
    const now = rowsOf(list).map((row) => ({
      row,
      box: row.getBoundingClientRect(),
    }));
    const moved = new Map<HTMLElement, number>();
    for (const { row, box } of now) {
      const was = before.get(row);
      const isSeen =
        isWithin(box, view) || (was !== undefined && isWithin(was, view));
      if (was === undefined) {
        this.#arrive(row, isSeen, moved, allowed);
        continue;
      }
      const by = was.top - box.top;
      moved.set(row, by);
      const holder = row.parentElement?.closest<HTMLElement>("li");
      const own = by - (holder ? (moved.get(holder) ?? 0) : 0);
      if (isSeen && allowed === "moves" && Math.abs(own) >= UNSEEN_PX) {
        this.#playing.push(
          row.animate(
            [{ translate: `0px ${String(own)}px` }, { translate: "0px 0px" }],
            { id: "history-row-moves", ...rearrangeTiming(row) },
          ),
        );
      }
    }
    if (allowed === "moves") {
      this.#leave(list, view, stood);
    }
  }

  #arrive(
    row: HTMLElement,
    isSeen: boolean,
    moved: Map<HTMLElement, number>,
    allowed: AndroidMotionAllowed,
  ): void {
    moved.set(row, 0);
    const holder = row.parentElement?.closest<HTMLElement>("li");
    const comesWithHolder = this.#playing.some(
      ({ id, effect }) =>
        id === "history-row-arrives" &&
        effect instanceof KeyframeEffect &&
        effect.target === holder,
    );
    if (isSeen && !comesWithHolder) {
      const fade = fadeIn(row, "history-row-arrives", allowed);
      if (fade !== undefined) {
        this.#playing.push(fade);
      }
    }
  }

  #leave(list: HTMLElement, view: DOMRect, stood: readonly Stood[]): void {
    const gone = stood.filter(
      ({ row, box }) => !row.isConnected && isWithin(box, view),
    );
    const origin = list.getBoundingClientRect();
    for (const { row, box } of gone) {
      if (gone.some((other) => other.row !== row && other.row.contains(row))) {
        continue;
      }
      const ghost = row.cloneNode(true) as HTMLElement;
      forgetIds(ghost);
      ghost.setAttribute("aria-hidden", "true");
      ghost.inert = true;
      ghost.dataset.leavingRow = "";
      Object.assign(ghost.style, {
        position: "absolute",
        insetBlockStart: `${String(box.top - origin.top)}px`,
        left: `${String(box.left - origin.left)}px`,
        inlineSize: `${String(box.width)}px`,
        blockSize: `${String(box.height)}px`,
        margin: "0",
        pointerEvents: "none",
      });
      list.append(ghost);
      this.#ghosts.add(ghost);
      const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
        id: "history-row-leaves",
        fill: "forwards",
        ...leaveTiming(ghost),
      });
      fade.onfinish = () => {
        ghost.remove();
        this.#ghosts.delete(ghost);
      };
    }
  }
}
