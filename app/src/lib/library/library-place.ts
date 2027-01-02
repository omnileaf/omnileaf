import { createContext, tick } from "svelte";
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

import {
  commands,
  type LibraryListing,
  type LibrarySection,
  type LibrarySeries,
} from "#lib/ipc/bindings.ts";
import {
  holdWhileContentResizes,
  letGoOfScroll,
} from "#lib/navigation/hold-scroll.ts";
import type { SeriesId } from "#lib/series/series-id.ts";
import { isInKeptItem } from "#lib/virtual-grid/drawn-items.ts";
import type { GridRows } from "#lib/virtual-grid/grid-keys.ts";
import {
  isIn,
  lookedAt,
  type View,
  viewOver,
} from "#lib/virtual-grid/held-row.ts";
import { scrollerOf } from "#lib/virtual-grid/scroller.ts";
import { firstIndexWhere } from "#lib/virtual-grid/stack-window.ts";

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
const HALF_A_PX = 0.5;
const SCROLL_KEYS: readonly string[] = [
  "ArrowDown",
  "ArrowUp",
  "End",
  "Home",
  "PageDown",
  "PageUp",
  " ",
];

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
  readonly kind: "filter" | "view" | "removal";
  readonly moves: boolean;
}

interface RowInView {
  readonly top: number;
  readonly height: number;
  readonly view: View;
  /** Held for having the focus, wherever on the screen it stands, and otherwise for being the first row. */
  readonly isFocused?: boolean;
  /** From the top of the row of covers directly above to this one's, where there is one. */
  readonly stride?: number | undefined;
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
  /** The size the window had with the row there. */
  readonly size: string;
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

function isSameLength(one: number, other: number): boolean {
  return Math.abs(one - other) < HALF_A_PX;
}

/** How far under the bars a row now `height` tall goes: in proportion under a row of covers, none of which then comes into view whole, and as far as before under anything else. */
function distanceUnderBars(row: RowInView, height: number): number {
  const below = row.top - row.view.top;
  if (row.isFocused === true || row.stride === undefined) {
    return below;
  }
  const gap = Math.max(0, row.stride - row.height);
  return Math.min(below * (height / row.height), height + gap - SLACK_PX);
}

/** Where a row goes once the window has another size, moving only as far as that size makes it: nowhere at the same height under the same bars, and otherwise into view whole, unless it was cut off at the bottom and still shows. */
export function resizedTop(row: RowInView, height: number, view: View): number {
  const isAsBefore =
    isSameLength(row.height, height) && isSameLength(row.view.top, view.top);
  if (isAsBefore && row.top < view.bottom - SLACK_PX) {
    return row.top;
  }
  if (row.top < row.view.top) {
    return keptTop(row, height, view.top);
  }
  const top = view.top + distanceUnderBars(row, height);
  const wasCutOff = row.top + row.height > row.view.bottom + SLACK_PX;
  return wasCutOff && top < view.bottom - SLACK_PX
    ? top
    : Math.max(view.top, Math.min(top, view.bottom - height));
}

function seriesOf({ order, index }: KeptPlace): SeriesId | undefined {
  return order[index]?.id;
}

/** The series itself while it is still listed, and otherwise the closest one that is. */
export function nearestTo(
  { order, index }: Pick<KeptPlace, "order" | "index">,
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
  readonly size: string;
  readonly top: number;
  readonly view: View;
  readonly rows: readonly RowOnScreen[];
  readonly grids: readonly CoverGrid[];
  readonly isFromStart: boolean;
}

function hasFocus({ cell }: RowOnScreen): boolean {
  return cell.contains(document.activeElement);
}

function windowSize(): string {
  return `${String(window.innerWidth)}x${String(window.innerHeight)}`;
}

/** Runs `look` once this frame is laid out, which is when the browser first tells of the size of an element. */
function onceLaidOut(element: Element, look: () => void): void {
  const sizes = new ResizeObserver(() => {
    sizes.disconnect();
    look();
  });
  sizes.observe(element);
}

/** Which of a list a cell drawn in it shows, by the place its row says it has unless the list has changed since. */
function indexOf(
  cell: HTMLElement,
  row: Element,
  order: readonly LibrarySeries[],
): number {
  const id = cell.dataset.seriesId;
  const told = Number(row.getAttribute("aria-posinset")) - 1;
  return order[told]?.id === id
    ? told
    : order.findIndex((series) => series.id === id);
}

function rowsOf(grid: CoverGrid, view: View): RowOnScreen[] {
  const order = grid.drawn;
  return [...grid.host.querySelectorAll<HTMLElement>(CELL)].flatMap((cell) => {
    const row = cell.parentElement;
    const box = row?.getBoundingClientRect();
    if (row === null || box === undefined || !isIn(view, box)) {
      return [];
    }
    const index = indexOf(cell, row, order);
    return index === -1 ? [] : [{ grid, order, index, cell, box }];
  });
}

/** Measures only the grids in view and the few a search for the first of them meets, since they stand one under another. */
function rowsOnScreen(grids: readonly CoverGrid[], view: View): RowOnScreen[] {
  const boxOf = (index: number): DOMRect | undefined =>
    grids[index]?.host.getBoundingClientRect();
  const rows: RowOnScreen[] = [];
  let at = firstIndexWhere(
    grids.length,
    (index) => (boxOf(index)?.bottom ?? 0) > view.top,
  );
  for (
    let grid = grids[at];
    grid !== undefined && (boxOf(at)?.top ?? view.bottom) < view.bottom;
    grid = grids[at]
  ) {
    rows.push(...rowsOf(grid, view));
    at += 1;
  }
  return rows;
}

/** How far apart the rows of covers around one are, which a grid's first row has no use for. */
function strideAt(
  row: RowOnScreen,
  rows: readonly RowOnScreen[],
): number | undefined {
  const apart = rows
    .filter(({ grid }) => grid === row.grid)
    .map(({ box }) => Math.abs(box.top - row.box.top));
  const columns = apart.filter((distance) => distance < SLACK_PX).length;
  const others = apart.filter((distance) => distance >= SLACK_PX);
  if (row.index < columns) {
    return undefined;
  }
  return others.length === 0 ? row.box.height : Math.min(...others);
}

function isBefore(one: CoverGrid, other: CoverGrid): boolean {
  return (
    (one.host.compareDocumentPosition(other.host) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
    0
  );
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
  /** In the order they stand in the document. */
  #grids: readonly CoverGrid[] = [];
  readonly #hosts = new Set<Node>();
  #list: HTMLElement | undefined;
  #screen: Element | undefined;
  #kept: Kept | undefined;
  #found: Found | undefined;
  #change: LayoutChange | undefined;
  #asksForPlace = false;
  #isRestored = false;
  #landedAt = 0;
  #isAway = false;
  #isOutOfReach = false;
  #isScrolledByHand = false;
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
    this.#list = list;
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
      on(screen, "wheel", this.#noteHand, { passive: true }),
      on(screen, "touchmove", this.#noteHand, { passive: true }),
      on(screen, "pointerdown", (event) => {
        if (event.target === screen) {
          this.#noteHand();
        }
      }),
      on(screen, "keydown", (event) => {
        if (event instanceof KeyboardEvent && SCROLL_KEYS.includes(event.key)) {
          this.#noteHand();
        }
      }),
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
      this.#list = undefined;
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

  /** Whether the page stays with a series, which a grid scrolling on its own would take it from. */
  get isHolding(): boolean {
    return (
      this.#letGo !== undefined &&
      this.#screen !== undefined &&
      !this.#hasMoved(this.#screen)
    );
  }

  join(grid: CoverGrid): () => void {
    const at = firstIndexWhere(this.#grids.length, (index) => {
      const other = this.#grids[index];
      return other !== undefined && isBefore(grid, other);
    });
    this.#grids = this.#grids.toSpliced(at, 0, grid);
    this.#hosts.add(grid.host);
    this.#seeOnceDrawn();
    void this.settle();
    return () => {
      this.#grids = this.#grids.filter((one) => one !== grid);
      this.#hosts.delete(grid.host);
      if (this.#grids.length === 0) {
        this.#loseSight();
      }
    };
  }

  /** Follows the lists being put in another order, which moves the grids already here. */
  reorder(): void {
    this.#grids = this.#grids.toSorted((one, other) =>
      isBefore(one, other) ? -1 : 1,
    );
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
    this.#standAt(screen);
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

  /** Takes back a change that did not happen after all, so a later one is not moved to in its place. */
  withdraw(kind: LayoutChange["kind"]): void {
    if (this.#change?.kind === kind) {
      this.#change = undefined;
    }
  }

  forget(): void {
    this.#letGo?.();
    this.#kept = undefined;
    this.#found = undefined;
    this.#change = undefined;
    this.#asksForPlace = false;
    this.#isRestored = false;
    this.#isResized = false;
    this.#isAway = false;
    this.#isOutOfReach = false;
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
      this.#isOutOfReach = false;
      this.#standAt(screen);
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
            kept.size !== windowSize() && view !== undefined
              ? resizedTop(kept.row, height, view)
              : keptTop(kept.row, height, view?.top),
        });
        this.#isOutOfReach = false;
      }
    } finally {
      this.#landing -= 1;
      this.#standAt(screen);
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
    return this.#grids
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
    this.#standAt(screen);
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

  /** Whether the place kept is still the one the reader last saw, as it always is while nothing is listed. */
  #isKeptIn({ top, rows }: Screenful): boolean {
    const focused = rows.find(hasFocus);
    return (
      this.#kept?.kind === "series" &&
      (this.#grids.length === 0 ||
        Math.abs(top - this.#landedAt) <= SLACK_PX) &&
      (focused === undefined || !this.#focusesAnother())
    );
  }

  /** Looks while the next frame is drawn, just after it is laid out, since in any later task the covers still fading in would have the page styled again first. */
  #seeOnceDrawn(): void {
    if (this.#isToBeSeen) {
      return;
    }
    this.#isToBeSeen = true;
    requestAnimationFrame(() => {
      this.#isToBeSeen = false;
      if (this.#screen !== undefined) {
        onceLaidOut(this.#screen, () => {
          if (this.#screen !== undefined && this.#sizeSeen === windowSize()) {
            this.#seen = this.#screenfulNow(this.#screen) ?? this.#seen;
          }
        });
      }
    });
  }

  #lookAgain(screen: Element): void {
    this.#isResized = false;
    this.#kept = this.#placeNow(screen) ?? this.#kept;
    this.#isOutOfReach = false;
    this.#standAt(screen);
  }

  /** Takes where the page now is as where the place has it, so that only a later scroll is the reader's. */
  #standAt(screen: Element): void {
    this.#landedAt = screen.scrollTop;
    this.#isAway = false;
    this.#isScrolledByHand = false;
  }

  readonly #noteHand = (): void => {
    this.#isScrolledByHand = true;
  };

  /** With the last grid gone the page is too short for the place, which is then the last one seen. */
  #loseSight(): void {
    if (this.#isAway && this.#kept !== undefined && this.#seen !== undefined) {
      this.#kept = this.#placeIn(this.#seen, this.#seen.isFromStart);
      this.#isAway = false;
    }
    this.#isOutOfReach = true;
  }

  /** A page too short for the place has its scroll position clamped, which the reader did not do, and it stays clamped once the page grows back. */
  #hasMoved(screen: Element): boolean {
    if (this.#landing > 0 || this.#isRestored) {
      return false;
    }
    if (this.#isAway) {
      return true;
    }
    if (Math.abs(screen.scrollTop - this.#landedAt) <= SLACK_PX) {
      return false;
    }
    if (!this.#isScrolledByHand) {
      const furthest = screen.scrollHeight - screen.clientHeight;
      this.#isOutOfReach ||=
        this.#grids.length === 0 || furthest < this.#landedAt - SLACK_PX;
    }
    this.#isAway = this.#isScrolledByHand || !this.#isOutOfReach;
    return this.#isAway;
  }

  #focusesAnother(): boolean {
    const focused = document.activeElement?.closest<HTMLElement>(CELL);
    if (focused == null || isInKeptItem(focused)) {
      return false;
    }
    const id = focused.dataset.seriesId;
    const kept =
      this.#kept?.kind === "series" ? seriesOf(this.#kept) : undefined;
    return id !== undefined && id !== kept && id !== this.#landedOn?.id;
  }

  #viewNow(screen: Element): View | undefined {
    const [first] = this.#grids;
    return first === undefined
      ? undefined
      : viewOver(first.host, screen, this.#list);
  }

  /** Absent only while nothing is listed, as the reader then has nowhere else to look. */
  #placeNow(screen: Element): Kept | undefined {
    const seen = this.#screenfulNow(screen);
    return seen === undefined
      ? undefined
      : this.#placeIn(seen, seen.isFromStart);
  }

  #screenfulNow(screen: Element): Screenful | undefined {
    const grids = this.#grids;
    const view = this.#viewNow(screen);
    return view === undefined
      ? undefined
      : {
          size: windowSize(),
          top: screen.scrollTop,
          view,
          rows: rowsOnScreen(grids, view),
          grids,
          isFromStart: isSeenFromStart(grids, view),
        };
  }

  #placeIn({ size, view, rows, grids }: Screenful, isAtStart: boolean): Kept {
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
      groups: grids.map(({ group, drawn }) => ({
        key: group,
        length: drawn.length,
      })),
      order: row.order,
      index: row.index,
      row: {
        top: row.box.top,
        height: row.box.height,
        view,
        isFocused: row === focused,
        stride: strideAt(row, rows),
      },
      size,
    };
  }

  #landingFor(kept: KeptPlace): Landing | undefined {
    const listed = this.#grids.filter(({ series }) => series.length > 0);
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
    letGoOfScroll(screen);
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
    for (let at: Node | null = changed; at !== null; at = at.parentNode) {
      if (this.#hosts.has(at)) {
        return true;
      }
    }
    return false;
  }
}

const [getLibraryPlace, setLibraryPlace, hasLibraryPlace] =
  createContext<LibraryPlace>();

export { setLibraryPlace };

export function libraryPlace(): LibraryPlace | undefined {
  return hasLibraryPlace() ? getLibraryPlace() : undefined;
}
