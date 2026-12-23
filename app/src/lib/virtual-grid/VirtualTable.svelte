<script lang="ts" generics="Item">
  import { onMount, type Snippet, tick, untrack } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { Table, TableBody } from "#lib/components/ui/table/index.ts";
  import { laidOutSize, measurableScaleOf } from "#lib/page/shown-scale.ts";

  import { HeldFocus, type HeldRow, holdRow } from "./held-row";
  import { type DrawnRow, listReorder } from "./list-reorder";
  import { rowWindow, type Seen } from "./row-window";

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
  } = $props();

  const ROWS_BEFORE_MEASURING = 24;
  const EXTRA_ROWS = 2;
  const NEAR_END_ROWS = 2;
  const UNKNOWN_COUNT = -1;
  const HEADING_ROWS = 1;

  let body = $state<HTMLTableSectionElement | null>(null);
  let rowStride: number | undefined = $state();
  let seen: Seen = $state({ top: 0, bottom: 0 });

  const shown = $derived(
    rowStride === undefined
      ? { start: 0, end: Math.min(items.length, ROWS_BEFORE_MEASURING) }
      : rowWindow(
          { count: items.length, columns: 1, rowStride },
          seen,
          EXTRA_ROWS,
        ),
  );
  const drawnItems = $derived(items.slice(shown.start, shown.end));
  const spaceBefore = $derived((rowStride ?? 0) * shown.start);
  const spaceAfter = $derived((rowStride ?? 0) * (items.length - shown.end));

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

  function moveIntoNewOrder(): void {
    const scale = body === null ? undefined : measurableScaleOf(body);
    if (body === null || rowStride === undefined || scale === undefined) {
      return;
    }
    const indexByKey = new Map(
      items.map((item, index) => [key(item), index] as const),
    );
    focus.note(body);
    const held = reorder
      .leave(body, rowsOf(body, lastDrawn), lastStart === 0)
      .find((row) => indexByKey.has(row.key));
    const index = held === undefined ? undefined : indexByKey.get(held.key);
    if (held !== undefined && index !== undefined) {
      const top = index * rowStride - held.topFor(rowStride * scale) / scale;
      seen = { top, bottom: top + window.innerHeight / scale };
    }
    void settleIntoNewOrder(body, held);
  }

  async function settleIntoNewOrder(
    laidOut: HTMLTableSectionElement,
    held: HeldRow | undefined,
  ): Promise<void> {
    await tick();
    focus.giveBack();
    if (held !== undefined) {
      await holdRow(laidOut, {
        held: () => held,
        rowOf: (held) =>
          rowsOf(laidOut, drawnItems).find((row) => row.key === held)?.element,
        redraw: async () => {
          look();
          await tick();
          return false;
        },
      });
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

  onMount(() => {
    look();
    const resized = new ResizeObserver(lookNextFrame);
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
  <TableBody bind:ref={body}>
    {#if spaceBefore > 0}
      <tr aria-hidden="true" style:overflow-anchor="none">
        <td colspan={columns} style:block-size="{spaceBefore}px"></td>
      </tr>
    {/if}
    {#each drawnItems as item, offset (key(item))}
      {@render row(item, shown.start + offset + HEADING_ROWS + 1)}
    {/each}
    {#if spaceAfter > 0}
      <tr aria-hidden="true" style:overflow-anchor="none">
        <td colspan={columns} style:block-size="{spaceAfter}px"></td>
      </tr>
    {/if}
  </TableBody>
</Table>
