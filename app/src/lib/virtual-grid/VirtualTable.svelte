<script lang="ts" generics="Item">
  import { onMount, type Snippet, tick, untrack } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { Table, TableBody } from "#lib/components/ui/table/index.ts";
  import { laidOutSize, measurableScaleOf } from "#lib/page/shown-scale.ts";

  import type { GridRows } from "./grid-keys";
  import { HeldFocus, type HeldRow, holdRow } from "./held-row";
  import { type DrawnRow, listReorder } from "./list-reorder";
  import { rowWindow, type Seen, withKeptRow } from "./row-window";

  let {
    items,
    key,
    label,
    columns,
    isComplete,
    onNearEnd,
    head,
    row,
    class: className,
    orderedBy,
    onRowsReady,
    rowsTogether = 1,
  }: {
    items: readonly Item[];
    key: (item: Item) => string;
    label: string;
    columns: number;
    isComplete: boolean;
    onNearEnd?: () => void;
    head: Snippet;
    row: Snippet<[Item, number]>;
    class?: ClassValue;
    /** The order the items came in; when it changes with them, the rows move around the item being looked at. */
    orderedBy?: string | undefined;
    onRowsReady?: ((rows: GridRows) => void) | undefined;
    /** How many rows come and go at once while scrolling; WebKitGTK draws the whole page again each time a table's rows change. */
    rowsTogether?: number;
  } = $props();

  const ROWS_BEFORE_MEASURING = 24;
  const EXTRA_ROWS = 2;
  const NEAR_END_ROWS = 2;
  const UNKNOWN_COUNT = -1;
  const HEADING_ROWS = 1;

  /** Scroll anchoring moves the page a pixel as rows come and go, which ends a scroll under way in WebKit, and rows all as tall need no holding. */
  const ROWS_LOOK = "scroll-anchor-none";

  const SPACE_BEFORE = Symbol("before");
  const SPACE_BETWEEN = Symbol("between");
  const SPACE_AFTER = Symbol("after");

  let body = $state<HTMLTableSectionElement | null>(null);
  let rowStride: number | undefined = $state();
  let seen: Seen = $state({ top: 0, bottom: 0 });
  /** The row with the focus stays drawn, for the keys that scroll and Tab work from it and a row taken away loses them. */
  let focusedKey: string | undefined = $state();
  let isMovingRows = false;

  const indexByKey = $derived(
    new Map(items.map((item, index) => [key(item), index] as const)),
  );

  const shown = $derived(
    rowStride === undefined
      ? { start: 0, end: Math.min(items.length, ROWS_BEFORE_MEASURING) }
      : rowWindow(
          { count: items.length, columns: 1, rowStride },
          seen,
          EXTRA_ROWS,
          rowsTogether,
        ),
  );
  const ranges = $derived(
    withKeptRow(
      shown,
      focusedKey === undefined ? undefined : indexByKey.get(focusedKey),
      { beside: EXTRA_ROWS, count: items.length },
    ),
  );
  const drawnItems = $derived(
    ranges.flatMap(({ start, end }) => items.slice(start, end)),
  );
  /** The keys of the rows drawn, and the spaces that stand where rows are left out. */
  const places = $derived([
    SPACE_BEFORE,
    ...ranges.flatMap(({ start, end }, at) => [
      ...(at === 0 ? [] : [SPACE_BETWEEN]),
      ...items.slice(start, end).map(key),
    ]),
    SPACE_AFTER,
  ]);
  const rowsLeftOut = $derived(
    new Map<symbol, number>([
      [SPACE_BEFORE, ranges[0]?.start ?? 0],
      [SPACE_BETWEEN, (ranges[1]?.start ?? 0) - (ranges[0]?.end ?? 0)],
      [SPACE_AFTER, items.length - (ranges.at(-1)?.end ?? 0)],
    ]),
  );

  function firstRowHeight(
    laidOut: HTMLTableSectionElement,
  ): number | undefined {
    const first = laidOut.querySelector(":scope > tr:not([aria-hidden])");
    return first?.getBoundingClientRect().height;
  }

  function look(): void {
    const scale = body === null ? undefined : measurableScaleOf(body);
    if (body === null || scale === undefined) {
      return;
    }
    const top = -body.getBoundingClientRect().top / scale;
    seen = { top, bottom: top + window.innerHeight / scale };
    const height = firstRowHeight(body);
    if (height !== undefined && height > 0) {
      rowStride = laidOutSize(height, scale);
    }
  }

  const reorder = listReorder();
  const focus = new HeldFocus();
  let orderShown = untrack(() => orderedBy);
  let lastDrawn: readonly Item[] = [];
  let lastStart = 0;

  function rowsOf(
    laidOut: HTMLTableSectionElement,
    drawnBefore: readonly Item[],
  ): DrawnRow[] {
    return [
      ...laidOut.querySelectorAll<HTMLElement>(
        ":scope > tr:not([aria-hidden])",
      ),
    ].flatMap((element, offset) => {
      const item = drawnBefore[offset];
      return item === undefined
        ? []
        : [{ key: key(item), element, holdsPlace: true }];
    });
  }

  function keepFocusedRow({ target }: FocusEvent): void {
    focusedKey =
      body === null || !(target instanceof Node)
        ? undefined
        : rowsOf(body, drawnItems).find(({ element }) =>
            element.contains(target),
          )?.key;
  }

  /** The focus comes back to its row when the reader comes back to the window, and once the rows have moved into a new order. */
  function letFocusedRowGo({ relatedTarget }: FocusEvent): void {
    const staysInside =
      relatedTarget instanceof Node && body?.contains(relatedTarget) === true;
    if (!staysInside && !isMovingRows && document.hasFocus()) {
      focusedKey = undefined;
    }
  }

  $effect(() => {
    if (focusedKey !== undefined && !indexByKey.has(focusedKey)) {
      focusedKey = undefined;
    }
  });

  function drawAround(held: HeldRow, stride: number, scale: number): void {
    const index = indexByKey.get(held.key);
    if (index !== undefined) {
      const top = index * stride - held.topFor(stride * scale) / scale;
      seen = { top, bottom: top + window.innerHeight / scale };
    }
  }

  function holdInPlace(
    laidOut: HTMLTableSectionElement,
    held: HeldRow,
  ): Promise<void> {
    return holdRow(laidOut, {
      held: () => held,
      rowOf: (rowKey) =>
        rowsOf(laidOut, drawnItems).find((row) => row.key === rowKey)?.element,
      redraw: async () => {
        look();
        await tick();
        return false;
      },
    });
  }

  async function keepRow(held: HeldRow): Promise<void> {
    const scale = body === null ? undefined : measurableScaleOf(body);
    if (body === null || rowStride === undefined || scale === undefined) {
      return;
    }
    drawAround(held, rowStride, scale);
    await tick();
    await holdInPlace(body, held);
  }

  function moveIntoNewOrder(): void {
    const scale = body === null ? undefined : measurableScaleOf(body);
    if (body === null || rowStride === undefined || scale === undefined) {
      return;
    }
    focus.note(body);
    isMovingRows = true;
    const held = reorder
      .leave(body, rowsOf(body, lastDrawn), lastStart === 0)
      .find((row) => indexByKey.has(row.key));
    if (held !== undefined) {
      drawAround(held, rowStride, scale);
    }
    void settleIntoNewOrder(body, held);
  }

  async function settleIntoNewOrder(
    laidOut: HTMLTableSectionElement,
    held: HeldRow | undefined,
  ): Promise<void> {
    await tick();
    focus.giveBack();
    isMovingRows = false;
    if (!laidOut.contains(document.activeElement)) {
      focusedKey = undefined;
    }
    if (held !== undefined) {
      await holdInPlace(laidOut, held);
      reorder.landed(laidOut, held);
    }
    if (laidOut.isConnected) {
      reorder.arrive(laidOut, rowsOf(laidOut, drawnItems), held);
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

  $effect(() => {
    if (orderedBy !== undefined) {
      lastDrawn = drawnItems;
      lastStart = shown.start;
    }
  });

  let pendingLook: number | undefined;

  function lookNextFrame(): void {
    pendingLook ??= requestAnimationFrame(() => {
      pendingLook = undefined;
      look();
    });
  }

  /** A screen come back to is scrolled to its place only once the table has been measured, but before it is first laid out for drawing. */
  let isFirstLayout = true;

  function lookOnceLaidOut(): void {
    if (isFirstLayout) {
      isFirstLayout = false;
      look();
    } else {
      lookNextFrame();
    }
  }

  onMount(() => {
    look();
    onRowsReady?.({ has: (one) => indexByKey.has(one), keep: keepRow });
    const resized = new ResizeObserver(lookOnceLaidOut);
    if (body !== null) {
      resized.observe(body);
    }
    document.addEventListener("scroll", lookNextFrame, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", lookNextFrame, { passive: true });
    return () => {
      if (pendingLook !== undefined) {
        cancelAnimationFrame(pendingLook);
      }
      reorder.stop();
      resized.disconnect();
      document.removeEventListener("scroll", lookNextFrame, { capture: true });
      window.removeEventListener("resize", lookNextFrame);
    };
  });

  $effect(() => {
    if (rowStride === undefined || isComplete) {
      return;
    }
    if (shown.end + NEAR_END_ROWS >= items.length) {
      onNearEnd?.();
    }
  });
</script>

<Table
  aria-label={label}
  aria-rowcount={isComplete ? items.length + HEADING_ROWS : UNKNOWN_COUNT}
  class={className}
>
  {@render head()}
  <TableBody
    bind:ref={body}
    class={ROWS_LOOK}
    onfocusin={keepFocusedRow}
    onfocusout={letFocusedRowGo}
  >
    {#each places as place (place)}
      {#if typeof place === "string"}
        {const index = $derived(indexByKey.get(place))}
        {const item = $derived(index === undefined ? undefined : items[index])}
        {#if index !== undefined && item !== undefined}
          {@render row(item, index + HEADING_ROWS + 1)}
        {/if}
      {:else}
        {const height = $derived(
          (rowsLeftOut.get(place) ?? 0) * (rowStride ?? 0),
        )}
        {#if height > 0}
          <tr aria-hidden="true">
            <td colspan={columns} style:block-size="{height}px"></td>
          </tr>
        {/if}
      {/if}
    {/each}
  </TableBody>
</Table>
