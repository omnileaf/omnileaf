<script lang="ts" generics="Item">
  import { onMount, type Snippet, tick, untrack } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import {
    laidOutSize,
    measurableScaleOf,
    ShownScales,
  } from "#lib/page/shown-scale.ts";
  import { shownTextScaleIn } from "#lib/page/text-scale.svelte.ts";

  import { afterScrolling, followScrolling } from "./after-scrolling";
  import { followFingers } from "./fingers";
  import { beforeGliding, giveUpTheTop, isHeadedForTheTop } from "./go-to-top";
  import { columnsOf, type GridRows, optionId, type Reveal } from "./grid-keys";
  import {
    areaOf,
    HeldFocus,
    type HeldRow,
    holdRow,
    isIn,
    isMiddleIn,
    viewOver,
  } from "./held-row";
  import {
    isOutOfReach,
    isRestingLead,
    type Lead,
    LEAD_AT_REST,
    leadFor,
  } from "./lead";
  import { type DrawnRow, listReorder } from "./list-reorder";
  import { isOpenedOver, onceFocusMovesOn, opensOverlay } from "./opened-over";
  import {
    type Anchor,
    anchorOf,
    isStillShown,
    rowsShown,
    type RowsShown,
    shiftDue,
  } from "./row-shift";
  import { outsideOf, type Seen, withThoseBeside } from "./row-window";
  import { scrollAlong } from "./scroll-along";
  import { onceScrollRests, onceScrollRunsOut } from "./scroll-rest";
  import { scrollerOf } from "./scroller";
  import { lookInTheSharedFrame } from "./shared-frame";
  import { type LaidOut, shiftForNewItems } from "./shift-for-new-items";
  import { medianOf, RowHeights, stackWindow } from "./stack-window";

  interface Listbox {
    readonly id: string;
    readonly activeKey: string | undefined;
    readonly onChoose: (item: Item) => void;
    readonly onActivate?: ((item: Item) => void) | undefined;
  }

  let {
    items,
    key,
    label,
    isComplete,
    total,
    onNearEnd,
    onColumns,
    cell,
    class: className,
    style,
    itemClass,
    id,
    listbox,
    onRevealReady,
    onRowsReady,
    onActiveOptionChange,
    isHeading,
    trailingGap = "kept",
    orderedBy,
    drawnAs,
    holdsPlace = () => true,
    isHeld = () => false,
    itemsBeforeMeasuring = 24,
  }: {
    items: readonly Item[];
    key: (item: Item) => string;
    label: string;
    isComplete: boolean;
    /** How many items the whole list holds, when known before they've all come, so the grid keeps room for every one. */
    total?: number | undefined;
    onNearEnd?: () => void;
    onColumns?: (columns: number) => void;
    cell: Snippet<[Item]>;
    class?: ClassValue;
    style?: string;
    itemClass?: ClassValue;
    id?: string | undefined;
    listbox?: Listbox | undefined;
    onActiveOptionChange?: ((id: string | undefined) => void) | undefined;
    onRevealReady?: ((reveal: Reveal) => void) | undefined;
    onRowsReady?: ((rows: GridRows) => void) | undefined;
    isHeading?: ((item: Item) => boolean) | undefined;
    trailingGap?: "kept" | "dropped";
    /** The order the items came in; when it changes with them, the rows move around the item being looked at. */
    orderedBy?: string | undefined;
    /** What besides the items decides how tall a row is, such as whether its titles show, so the heights known are forgotten once that changes them. */
    drawnAs?: string | undefined;
    holdsPlace?: (item: Item) => boolean;
    /** Whether something else keeps the page in place, so the grid leaves the scrolling to it. */
    isHeld?: () => boolean;
    /** How many items are drawn at first, before the grid can tell which ones are on the screen. */
    itemsBeforeMeasuring?: number | undefined;
  } = $props();

  const NEAR_END_ROWS = 2;
  const SCREENS_LOADED_AHEAD = 4;
  const UNKNOWN_SIZE = -1;
  const MOST_LOOKS_IN_A_FRAME = 4;
  const SAME_SIZE_PX = 0.1;
  const FEWEST_ROWS_CHANGING_AT_ONCE = 2;
  const ITEMS_BESIDE_FOCUS = 2;

  /** How the grid is laid out, the strides being those expected of rows not measured yet. */
  interface Measure {
    readonly columns: number;
    readonly rowStride: number;
    readonly headingStride: number | undefined;
    readonly gapLeftOut: number;
  }

  interface MeasuredRow {
    readonly row: number;
    readonly height: number;
  }

  /** The height of a row, which holds only while the same items are in it. */
  interface RememberedRow {
    readonly items: string;
    readonly height: number;
  }

  /** What the rows drawn now say of the grid. */
  interface Reading {
    readonly columns: number;
    readonly rowStride: number | undefined;
    readonly headingStride: number | undefined;
    readonly gapLeftOut: number;
    readonly rows: readonly MeasuredRow[];
  }

  interface Sizing {
    readonly inlineSize: number;
    readonly fontSize: string;
    readonly textScale: number;
    readonly columns: number;
  }

  /** What stays in place on the screen, and which item starts its row, should the rows be laid out in other columns. */
  interface Held {
    readonly anchor: Anchor;
    readonly item: number;
  }

  interface DrawnRange {
    readonly start: number;
    readonly end: number;
  }

  interface Shown extends DrawnRange {
    readonly before: number;
    readonly size: number;
  }

  let frame = $state<HTMLDivElement | null>(null);
  let list = $state<HTMLUListElement | null>(null);
  let measure: Measure | undefined = $state.raw();
  let seen: Seen = $state({ top: 0, bottom: 0 });
  let lead: Lead = $state.raw(LEAD_AT_REST);
  let timesMeasured = $state(0);
  /** How far the empty space above the rows has shrunk or grown for rows there that turned out another height than expected, so the ones on the screen stay put. */
  let shift = $state(0);
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- timesMeasured tells of its changes, one row at a time
  const remembered = new Map<string, RememberedRow>();
  let sizedFor: Sizing | undefined;
  let drawnAsMeasured: string | undefined;
  let rowsMeasured: DrawnRange | undefined;
  let itemsMeasured: readonly Item[] | undefined;
  let isMeasuringDue = true;
  let lastShown: RowsShown | undefined;
  let lastLaidOut: LaidOut<Item> | undefined;
  /** The row held in place as the list became another, until the heights of the rows around it are known again. */
  let rowHeld: number | undefined;
  /** The rows the page itself has now, before any others chosen since are drawn. */
  let itemsOnPage: readonly Item[] | undefined;
  let stopWaitingForRest: (() => void) | undefined;
  let stopWaitingToDropLead: (() => void) | undefined;
  let keeping: { readonly row: HeldRow; readonly scale: number } | undefined =
    $state.raw();
  let keepingDone: Promise<void> | undefined;
  const focus = new HeldFocus();
  /** The item with the focus stays drawn, for the keys that scroll and Tab work from it and an item taken away loses them. */
  let focusedKey: string | undefined = $state();
  let stopWaitingForFocus: (() => void) | undefined;
  let stopWaitingToBringItem: (() => void) | undefined;

  const knownTotal = $derived(
    total !== undefined && total >= items.length ? total : undefined,
  );
  const count = $derived(knownTotal ?? items.length);
  const headings = $derived(
    isHeading === undefined ? [] : items.map(isHeading),
  );
  const indexByKey = $derived(
    new Map(items.map((item, index) => [key(item), index])),
  );
  const heights: RowHeights | undefined = $derived.by(() => {
    if (measure === undefined) {
      return undefined;
    }
    const { columns, rowStride, headingStride, gapLeftOut } = measure;
    return new RowHeights(
      {
        count: Math.ceil(count / columns),
        isHeading: columns === 1 ? headings : [],
        strides: { row: rowStride, heading: headingStride ?? rowStride },
        gapLeftOut,
      },
      heightsRemembered(columns),
    );
  });
  /** The heights along with how often they have changed, since they change in place. */
  const laidOut = $derived({ rows: heights, timesMeasured });
  const drawnAround: Seen = $derived.by(() => {
    const index =
      keeping === undefined ? undefined : indexByKey.get(keeping.row.key);
    if (keeping === undefined || measure === undefined || index === undefined) {
      return seen;
    }
    const { row, scale } = keeping;
    const place = placeOf(index, measure);
    const top = place.top - row.topFor(place.size * scale) / scale;
    return { top, bottom: top + window.innerHeight / scale };
  });
  function shownWith(rowsAhead: Lead): Shown | undefined {
    const { rows } = laidOut;
    if (measure === undefined || rows === undefined) {
      return undefined;
    }
    const { columns } = measure;
    const { start, end, before, size } = stackWindow(
      rows,
      drawnAround,
      rowsAhead,
      { shift, keepsNearest: columns === 1 },
    );
    return {
      start: Math.min(start * columns, count),
      end: Math.min(end * columns, count),
      before,
      size,
    };
  }
  const shown: Shown | undefined = $derived(
    shownWith(keeping === undefined ? lead : LEAD_AT_REST),
  );
  const drawn: DrawnRange = $derived(
    shown ?? { start: 0, end: Math.min(items.length, itemsBeforeMeasuring) },
  );
  const firstDrawn = $derived(drawn.start);
  const endDrawn = $derived(drawn.end);
  const drawnItems = $derived(items.slice(firstDrawn, endDrawn));
  /** The items around the focused one that the page has scrolled away from, each placed where it belongs beside the run of those drawn, so the run is laid out as if they were gone. */
  const kept = $derived.by(() => {
    const index =
      focusedKey === undefined ? undefined : indexByKey.get(focusedKey);
    if (index === undefined) {
      return undefined;
    }
    const outside = outsideOf(
      { start: firstDrawn, end: firstDrawn + drawnItems.length },
      withThoseBeside(index, {
        beside: ITEMS_BESIDE_FOCUS,
        count: items.length,
      }),
    );
    const isAllInRun =
      outside.before.start === outside.before.end &&
      outside.after.start === outside.after.end;
    return isAllInRun ? undefined : outside;
  });
  const itemsPlaced = $derived(
    kept === undefined
      ? drawnItems
      : [
          ...items.slice(kept.before.start, kept.before.end),
          ...drawnItems,
          ...items.slice(kept.after.start, kept.after.end),
        ],
  );

  function indexPlaced(offset: number): number {
    if (kept === undefined) {
      return firstDrawn + offset;
    }
    const { before, after } = kept;
    const inRun = offset - (before.end - before.start);
    if (inRun < 0) {
      return before.start + offset;
    }
    const past = inRun - drawnItems.length;
    return past < 0 ? firstDrawn + inRun : after.start + past;
  }

  /** Where an item kept out of the run stands from the start of the list, which stays the same as the run moves on, or nothing for one in the run. */
  function keptPlace(
    index: number,
  ): { top: number; columns: string } | undefined {
    if (
      kept === undefined ||
      measure === undefined ||
      (index >= firstDrawn && index < firstDrawn + drawnItems.length)
    ) {
      return undefined;
    }
    const column = (index % measure.columns) + 1;
    return {
      top: placeOf(index, measure).top,
      columns: `${String(column)} / ${String(column + 1)}`,
    };
  }

  /** The elements of the run of items drawn, without those kept beside it for the focus. */
  function runIn(grid: HTMLUListElement): Element[] {
    return [...grid.children].filter((item) => !item.hasAttribute("data-kept"));
  }

  const positions = $derived(listedPositions(items));
  const setSize = $derived(
    isComplete ? positions.listed : (knownTotal ?? UNKNOWN_SIZE),
  );

  function itemsIn(row: number, columns: number): string {
    return items
      .slice(row * columns, (row + 1) * columns)
      .map(key)
      .join("\n");
  }

  function heightsRemembered(columns: number): ReadonlyMap<number, number> {
    return new Map(
      [...remembered].flatMap(([first, { items: held, height }]) => {
        const index = indexByKey.get(first);
        return index === undefined ||
          index % columns !== 0 ||
          itemsIn(index / columns, columns) !== held
          ? []
          : [[index / columns, height] as const];
      }),
    );
  }

  function isHeadingItem(item: Item): boolean {
    return isHeading?.(item) === true;
  }

  function listedPositions(all: readonly Item[]) {
    let listed = 0;
    const at = all.map((item) => {
      if (isHeadingItem(item)) {
        return undefined;
      }
      listed += 1;
      return listed;
    });
    return { at, listed };
  }

  /** The rows drawn, told apart by the columns the grid now has, which are not always the ones the rows were chosen for. */
  function readDrawn(grid: HTMLUListElement, scale: number): Reading {
    const columns = columnsOf(grid);
    const drawnItemElements = runIn(grid);
    const firsts = drawnItemElements.filter((_, at) => at % columns === 0);
    const firstRow = drawn.start / columns;
    const endsList =
      drawn.end === count &&
      drawnItemElements.length === drawn.end - drawn.start;
    const measuredRows = firsts.flatMap((element, at) => {
      const next = firsts[at + 1];
      const height =
        next !== undefined
          ? strideFrom(element, next, scale)
          : endsList
            ? lastRowHeight(grid, element, columns, scale)
            : undefined;
      return height === undefined
        ? []
        : [
            {
              row: firstRow + at,
              height,
              isHeading: element.hasAttribute("data-heading"),
              isLast: next === undefined,
            },
          ];
    });
    const strideOf = (isHeading: boolean): number | undefined =>
      medianOf(
        measuredRows
          .filter((row) => !row.isLast && row.isHeading === isHeading)
          .map(({ height }) => height),
      );
    return {
      columns,
      rowStride: strideOf(false) ?? loneRowStride(grid, scale),
      headingStride: strideOf(true),
      gapLeftOut: leavesOutLastGap(columns) ? rowGapOf(grid) : 0,
      rows: Number.isInteger(firstRow)
        ? measuredRows.map(({ row, height }) => ({ row, height }))
        : [],
    };
  }

  function leavesOutLastGap(columns: number): boolean {
    return columns === 1 || trailingGap === "dropped";
  }

  function loneRowStride(
    grid: HTMLUListElement,
    scale: number,
  ): number | undefined {
    const row = grid.querySelector(
      ":scope > :not([data-heading], [data-kept])",
    );
    return row === null ? undefined : strideFrom(row, null, scale);
  }

  function lastRowHeight(
    grid: HTMLUListElement,
    first: Element,
    columns: number,
    scale: number,
  ): number {
    const box = first.getBoundingClientRect();
    if (columns === 1) {
      return laidOutSize(box.height, scale);
    }
    const gap = leavesOutLastGap(columns) ? 0 : rowGapOf(grid);
    return (
      laidOutSize(grid.getBoundingClientRect().bottom - box.top, scale) + gap
    );
  }

  function rowGapOf(grid: Element | null): number {
    if (grid === null) {
      return 0;
    }
    const rowGap = Number.parseFloat(getComputedStyle(grid).rowGap);
    return Number.isNaN(rowGap) ? 0 : rowGap;
  }

  function strideFrom(
    item: Element,
    next: Element | null,
    scale: number,
  ): number {
    const box = item.getBoundingClientRect();
    return next === null
      ? laidOutSize(box.height, scale) + rowGapOf(item.parentElement)
      : laidOutSize(next.getBoundingClientRect().top - box.top, scale);
  }

  async function look(
    scales = new ShownScales(),
    isAtRest = false,
  ): Promise<void> {
    const scale = list === null ? undefined : scales.measurableScaleOf(list);
    if (scale === undefined) {
      return;
    }
    for (let pass = 0; pass < MOST_LOOKS_IN_A_FRAME; pass += 1) {
      if (keeping !== undefined || !(await lookOnce(scale, isAtRest))) {
        return;
      }
      await tick();
    }
  }

  function seeNow(shownFrame: HTMLDivElement, scale: number): void {
    const top = -shownFrame.getBoundingClientRect().top / scale;
    const now = { top, bottom: top + window.innerHeight / scale };
    const isMovingDown =
      lastShown !== undefined && now.top > Math.max(seen.top, 0);
    const next = leadTo(now);
    if (next.above !== lead.above || next.below !== lead.below) {
      lead = next;
    }
    if (now.top !== seen.top) {
      dropLeadAtRest();
    }
    seen = now;
    if (isMovingDown) {
      askScreensAhead(now);
    }
  }

  function dropLeadAtRest(): void {
    stopWaitingToDropLead?.();
    stopWaitingToDropLead = isRestingLead(lead)
      ? undefined
      : afterScrolling(() => {
          lead = LEAD_AT_REST;
        });
  }

  function keepFocusedItem({ target }: FocusEvent): void {
    const offset =
      list === null || !(target instanceof Node)
        ? -1
        : [...list.children].findIndex((item) => item.contains(target));
    const item = itemsPlaced[offset];
    focusedKey = item === undefined ? undefined : key(item);
  }

  /** The focus comes back to its item when the reader comes back to the window, and once the items have moved. */
  function letFocusedItemGo({ relatedTarget }: FocusEvent): void {
    if (list !== null && !focus.isNoted && document.hasFocus()) {
      dropFocusedUnlessIn(
        list,
        relatedTarget instanceof Element ? relatedTarget : null,
      );
    }
  }

  function giveFocusBack(grid: HTMLUListElement): void {
    focus.giveBack();
    dropFocusedUnlessIn(grid, document.activeElement);
  }

  /** A menu or a dialog opened from the item goes away with it, so the item stays until the focus is back or elsewhere. */
  function dropFocusedUnlessIn(
    grid: HTMLUListElement,
    focused: Element | null,
  ): void {
    stopWaitingForFocus?.();
    stopWaitingForFocus = undefined;
    if (isOpenedOver(grid, focused)) {
      stopWaitingForFocus = onceFocusMovesOn(grid, () => {
        focusedKey = undefined;
      });
    } else if (!grid.contains(focused)) {
      focusedKey = undefined;
    }
  }

  function focusedItemIn(grid: HTMLUListElement): Element | undefined {
    const offset = itemsPlaced.findIndex((item) => key(item) === focusedKey);
    return grid.children[offset];
  }

  function isFocusedInView(grid: HTMLUListElement): boolean {
    const item = focusedItemIn(grid);
    return (
      item !== undefined &&
      isIn(areaOf(scrollerOf(grid)), item.getBoundingClientRect())
    );
  }

  /** An item with only its edge on the screen, or with its control under a bar, does not show where the focus is. */
  function bringFocusedItemIn(grid: HTMLUListElement, control: Element): void {
    const view = viewOver(grid, scrollerOf(grid));
    if (!isMiddleIn(view, control.getBoundingClientRect())) {
      focusedItemIn(grid)?.scrollIntoView({ block: "nearest" });
    }
  }

  /** A menu stays hidden and takes no focus while what it opens beside is off the screen, and Chromium lets a scroll still under way carry off the item that a menu or Tab has just brought into view. */
  function holdFocusedItemInView(event: KeyboardEvent): void {
    stopWaitingToBringItem?.();
    stopWaitingToBringItem = undefined;
    const grid = list;
    const { target: pressed } = event;
    const isOpening = opensOverlay(event);
    if (
      grid === null ||
      !(pressed instanceof Element) ||
      !(isOpening || event.key === "Tab")
    ) {
      return;
    }
    if (isOpening) {
      bringFocusedItemIn(grid, pressed);
    }
    stopWaitingToBringItem = onceScrollRunsOut(() => {
      const focused = document.activeElement;
      bringFocusedItemIn(
        grid,
        focused !== null && grid.contains(focused) ? focused : pressed,
      );
    });
  }

  $effect(() => {
    if (focusedKey !== undefined && !indexByKey.has(focusedKey)) {
      focusedKey = undefined;
    }
  });

  /** Asks for more items as the page moves on past the start of the list, and not before, so a list at rest reads no more than it shows. */
  function askScreensAhead({ top, bottom }: Seen): void {
    if (heights === undefined || measure === undefined || isComplete) {
      return;
    }
    const ahead = bottom + SCREENS_LOADED_AHEAD * (bottom - top);
    const { end } = rowsShown({ heights, shift }, { top, bottom: ahead });
    if (end * measure.columns >= items.length) {
      onNearEnd?.();
    }
  }

  function leadTo(now: Seen): Lead {
    if (
      heights === undefined ||
      measure === undefined ||
      lastShown === undefined ||
      isOutOfReach(now, heights.offsetOf(heights.count))
    ) {
      return LEAD_AT_REST;
    }
    if (now.top === seen.top) {
      return lead;
    }
    const { first, end } = rowsShown({ heights, shift }, now);
    return leadFor({
      from: seen,
      to: now,
      drawnPast: {
        above: first - drawn.start / measure.columns,
        below: Math.ceil(drawn.end / measure.columns) - end,
      },
      rowSize: heights.expected,
    });
  }

  function hasLeftPage(shownFrame: HTMLDivElement): boolean {
    return !shownFrame.isConnected;
  }

  async function lookOnce(scale: number, isAtRest: boolean): Promise<boolean> {
    if (frame === null || list === null) {
      return false;
    }
    const shownFrame = frame;
    seeNow(shownFrame, scale);
    if (drawnItems !== itemsOnPage) {
      await tick();
    }
    if (hasLeftPage(shownFrame) || keeping !== undefined) {
      return false;
    }
    const isMeasured = await measureDrawn(shownFrame, list, scale);
    if (hasLeftPage(shownFrame)) {
      return false;
    }
    const isSettled = await settleShift(shownFrame, isAtRest);
    noteShown();
    return isMeasured || isSettled;
  }

  function noteShown(): void {
    if (heights !== undefined && measure !== undefined) {
      const { columns } = measure;
      lastLaidOut = { heights, shift, items, columns };
      lastShown = rowsShown(lastLaidOut, seen);
    }
  }

  /** Lays the rows out by their heights alone again once the space above them can no longer take up the difference, scrolling along with the ones the reader still sees. */
  async function settleShift(
    shownFrame: HTMLDivElement,
    isAtRest: boolean,
  ): Promise<boolean> {
    stopWaitingForRest?.();
    stopWaitingForRest = undefined;
    if (heights === undefined || keeping !== undefined) {
      return false;
    }
    if (shift !== 0 && isGoingToTop(shownFrame)) {
      shift = 0;
      return true;
    }
    const placed = { heights, shift };
    const due = shiftDue(placed, seen, LEAD_AT_REST.above);
    if (due === "none") {
      return false;
    }
    const isSeenToMove =
      due !== "unseen" &&
      lastShown !== undefined &&
      isStillShown(lastShown, rowsShown(placed, seen));
    if (due === "at rest" && isSeenToMove && !isAtRest) {
      stopWaitingForRest = onceScrollRests(() => {
        void look(new ShownScales(), true);
      });
      return false;
    }
    await dropShift(
      shownFrame,
      isSeenToMove || (list !== null && isFocusedInView(list)),
    );
    return true;
  }

  function isGoingToTop(shownFrame: HTMLDivElement): boolean {
    return isHeadedForTheTop(scrollerOf(shownFrame));
  }

  async function layOutPlainly(scroller: Element): Promise<void> {
    if (frame !== null && scrollerOf(frame) === scroller) {
      await dropShift(frame, seen.bottom > 0);
    }
  }

  async function dropShift(
    shownFrame: HTMLDivElement,
    keepsView: boolean,
  ): Promise<void> {
    const taken = shift;
    shift = 0;
    if (keepsView && taken !== 0 && !isHeld()) {
      await scrollAlong(shownFrame, -taken);
    }
  }

  /** Asked again before it is done, it ends where the last one asked for goes, and every caller waits for that. */
  function keepRow(row: HeldRow): Promise<void> {
    const grid = list;
    const scale = grid === null ? undefined : measurableScaleOf(grid);
    if (grid === null) {
      return Promise.resolve();
    }
    if (scale === undefined) {
      giveFocusBack(grid);
      return Promise.resolve();
    }
    keeping = { row, scale };
    shift = 0;
    if (keepingDone === undefined) {
      focus.note(grid);
      keepingDone = keepRowsAsked(grid);
    }
    return keepingDone;
  }

  async function keepRowsAsked(grid: HTMLUListElement): Promise<void> {
    let asked: typeof keeping;
    try {
      await tick();
      giveFocusBack(grid);
      do {
        asked = keeping;
        await redrawAroundKept(grid);
        await holdRow(grid, {
          held: () => keeping?.row,
          rowOf: (rowKey) => {
            const index = indexByKey.get(rowKey);
            return index === undefined
              ? undefined
              : runIn(grid)[index - drawn.start];
          },
          redraw: () => redrawAroundKept(grid),
        });
      } while (keeping !== asked);
    } finally {
      keeping = undefined;
      keepingDone = undefined;
    }
    await look();
  }

  async function redrawAroundKept(grid: HTMLUListElement): Promise<boolean> {
    if (frame === null || keeping === undefined || !frame.isConnected) {
      return false;
    }
    await tick();
    isMeasuringDue = true;
    const isMeasured = await measureDrawn(frame, grid, keeping.scale);
    await tick();
    return isMeasured;
  }

  function sizingOf(
    grid: HTMLUListElement,
    columns: number,
    scale: number,
  ): Sizing {
    const style = getComputedStyle(grid);
    return {
      inlineSize: laidOutSize(grid.getBoundingClientRect().width, scale),
      fontSize: style.fontSize,
      textScale: shownTextScaleIn(style),
      columns,
    };
  }

  function isSameSizing(one: Sizing, other: Sizing | undefined): boolean {
    return (
      other !== undefined &&
      one.inlineSize === other.inlineSize &&
      one.fontSize === other.fontSize &&
      one.textScale === other.textScale &&
      one.columns === other.columns
    );
  }

  function hasOtherRowsDrawn(): boolean {
    return (
      rowsMeasured?.start !== drawn.start ||
      rowsMeasured.end !== drawn.end ||
      itemsMeasured !== items ||
      drawnAsMeasured !== drawnAs
    );
  }

  function isSameHeight(one: number, other: number): boolean {
    return Math.abs(one - other) < SAME_SIZE_PX;
  }

  /** Rows known to be one height that now all have another were changed by something the grid was not always told of, like a font that has arrived. */
  function areHeightsOutdated(rows: readonly MeasuredRow[]): boolean {
    const known = rows.filter(({ row }) => heights?.isMeasured(row) === true);
    const changed = known.filter(
      ({ row, height }) =>
        heights !== undefined && !isSameHeight(heights.heightOf(row), height),
    );
    return drawnAsMeasured === drawnAs
      ? changed.length >= FEWEST_ROWS_CHANGING_AT_ONCE &&
          changed.length * 2 > known.length
      : changed.length > 0;
  }

  /** Measures the rows drawn when others are, or when their size may have changed, and tells whether that changed the layout. */
  async function measureDrawn(
    shownFrame: HTMLDivElement,
    grid: HTMLUListElement,
    scale: number,
  ): Promise<boolean> {
    if (!isMeasuringDue && !hasOtherRowsDrawn()) {
      return false;
    }
    const reading = readDrawn(grid, scale);
    const sizing = sizingOf(grid, reading.columns, scale);
    const isAfresh =
      !isSameSizing(sizing, sizedFor) || areHeightsOutdated(reading.rows);
    isMeasuringDue = false;
    if (reading.rowStride === undefined && (isAfresh || !measure)) {
      return false;
    }
    rowsMeasured = drawn;
    itemsMeasured = items;
    drawnAsMeasured = drawnAs;
    sizedFor = sizing;
    const held = heldNow();
    rowHeld = undefined;
    const isChanged = isAfresh ? layOutAfresh(reading) : takeIn(reading);
    if (isChanged && keeping === undefined) {
      await holdStill(shownFrame, held, isAfresh);
    }
    return isChanged && shownFrame.isConnected;
  }

  function heldNow(): Held | undefined {
    if (heights === undefined || measure === undefined) {
      return undefined;
    }
    const anchor: Anchor =
      rowHeld === undefined
        ? anchorOf({ heights, shift }, seen)
        : {
            kind: "row",
            row: rowHeld,
            at: heights.offsetOf(rowHeld) + shift,
            isKnown: heights.isMeasured(rowHeld),
          };
    return {
      anchor,
      item: anchor.kind === "row" ? anchor.row * measure.columns : count,
    };
  }

  function rememberRow(columns: number, { row, height }: MeasuredRow): void {
    const first = items[row * columns];
    if (first !== undefined) {
      remembered.set(key(first), { items: itemsIn(row, columns), height });
    }
  }

  function layOutAfresh({
    columns,
    rowStride = 0,
    headingStride,
    gapLeftOut,
    rows,
  }: Reading): boolean {
    const isInOtherColumns = measure?.columns !== columns;
    remembered.clear();
    for (const row of rows) {
      rememberRow(columns, row);
    }
    measure = { columns, rowStride, headingStride, gapLeftOut };
    if (isInOtherColumns) {
      onColumns?.(columns);
    }
    return true;
  }

  function takeIn(reading: Reading): boolean {
    if (measure === undefined || heights === undefined) {
      return false;
    }
    const known = heights;
    const { columns, gapLeftOut } = measure;
    const headingStride = measure.headingStride ?? reading.headingStride;
    const changes = reading.rows.filter(
      ({ row, height }) =>
        !known.isMeasured(row) || known.heightOf(row) !== height,
    );
    for (const change of changes) {
      rememberRow(columns, change);
      known.measure(change.row, change.height);
    }
    if (changes.length > 0) {
      timesMeasured += 1;
    }
    const isLaidOutOtherwise =
      headingStride !== measure.headingStride ||
      gapLeftOut !== reading.gapLeftOut;
    if (isLaidOutOtherwise) {
      measure = {
        ...measure,
        headingStride,
        gapLeftOut: reading.gapLeftOut,
      };
    }
    return isLaidOutOtherwise || changes.length > 0;
  }

  /** Lets the empty space above take up what the heights of rows there changed by, or scrolls along when the whole list was laid out anew under the reader. */
  async function holdStill(
    shownFrame: HTMLDivElement,
    held: Held | undefined,
    isAfresh: boolean,
  ): Promise<void> {
    if (
      held === undefined ||
      heights === undefined ||
      measure === undefined ||
      isGoingToTop(shownFrame)
    ) {
      shift = 0;
      return;
    }
    const { anchor, item } = held;
    const place =
      anchor.kind === "end"
        ? heights.count
        : Math.min(Math.floor(item / measure.columns), heights.count);
    const moved = heights.offsetOf(place) - anchor.at;
    if (isAfresh && anchor.kind === "row" && anchor.isKnown) {
      shift = 0;
      if (moved !== 0 && !isHeld()) {
        await scrollAlong(shownFrame, moved);
      }
      return;
    }
    shift = Math.abs(moved) < SAME_SIZE_PX ? 0 : -moved;
  }

  function placeOf(index: number, at: Measure): { top: number; size: number } {
    const row = Math.floor(index / at.columns);
    return heights === undefined || row >= heights.count
      ? { top: 0, size: 0 }
      : { top: heights.offsetOf(row) + shift, size: heights.heightOf(row) };
  }

  function scrollNear(
    index: number,
    at: Measure,
    shownFrame: HTMLDivElement,
  ): void {
    const scroller = scrollerOf(shownFrame);
    const scale = measurableScaleOf(shownFrame);
    const scrollerScale = measurableScaleOf(scroller);
    if (scale === undefined || scrollerScale === undefined) {
      return;
    }
    const view = areaOf(scroller);
    const place = placeOf(index, at);
    const rowTop = shownFrame.getBoundingClientRect().top + place.top * scale;
    const below = rowTop + place.size * scale - view.bottom;
    const shownDistance =
      rowTop < view.top ? rowTop - view.top : Math.max(0, below);
    scroller.scrollBy({ top: shownDistance / scrollerScale });
  }

  async function revealItem(index: number): Promise<HTMLElement | undefined> {
    if (frame === null || list === null) {
      return undefined;
    }
    const grid = list;
    const shownFrame = frame;
    giveUpTheTop(scrollerOf(shownFrame));
    if (measure === undefined && index >= drawn.end) {
      await look();
      if (!grid.isConnected) {
        return undefined;
      }
    }
    const isDrawn = index >= drawn.start && index < drawn.end;
    if (measure !== undefined && !isDrawn) {
      await dropShift(shownFrame, true);
      scrollNear(index, measure, shownFrame);
      await look();
    }
    if (!grid.isConnected) {
      return undefined;
    }
    const item = runIn(grid)[index - drawn.start];
    if (!(item instanceof HTMLElement)) {
      return undefined;
    }
    item.scrollIntoView({ block: "nearest" });
    return item;
  }

  interface Drawn {
    readonly start: number;
    readonly items: readonly Item[];
  }

  const reorder = listReorder();
  let orderShown = untrack(() => orderedBy);
  let lastDrawn: Drawn = { start: 0, items: [] };
  let lastSettled = 0;

  function rowsOf(grid: HTMLUListElement, { items: shownItems }: Drawn) {
    return runIn(grid).flatMap((element, offset): DrawnRow[] => {
      const item = shownItems[offset];
      return item === undefined || !(element instanceof HTMLElement)
        ? []
        : [
            {
              key: key(item),
              element,
              holdsPlace: !isHeadingItem(item) && holdsPlace(item),
            },
          ];
    });
  }

  /** A row still on its way to its place is held again, since the ones on the screen then are only passing. */
  function moveIntoNewOrder(): void {
    if (list === null || measure === undefined) {
      return;
    }
    if (keeping === undefined) {
      focus.note(list);
    }
    const lookedAt = reorder.leave(
      list,
      rowsOf(list, lastDrawn),
      lastDrawn.start === 0,
    );
    const held = [
      ...(keeping === undefined ? [] : [keeping.row]),
      ...lookedAt,
    ].find((row) => indexByKey.has(row.key));
    void settleIntoNewOrder(list, held);
  }

  async function settleIntoNewOrder(
    grid: HTMLUListElement,
    held: HeldRow | undefined,
  ): Promise<void> {
    lastSettled += 1;
    const settled = lastSettled;
    if (held === undefined) {
      await tick();
      giveFocusBack(grid);
    } else {
      await keepRow(held);
      reorder.landed(grid, held);
    }
    if (grid.isConnected && settled === lastSettled) {
      reorder.arrive(
        grid,
        rowsOf(grid, { start: drawn.start, items: drawnItems }),
        held,
      );
    }
  }

  $effect.pre(() => {
    const order = orderedBy;
    untrack(() => {
      if (order !== orderShown) {
        orderShown = order;
        moveIntoNewOrder();
      }
    });
  });

  /** Svelte draws the list again ahead of the page when an effect here writes state, so a page dropping the list in the same turn would have it read items that are gone. */
  function lookAfterEffects(): void {
    queueMicrotask(() => {
      void look();
    });
  }

  /** Looks before the next frame is drawn, or it would show items that have just come where their rows were only expected to be. */
  function lookAtNewItems(): void {
    if (measure !== undefined && itemsMeasured !== items) {
      lookAfterEffects();
    }
  }

  $effect(() => {
    itemsOnPage = drawnItems;
    untrack(lookAtNewItems);
  });

  /** Keeps what is on the screen in place as the list becomes another, with other rows above it. */
  function holdThroughNewItems(before: LaidOut<Item>): void {
    if (frame === null || heights === undefined || measure === undefined) {
      return;
    }
    const held =
      keeping === undefined
        ? shiftForNewItems(before, seen, {
            heights,
            columns: measure.columns,
            indexOf: (item) => indexByKey.get(key(item)),
          })
        : undefined;
    shift = held === undefined || isGoingToTop(frame) ? 0 : held.shift;
    rowHeld = held?.row;
    noteShown();
    if (held === undefined) {
      lastShown = undefined;
    }
  }

  $effect.pre(() => {
    const shownItems = items;
    untrack(() => {
      if (lastLaidOut !== undefined && lastLaidOut.items !== shownItems) {
        holdThroughNewItems(lastLaidOut);
      }
    });
  });

  $effect(() => {
    if (drawnAs !== drawnAsMeasured && measure !== undefined) {
      lookAfterEffects();
    }
  });

  $effect(() => {
    if (orderedBy !== undefined) {
      lastDrawn = { start: drawn.start, items: drawnItems };
    }
  });

  let stopWaitingToLook: (() => void) | undefined;

  $effect(() => {
    if (onActiveOptionChange === undefined) {
      return;
    }
    const active = listbox?.activeKey;
    const index = active === undefined ? undefined : indexByKey.get(active);
    const id =
      listbox !== undefined &&
      active !== undefined &&
      index !== undefined &&
      index >= drawn.start &&
      index < drawn.end
        ? optionId(listbox.id, active)
        : undefined;
    onActiveOptionChange(id);
  });

  function lookAlongsideTheOtherGrids(scales: ShownScales): void {
    void look(scales);
  }

  function lookNextFrame(): void {
    stopWaitingToLook = lookInTheSharedFrame(lookAlongsideTheOtherGrids);
  }

  function lookBeforeDrawingWhileUnmeasured(): void {
    isMeasuringDue = true;
    if (measure === undefined) {
      void look();
      return;
    }
    lookNextFrame();
  }

  function lookAtSizes(): void {
    isMeasuringDue = true;
    lookNextFrame();
  }

  onMount(() => {
    followFingers();
    followScrolling();
    const stopLayingOutPlainly = beforeGliding(layOutPlainly);
    const notifyActiveOption = onActiveOptionChange;
    onRevealReady?.(revealItem);
    onRowsReady?.({ has: (one) => indexByKey.has(one), keep: keepRow });
    lookNextFrame();
    const resized = new ResizeObserver(lookBeforeDrawingWhileUnmeasured);
    const restyled = new MutationObserver(() => {
      isMeasuringDue = true;
      void look();
    });
    if (list !== null) {
      restyled.observe(list, { attributeFilter: ["class", "style"] });
    }
    for (const laidOut of [frame, list]) {
      if (laidOut !== null) {
        resized.observe(laidOut);
      }
    }
    document.addEventListener("scroll", lookNextFrame, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", lookAtSizes, { passive: true });
    return () => {
      stopLayingOutPlainly();
      stopWaitingToLook?.();
      stopWaitingForRest?.();
      stopWaitingToDropLead?.();
      stopWaitingForFocus?.();
      stopWaitingToBringItem?.();
      reorder.stop();
      notifyActiveOption?.(undefined);
      resized.disconnect();
      restyled.disconnect();
      document.removeEventListener("scroll", lookNextFrame, { capture: true });
      window.removeEventListener("resize", lookAtSizes);
    };
  });

  $effect(() => {
    if (measure === undefined || isComplete) {
      return;
    }
    if (drawn.end + measure.columns * NEAR_END_ROWS >= items.length) {
      onNearEnd?.();
    }
  });
</script>

<div
  bind:this={frame}
  class="virtual-rows"
  data-keeps={kept === undefined ? undefined : ""}
  style:--rows-before={shown === undefined || kept !== undefined
    ? undefined
    : `${String(shown.before)}px`}
  style:--rows-size={shown === undefined
    ? undefined
    : `${String(shown.size)}px`}
>
  <ul
    bind:this={list}
    id={listbox?.id ?? id}
    role={listbox === undefined ? undefined : "listbox"}
    aria-label={label}
    class={["grid", className]}
    {style}
    style:padding-block-start={shown === undefined || kept === undefined
      ? undefined
      : `${String(shown.before)}px`}
    onfocusin={keepFocusedItem}
    onfocusout={letFocusedItemGo}
    onkeydowncapture={holdFocusedItemInView}
  >
    {#each itemsPlaced as item, offset (key(item))}
      {const index = $derived(indexPlaced(offset))}
      {const place = $derived(keptPlace(index))}
      <li
        id={listbox === undefined ? undefined : optionId(listbox.id, key(item))}
        role={listbox === undefined ? undefined : "option"}
        aria-selected={listbox === undefined
          ? undefined
          : key(item) === listbox.activeKey}
        onclick={listbox === undefined
          ? undefined
          : () => {
              listbox.onChoose(item);
            }}
        ondblclick={listbox?.onActivate === undefined
          ? undefined
          : () => {
              listbox.onActivate?.(item);
            }}
        onmousedown={listbox?.onActivate === undefined
          ? undefined
          : (event) => {
              event.preventDefault();
            }}
        aria-posinset={positions.at[index]}
        data-heading={isHeadingItem(item) || undefined}
        aria-setsize={isHeadingItem(item) ? undefined : setSize}
        class={itemClass}
        data-kept={place === undefined ? undefined : ""}
        style:inset-block-start={place === undefined
          ? undefined
          : `${String(place.top)}px`}
        style:grid-column={place?.columns}
      >
        {@render cell(item)}
      </li>
    {/each}
  </ul>
</div>
