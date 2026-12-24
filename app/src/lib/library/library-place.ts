import { createContext, tick } from "svelte";
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

import {
  commands,
  type LibraryListing,
  type LibrarySection,
  type LibrarySeries,
} from "#lib/ipc/bindings.ts";
import { holdWhileContentResizes } from "#lib/navigation/hold-scroll.ts";
import type { SeriesId } from "#lib/series/series-id.ts";
import type { GridRows } from "#lib/virtual-grid/grid-keys.ts";
import {
  isIn,
  lookedAt,
  type View,
  viewOver,
} from "#lib/virtual-grid/held-row.ts";
import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

import {
  type ReadFirstSeries,
  seriesThrough,
} from "./library-series.svelte.ts";

const SLACK_PX = 1;
const RAPID_MS = 400;
const SCROLLING_MS = 160;
const CELL = "[data-series-id]";
/** Enough beyond the rows in view that landing never asks for another page. */
const SERIES_BEYOND_VIEW = 50;
const MOST_READS = 2;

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

interface RowInView {
  readonly top: number;
  readonly height: number;
  readonly view: View;
  /** Held for having the focus, wherever on the screen it stands, and otherwise for being the first row. */
  readonly isFocused?: boolean;
}

interface GroupRead {
  readonly key: string | undefined;
  readonly length: number;
}

export interface KeptPlace {
  readonly group: string | undefined;
  readonly groups: readonly GroupRead[];
  readonly order: readonly LibrarySeries[];
  readonly index: number;
  readonly row: RowInView;
}

/** The page stays still where it shows the start of the list, or none of it, and otherwise the series looked at stays where it is. */
type Kept =
  { readonly kind: "still" } | ({ readonly kind: "series" } & KeptPlace);

/** Which list a part of the Library reads, and what it is listed by. */
export interface SectionRead {
  readonly group?: string;
  readonly section: LibrarySection;
  readonly listedBy: () => LibraryListing;
}

interface Found {
  readonly id: SeriesId;
  readonly place: number;
}

export interface Landing {
  readonly grid: CoverGrid;
  readonly id: SeriesId;
}

/** The series shown in place of the one looked at, which stands there until another list is read. */
interface StandIn {
  readonly id: SeriesId;
  readonly group: string | undefined;
  readonly kept: KeptPlace;
  readonly found: Found | undefined;
}

/** Where a row now `height` tall goes: exactly where it was if no taller, with as much of it hidden under the bars, which now end at `barsEnd`, as before, and all of it in view if it was. */
export function keptTop(
  row: RowInView,
  height: number,
  barsEnd = row.view.top,
): number {
  const { view } = row;
  if (row.top < view.top) {
    return barsEnd + (row.top - view.top) * (height / row.height);
  }
  const lowest = Math.max(view.bottom, row.top + row.height) - height;
  return Math.max(barsEnd, Math.min(row.top, lowest));
}

/** Where a row goes once the window has another size: as far under the bars as before for its height, so none above it comes into view whole, or where the focus was, and all of it in view. */
export function resizedTop(row: RowInView, height: number, view: View): number {
  const below = row.top - row.view.top;
  if (below < 0) {
    return keptTop(row, height, view.top);
  }
  const under =
    row.isFocused === true
      ? below
      : Math.min(below * (height / row.height), height);
  return Math.max(view.top, Math.min(view.top + under, view.bottom - height));
}

function seriesOf({ order, index }: KeptPlace): SeriesId | undefined {
  return order[index]?.id;
}

function nearestTo(
  { order, index }: KeptPlace,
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
  readonly order: readonly LibrarySeries[];
  readonly index: number;
  readonly cell: HTMLElement;
  readonly box: DOMRect;
}

/** What the screen showed as it was last drawn, which a resize has already changed by the time it is told of. */
interface Screenful {
  readonly top: number;
  readonly view: View;
  readonly rows: readonly RowOnScreen[];
  readonly groups: readonly GroupRead[];
  readonly isFromStart: boolean;
}

function hasFocus({ cell }: RowOnScreen): boolean {
  return cell.contains(document.activeElement);
}

function windowSize(): string {
  return `${String(window.innerWidth)}x${String(window.innerHeight)}`;
}

function rowsOnScreen(grids: readonly CoverGrid[], view: View): RowOnScreen[] {
  return grids
    .filter(({ host }) => isIn(view, host.getBoundingClientRect()))
    .flatMap((grid) => {
      const order = grid.drawn;
      const places = new Map<string, number>(
        order.map(({ id }, index) => [id, index]),
      );
      return [...grid.host.querySelectorAll<HTMLElement>(CELL)].flatMap(
        (cell) => {
          const index = places.get(cell.dataset.seriesId ?? "");
          const box = cell.parentElement?.getBoundingClientRect();
          return index === undefined || box === undefined || !isIn(view, box)
            ? []
            : [{ grid, order, index, cell, box }];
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

/** Keeps the reader looking at the same series while a filter, the size of the covers or the size of the window changes the list around it. */
export class LibraryPlace {
  readonly #grids = new Set<CoverGrid>();
  #screen: Element | undefined;
  #kept: Kept | undefined;
  #found: Found | undefined;
  #change: LayoutChange | undefined;
  #asksForPlace = false;
  #isRestored = false;
  #landedAt = 0;
  #landedOn: StandIn | undefined;
  #landing = 0;
  #changedAt = -Infinity;
  #scrollEnding: ReturnType<typeof setTimeout> | undefined;
  #toldTop = 0;
  #letGo: (() => void) | undefined;
  #seen: Screenful | undefined;
  #isToBeSeen = false;
  #sizeSeen = "";
  #isResized = false;

  constructor(restored?: KeptPlace) {
    if (restored !== undefined) {
      this.#kept = { kind: "series", ...restored };
      this.#change = { kind: "filter", moves: false };
      this.#isRestored = true;
      this.#askUntilRead();
    }
  }

  readonly follow: Attachment<HTMLElement> = (list) => {
    const screen = scrollerOf(list);
    this.#screen = screen;
    this.#toldTop = screen.scrollTop;
    this.#sizeSeen = windowSize();
    this.#seeOnceDrawn();
    const stopListening = [
      on(
        screen,
        "scroll",
        () => {
          if (this.#landing === 0 && screen.scrollTop !== this.#landedAt) {
            this.#noteScrolling();
          }
          this.#toldTop = screen.scrollTop;
          if (this.#hasMoved(screen)) {
            this.#isResized = false;
          }
          this.#seeOnceDrawn();
        },
        { passive: true },
      ),
      on(screen, "focusin", () => {
        if (this.#landing === 0) {
          this.#isResized = false;
        }
      }),
      on(window, "resize", () => {
        this.#holdThroughResize(screen);
      }),
    ];
    return () => {
      for (const stop of stopListening) {
        stop();
      }
      this.#letGo?.();
      this.#screen = undefined;
      this.#seen = undefined;
    };
  };

  get change(): LayoutChange | undefined {
    return this.#change;
  }

  /** The change a grid drawn only now has nothing to do for, unless the reader came back before its list did. */
  get settledChange(): LayoutChange | undefined {
    return this.#isRestored ? undefined : this.#change;
  }

  /** The scroll the reader makes between two frames is told of only with the next, which a busy phone draws late. */
  get isScrolling(): boolean {
    const top = this.#screen?.scrollTop ?? this.#toldTop;
    const isUntold =
      Math.abs(top - this.#toldTop) > SLACK_PX &&
      Math.abs(top - this.#landedAt) > SLACK_PX;
    return this.#scrollEnding !== undefined || isUntold;
  }

  join(grid: CoverGrid): () => void {
    this.#grids.add(grid);
    void this.settle();
    return () => {
      this.#grids.delete(grid);
    };
  }

  /** Remembers what the reader is looking at, just before a change, unless nothing has moved since the last one. */
  hold(kind: LayoutChange["kind"]): void {
    const screen = this.#screen;
    if (!(screen instanceof HTMLElement)) {
      return;
    }
    if (
      this.#kept?.kind !== "series" ||
      this.#hasMoved(screen) ||
      this.#focusesAnother()
    ) {
      this.#lookAgain(screen);
    }
    this.#landedAt = screen.scrollTop;
    const now = performance.now();
    this.#change = {
      kind,
      moves: now - this.#changedAt > RAPID_MS && !this.isScrolling,
    };
    this.#changedAt = now;
    if (kind === "filter") {
      this.#found = undefined;
      this.#askUntilRead();
    }
    this.#follow(screen);
  }

  forget(): void {
    this.#letGo?.();
    this.#kept = undefined;
    this.#found = undefined;
    this.#change = undefined;
    this.#asksForPlace = false;
    this.#isRestored = false;
  }

  /** What to come back to if the reader leaves while a new list is on its way. */
  leave(): KeptPlace | undefined {
    if (
      this.#screen !== undefined &&
      (this.#isResized || this.#hasMoved(this.#screen))
    ) {
      this.#lookAgain(this.#screen);
    }
    return this.#kept?.kind === "series" ? this.#kept : undefined;
  }

  /** How a part of the Library first reads the list the change just made asks for: through the series looked at where that is in this part, as far as before in the parts above it, and a page of it otherwise. */
  readFirst(read: SectionRead): ReadFirstSeries | undefined {
    const kept = this.#kept;
    if (!this.#asksForPlace || kept?.kind !== "series") {
      return undefined;
    }
    const own = kept.groups.findIndex(({ key }) => key === kept.group);
    const at = kept.groups.findIndex(({ key }) => key === read.group);
    const before = kept.groups[at];
    if (before === undefined || at > own) {
      return undefined;
    }
    return at === own
      ? (isOvertaken) => this.#readThroughPlace(read, isOvertaken)
      : () => seriesThrough(read.section, before.length, read.listedBy());
  }

  /** Holds the place through a change that is not the reader's own, until they scroll away from it. */
  async holdOn(): Promise<void> {
    this.#seeOnceDrawn();
    if (this.#letGo === undefined || this.#screen === undefined) {
      return;
    }
    if (this.#hasMoved(this.#screen)) {
      this.#letGo();
    } else {
      await this.settle();
    }
  }

  /** Scrolls the place kept back to where it was on the screen, before anything is drawn anywhere else. */
  async settle(): Promise<Landing | undefined> {
    const screen = this.#screen;
    if (screen === undefined || this.#kept === undefined) {
      return undefined;
    }
    if (this.#hasMoved(screen)) {
      this.#lookAgain(screen);
    }
    this.#isRestored = false;
    const kept = this.#kept;
    if (kept.kind === "still") {
      this.#landedAt = screen.scrollTop;
      return undefined;
    }
    const landing = this.#landingFor(kept);
    this.#landedOn =
      landing === undefined
        ? undefined
        : {
            id: landing.id,
            group: landing.grid.group,
            kept,
            found: this.#found,
          };
    const view = this.#viewNow(screen);
    this.#landing += 1;
    try {
      if (landing !== undefined) {
        await landing.grid.rows.keep({
          key: landing.id,
          topFor: (height) =>
            this.#isResized && view !== undefined
              ? resizedTop(kept.row, height, view)
              : keptTop(kept.row, height, view?.top),
        });
      }
    } finally {
      this.#landing -= 1;
      this.#landedAt = screen.scrollTop;
      this.#seeOnceDrawn();
    }
    return landing;
  }

  /** Asks where the series looked at is in the new list and reads through it, and again only when the reader has scrolled to one beyond what was read. An answer overtaken by another change says nothing about the list that one asked for. */
  async #readThroughPlace(
    read: SectionRead,
    isOvertaken: () => boolean,
  ): ReturnType<ReadFirstSeries> {
    const change = this.#change;
    let wanted = this.#wantedIn(read);
    let place = await this.#placeOf(wanted, read);
    for (let reads = 1; ; reads += 1) {
      if (isOvertaken()) {
        return undefined;
      }
      const rows = place + this.#drawnIn(read) + SERIES_BEYOND_VIEW;
      const page = await seriesThrough(read.section, rows, read.listedBy());
      if (change !== this.#change) {
        return page;
      }
      const now = this.#wantedIn(read);
      if (now?.id !== wanted?.id) {
        wanted = now;
        place = await this.#placeOf(wanted, read);
      }
      const isReached =
        page.status === "error" ||
        page.data.next === null ||
        place < page.data.items.length;
      if (change !== this.#change) {
        return page;
      }
      if (isReached || reads === MOST_READS) {
        this.#found = wanted === undefined ? undefined : { ...wanted, place };
        return page;
      }
    }
  }

  #wantedIn({ group }: SectionRead): Pick<Found, "id"> | undefined {
    if (this.#screen !== undefined && this.#hasMoved(this.#screen)) {
      this.#lookAgain(this.#screen);
    }
    const kept = this.#kept;
    const id =
      kept?.kind === "series" && kept.group === group
        ? seriesOf(kept)
        : undefined;
    return id === undefined ? undefined : { id };
  }

  /** The library no longer knowing the series leaves its old place as the best guess. */
  async #placeOf(
    wanted: Pick<Found, "id"> | undefined,
    { section, listedBy }: SectionRead,
  ): Promise<number> {
    if (wanted === undefined) {
      return 0;
    }
    const answer = await commands.librarySeriesPlace(
      section,
      wanted.id,
      listedBy(),
    );
    const old = this.#kept?.kind === "series" ? this.#kept.index : 0;
    return answer.status === "ok" ? (answer.data ?? old) : old;
  }

  #drawnIn({ group }: SectionRead): number {
    return [...this.#grids]
      .filter((grid) => grid.group === group)
      .reduce(
        (drawn, { host }) => drawn + host.querySelectorAll(CELL).length,
        0,
      );
  }

  /** The lists a change replaces all start reading as soon as it is drawn, and any that starts later is another change's. */
  #askUntilRead(): void {
    this.#asksForPlace = true;
    void tick().then(() => {
      this.#asksForPlace = false;
    });
  }

  /** Holds what the last frame showed before the window changed size, chosen once for as long as the reader leaves it there. */
  #holdThroughResize(screen: Element): void {
    this.#sizeSeen = windowSize();
    if (!(screen instanceof HTMLElement)) {
      return;
    }
    if (!this.#isResized) {
      const seen = this.#seen;
      if (seen === undefined || this.#isRestored) {
        return;
      }
      if (!this.#isKeptIn(seen)) {
        this.#kept = this.#placeIn(seen, seen.top <= SLACK_PX);
      }
      this.#isResized = true;
    }
    this.#landedAt = screen.scrollTop;
    this.#follow(screen);
  }

  /** A scroll goes on until a frame has come without more of it, however long the frames take. */
  #noteScrolling(): void {
    clearTimeout(this.#scrollEnding);
    const ending = setTimeout(() => {
      requestAnimationFrame(() => {
        if (this.#scrollEnding === ending) {
          this.#scrollEnding = undefined;
        }
      });
    }, SCROLLING_MS);
    this.#scrollEnding = ending;
  }

  #isKeptIn({ top, rows }: Screenful): boolean {
    const focused = rows.find(hasFocus);
    return (
      this.#kept?.kind === "series" &&
      Math.abs(top - this.#landedAt) <= SLACK_PX &&
      (focused === undefined || !this.#focusesAnother())
    );
  }

  /** Looks from a task the next frame queues, by when that frame is drawn and measuring it costs no layout. */
  #seeOnceDrawn(): void {
    if (this.#isToBeSeen) {
      return;
    }
    this.#isToBeSeen = true;
    requestAnimationFrame(() => {
      setTimeout(() => {
        this.#isToBeSeen = false;
        if (this.#screen !== undefined && this.#sizeSeen === windowSize()) {
          this.#seen = this.#screenfulNow(this.#screen) ?? this.#seen;
        }
      });
    });
  }

  #lookAgain(screen: Element): void {
    this.#isResized = false;
    this.#kept = this.#placeNow(screen) ?? this.#kept;
    this.#landedAt = screen.scrollTop;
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
    if (this.#landing > 0 || this.#isRestored) {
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
      this.#kept?.kind === "series" ? seriesOf(this.#kept) : undefined;
    return id !== undefined && id !== kept && id !== this.#landedOn?.id;
  }

  #viewNow(screen: Element): View | undefined {
    const [first] = this.#inOrder();
    return first === undefined ? undefined : viewOver(first.host, screen);
  }

  /** Absent only while nothing is listed, as the reader then has nowhere else to look. */
  #placeNow(screen: Element): Kept | undefined {
    const seen = this.#screenfulNow(screen);
    return seen === undefined
      ? undefined
      : this.#placeIn(seen, seen.isFromStart);
  }

  #screenfulNow(screen: Element): Screenful | undefined {
    const grids = this.#inOrder();
    const view = this.#viewNow(screen);
    return view === undefined
      ? undefined
      : {
          top: screen.scrollTop,
          view,
          rows: rowsOnScreen(grids, view),
          groups: grids.map(({ group, drawn }) => ({
            key: group,
            length: drawn.length,
          })),
          isFromStart: isSeenFromStart(grids, view),
        };
  }

  #placeIn({ view, rows, groups }: Screenful, isAtStart: boolean): Kept {
    const focused = rows.find(hasFocus);
    if (focused === undefined && isAtStart) {
      return { kind: "still" };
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
      return { kind: "still" };
    }
    return {
      kind: "series",
      group: row.grid.group,
      groups,
      order: row.order,
      index: row.index,
      row: {
        top: row.box.top,
        height: row.box.height,
        view,
        isFocused: row === focused,
      },
    };
  }

  #landingFor(kept: KeptPlace): Landing | undefined {
    const listed = [...this.#grids].filter(({ series }) => series.length > 0);
    const own = listed.find(({ group }) => group === kept.group);
    const looked = seriesOf(kept);
    if (own !== undefined && looked !== undefined && own.rows.has(looked)) {
      return { grid: own, id: looked };
    }
    const standing = this.#standingStill(kept, listed);
    if (standing !== undefined) {
      return standing;
    }
    const id = own === undefined ? undefined : this.#standingIn(own, kept);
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

  /** The series already standing in for the one looked at, wherever its list now has it, until another list says where the place is. */
  #standingStill(
    kept: KeptPlace,
    listed: readonly CoverGrid[],
  ): Landing | undefined {
    const last = this.#landedOn;
    if (
      last?.kept !== kept ||
      (this.#found !== undefined && this.#found !== last.found)
    ) {
      return undefined;
    }
    const grid = listed.find(
      ({ group, rows }) => group === last.group && rows.has(last.id),
    );
    return grid === undefined ? undefined : { grid, id: last.id };
  }

  /** The next series along where the new list leaves out the one looked at, which is the last one when none is. */
  #standingIn(grid: CoverGrid, kept: KeptPlace): SeriesId | undefined {
    return this.#found !== undefined && this.#found.id === seriesOf(kept)
      ? (grid.series[this.#found.place] ?? grid.series.at(-1))?.id
      : nearestTo(kept, (one) => grid.rows.has(one));
  }

  /** Waiting for the content to be measured would leave a list arriving before then moving from where nobody saw it, and measuring once the last hold has let go would let the browser scroll to an anchor of its own. */
  #follow(screen: HTMLElement): void {
    const hasMoved = this.#hasMoved(screen);
    this.#letGo?.();
    if (hasMoved) {
      return;
    }
    const anchoring = screen.style.overflowAnchor;
    screen.style.overflowAnchor = "none";
    const aroundCovers = new MutationObserver((changes) => {
      if (changes.some(({ target }) => target === screen)) {
        this.#follow(screen);
      } else if (changes.some(({ target }) => !this.#isInCovers(target))) {
        void this.holdOn();
      }
    });
    aroundCovers.observe(screen, { childList: true, subtree: true });
    this.#letGo = holdWhileContentResizes(
      screen,
      (stop) => {
        if (this.#hasMoved(screen)) {
          stop();
        } else {
          void this.settle();
        }
      },
      () => {
        aroundCovers.disconnect();
        screen.style.overflowAnchor = anchoring;
        this.#letGo = undefined;
      },
    );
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
