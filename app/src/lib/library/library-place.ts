import { createContext } from "svelte";
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

import type { LibraryFilter, LibrarySeries } from "#lib/ipc/bindings.ts";
import { holdWhileContentResizes } from "#lib/navigation/hold-scroll.ts";
import type { ReadsOn } from "#lib/paging/paged-list.svelte.ts";
import type { SeriesId } from "#lib/series/series-id.ts";
import type { GridRows } from "#lib/virtual-grid/grid-keys.ts";
import {
  isIn,
  lookedAt,
  type View,
  viewOver,
} from "#lib/virtual-grid/held-row.ts";
import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

import { letsThroughAllOf } from "./library-listing.ts";

const SLACK_PX = 1;
const RAPID_MS = 400;
const SCROLLING_MS = 160;
const CELL = "[data-series-id]";

/** One grid of the Library's covers, with the series still drawn beside the ones it is about to draw. */
export interface CoverGrid {
  readonly host: HTMLElement;
  readonly group: string | undefined;
  readonly drawn: readonly LibrarySeries[];
  readonly series: readonly LibrarySeries[];
  readonly rows: GridRows;
}

/** A change the reader made to what the Library lists or how it draws it, moving covers unless it came while something else was moving. */
export interface LayoutChange {
  readonly kind: "filter" | "view";
  readonly moves: boolean;
}

/** The filter the list drawn now was read with, and the one the next list will be if it changes. */
export interface Filters {
  readonly now: LibraryFilter;
  readonly next?: LibraryFilter;
}

interface RowInView {
  readonly top: number;
  readonly height: number;
  readonly view: View;
}

interface GroupRead {
  readonly key: string | undefined;
  readonly length: number;
}

interface KeptSeries {
  readonly group: string | undefined;
  readonly groups: readonly GroupRead[];
  readonly order: readonly LibrarySeries[];
  readonly index: number;
  readonly row: RowInView;
  readonly filter: LibraryFilter;
}

type Kept =
  { readonly kind: "start" } | ({ readonly kind: "series" } & KeptSeries);

export interface Landing {
  readonly grid: CoverGrid;
  readonly id: SeriesId;
}

/** Where a row now `height` tall goes: exactly where it was if no taller, with as much of it hidden under the bars as before, and all of it in view if it was. */
export function keptTop(row: RowInView, height: number): number {
  const { view } = row;
  if (row.top < view.top) {
    return view.top + (row.top - view.top) * (height / row.height);
  }
  const lowest = Math.max(view.bottom, row.top + row.height) - height;
  return Math.max(view.top, Math.min(row.top, lowest));
}

function nearestTo(
  { order, index }: KeptSeries,
  isListed: (id: SeriesId) => boolean,
): SeriesId | undefined {
  for (let away = 0; away < order.length; away += 1) {
    for (const one of [order[index + away], order[index - away]]) {
      if (one !== undefined && isListed(one.id)) {
        return one.id;
      }
    }
  }
  return undefined;
}

interface RowOnScreen {
  readonly grid: CoverGrid;
  readonly index: number;
  readonly box: DOMRect;
  readonly isFocused: boolean;
}

function rowsOnScreen(grids: readonly CoverGrid[], view: View): RowOnScreen[] {
  return grids
    .filter(({ host }) => isIn(view, host.getBoundingClientRect()))
    .flatMap((grid) => {
      const places = new Map<string, number>(
        grid.drawn.map(({ id }, index) => [id, index]),
      );
      return [...grid.host.querySelectorAll<HTMLElement>(CELL)].flatMap(
        (cell) => {
          const index = places.get(cell.dataset.seriesId ?? "");
          const box = cell.parentElement?.getBoundingClientRect();
          return index === undefined || box === undefined || !isIn(view, box)
            ? []
            : [
                {
                  grid,
                  index,
                  box,
                  isFocused: cell.contains(document.activeElement),
                },
              ];
        },
      );
    });
}

function isSeenFromStart([first]: readonly CoverGrid[], view: View): boolean {
  const start = first?.drawn[0];
  const cell = first?.host.querySelector<HTMLElement>(CELL);
  return (
    start !== undefined &&
    cell?.dataset.seriesId === start.id &&
    cell.getBoundingClientRect().top >= view.top
  );
}

/** Keeps the reader looking at the same series while a filter or the size of the covers changes the list around it. */
export class LibraryPlace {
  readonly #grids = new Set<CoverGrid>();
  #screen: Element | undefined;
  #kept: Kept | undefined;
  #filters: Filters | undefined;
  #change: LayoutChange | undefined;
  #landedAt = 0;
  #landedOn: SeriesId | undefined;
  #landing = 0;
  #changedAt = -Infinity;
  #scrolledAt = -Infinity;
  #letGo: (() => void) | undefined;

  readonly follow: Attachment<HTMLElement> = (list) => {
    const screen = scrollerOf(list);
    this.#screen = screen;
    const stopListening = on(
      screen,
      "scroll",
      () => {
        this.#scrolledAt = performance.now();
      },
      { passive: true },
    );
    return () => {
      stopListening();
      this.#letGo?.();
      this.#screen = undefined;
    };
  };

  get change(): LayoutChange | undefined {
    return this.#change;
  }

  get isHeld(): boolean {
    return this.#letGo !== undefined;
  }

  join(grid: CoverGrid): () => void {
    this.#grids.add(grid);
    void this.settle();
    return () => {
      this.#grids.delete(grid);
    };
  }

  /** Remembers what the reader is looking at, just before a change, unless nothing has moved since the last one. */
  hold(filters: Filters): void {
    const screen = this.#screen;
    if (!(screen instanceof HTMLElement)) {
      return;
    }
    if (
      this.#kept === undefined ||
      this.#hasMoved(screen) ||
      this.#focusesAnother()
    ) {
      this.#kept = this.#placeNow(screen, filters.now) ?? this.#kept;
    }
    this.#filters = filters;
    this.#landedAt = screen.scrollTop;
    const now = performance.now();
    this.#change = {
      kind: filters.next === undefined ? "view" : "filter",
      moves:
        now - this.#changedAt > RAPID_MS &&
        now - this.#scrolledAt > SCROLLING_MS,
    };
    this.#changedAt = now;
    this.#follow(screen);
  }

  forget(): void {
    this.#letGo?.();
    this.#kept = undefined;
    this.#change = undefined;
    this.#filters = undefined;
  }

  /** How far a new list reads before it shows: past the place kept, but no further than the last one went unless the place is sure to come. */
  readsOn(group?: string): ReadsOn<LibrarySeries> | undefined {
    const kept = this.#kept;
    if (kept?.kind !== "series") {
      return undefined;
    }
    const own = kept.groups.findIndex(({ key }) => key === kept.group);
    const at = kept.groups.findIndex(({ key }) => key === group);
    const before = kept.groups[at];
    if (before === undefined || at > own) {
      return undefined;
    }
    let read = 0;
    if (at < own) {
      return (page) => {
        read += page.length;
        return read < before.length;
      };
    }
    const fromPlaceOn = new Set(
      kept.order.slice(kept.index).map(({ id }) => id),
    );
    const next = this.#filters?.next;
    const isSureToCome =
      next !== undefined && letsThroughAllOf(kept.filter, next);
    let hasPassed = false;
    return (page) => {
      if (hasPassed) {
        return false;
      }
      read += page.length;
      hasPassed = page.some(({ id }) => fromPlaceOn.has(id));
      return hasPassed || isSureToCome || read < kept.order.length;
    };
  }

  /** Scrolls the place kept back to where it was on the screen, before anything is drawn anywhere else. */
  async settle(): Promise<Landing | undefined> {
    const screen = this.#screen;
    if (
      screen === undefined ||
      this.#kept === undefined ||
      this.#filters === undefined
    ) {
      return undefined;
    }
    if (this.#hasMoved(screen)) {
      this.#kept = this.#placeNow(screen, this.#filters.now) ?? this.#kept;
    }
    const kept = this.#kept;
    if (kept.kind === "start") {
      return undefined;
    }
    const landing = this.#landingFor(kept);
    this.#landedOn = landing?.id;
    this.#landing += 1;
    try {
      if (landing !== undefined) {
        await landing.grid.rows.keep({
          key: landing.id,
          topFor: (height) => keptTop(kept.row, height),
        });
      } else if ([...this.#grids].some(({ series }) => series.length > 0)) {
        screen.scrollTop = 0;
      }
    } finally {
      this.#landing -= 1;
      this.#landedAt = screen.scrollTop;
    }
    return landing;
  }

  #inOrder(): CoverGrid[] {
    return [...this.#grids].sort((one, other) =>
      one.host.compareDocumentPosition(other.host) &
      Node.DOCUMENT_POSITION_FOLLOWING
        ? -1
        : 1,
    );
  }

  /** A list growing shorter clamps the scroll position, which the reader did not do. */
  #hasMoved(screen: Element): boolean {
    if (this.#landing > 0) {
      return false;
    }
    const isAtEnd =
      screen.scrollTop >= screen.scrollHeight - screen.clientHeight - SLACK_PX;
    const isClamped = isAtEnd && screen.scrollTop < this.#landedAt;
    return !isClamped && Math.abs(screen.scrollTop - this.#landedAt) > SLACK_PX;
  }

  #focusesAnother(): boolean {
    const focused = document.activeElement?.closest<HTMLElement>(CELL);
    const id = focused?.dataset.seriesId;
    const kept =
      this.#kept?.kind === "series"
        ? this.#kept.order[this.#kept.index]?.id
        : undefined;
    return id !== undefined && id !== kept && id !== this.#landedOn;
  }

  #placeNow(screen: Element, filter: LibraryFilter): Kept | undefined {
    const grids = this.#inOrder();
    const [first] = grids;
    if (first === undefined) {
      return undefined;
    }
    const view = viewOver(first.host, screen);
    const rows = rowsOnScreen(grids, view);
    const focused = rows.find(({ isFocused }) => isFocused);
    if (focused === undefined && isSeenFromStart(grids, view)) {
      return { kind: "start" };
    }
    const row =
      focused ??
      rows[
        lookedAt(
          view,
          rows.map(({ box }) => box),
        )
      ];
    if (row === undefined) {
      return undefined;
    }
    return {
      kind: "series",
      group: row.grid.group,
      groups: grids.map(({ group, drawn }) => ({
        key: group,
        length: drawn.length,
      })),
      order: row.grid.drawn,
      index: row.index,
      row: { top: row.box.top, height: row.box.height, view },
      filter,
    };
  }

  #landingFor(kept: KeptSeries): Landing | undefined {
    const listed = [...this.#grids].filter(({ series }) => series.length > 0);
    const own = listed.find(({ group }) => group === kept.group);
    const id =
      own === undefined
        ? undefined
        : nearestTo(kept, (one) => own.rows.has(one));
    if (own !== undefined && id !== undefined) {
      return { grid: own, id };
    }
    const at = kept.groups.findIndex(({ key }) => key === kept.group);
    const besides = (keys: readonly GroupRead[]): CoverGrid | undefined =>
      keys
        .map(({ key }) => listed.find(({ group }) => group === key))
        .find((grid) => grid !== undefined && grid !== own);
    const after = besides(kept.groups.slice(at + 1));
    const first = after?.series[0];
    if (after !== undefined && first !== undefined) {
      return { grid: after, id: first.id };
    }
    const before = besides(kept.groups.slice(0, at).reverse());
    const last = before?.series.at(-1);
    return before !== undefined && last !== undefined
      ? { grid: before, id: last.id }
      : undefined;
  }

  /** Waiting for the content to be measured would leave a list arriving before then moving from where nobody saw it. */
  #follow(screen: HTMLElement): void {
    this.#letGo?.();
    if (this.#hasMoved(screen)) {
      return;
    }
    const anchoring = screen.style.overflowAnchor;
    screen.style.overflowAnchor = "none";
    const aroundCovers = new MutationObserver((changes) => {
      if (changes.some(({ target }) => target === screen)) {
        this.#follow(screen);
      } else if (changes.some(({ target }) => !this.#isInCovers(target))) {
        this.#holdOn(screen);
      }
    });
    aroundCovers.observe(screen, { childList: true, subtree: true });
    this.#letGo = holdWhileContentResizes(
      screen,
      () => {
        this.#holdOn(screen);
      },
      () => {
        aroundCovers.disconnect();
        screen.style.overflowAnchor = anchoring;
        this.#letGo = undefined;
      },
    );
  }

  #holdOn(screen: Element): void {
    if (this.#hasMoved(screen)) {
      this.#letGo?.();
    } else {
      void this.settle();
    }
  }

  #isInCovers(changed: Node): boolean {
    return [...this.#grids].some(({ host }) => host.contains(changed));
  }
}

const [getLibraryPlace, setLibraryPlace, hasLibraryPlace] =
  createContext<LibraryPlace>();

export { setLibraryPlace };

export function libraryPlace(): LibraryPlace | undefined {
  return hasLibraryPlace() ? getLibraryPlace() : undefined;
}
