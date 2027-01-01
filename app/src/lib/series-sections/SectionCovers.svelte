<script lang="ts">
  import type { ResolvedPathname } from "$app/types";
  import type { SeriesBook, SortDirection } from "#lib/ipc/bindings.ts";
  import type { ShownCover } from "#lib/library/series-look.ts";
  import { PicksSettle } from "#lib/library/picks-settle.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { PickingWidth } from "#lib/page/picking-width.ts";
  import type { Selection } from "#lib/page/selection.svelte.ts";
  import { marksBooksNotConnected } from "#lib/library/not-connected.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { bookLiftFor } from "#lib/navigation/book-lift.ts";
  import { foundBookReturn } from "#lib/series/found-book.ts";
  import type { GridRows } from "#lib/virtual-grid/grid-keys.ts";
  import VirtualGrid from "#lib/virtual-grid/VirtualGrid.svelte";

  import SectionCover from "./SectionCover.svelte";
  import SectionGap from "./SectionGap.svelte";
  import SectionVolumeCover from "./SectionVolumeCover.svelte";
  import { coversGrid, sectionTileLook } from "./section-tile";
  import {
    type PickKey,
    pickKeysOf,
    type SectionTile,
    tileKey,
  } from "./section-tiles";

  let {
    tiles,
    justRead,
    label,
    isComplete,
    onNearEnd,
    usesStandIns,
    volumePage,
    selection,
    onNotConnected,
    orderedBy,
  }: {
    tiles: readonly SectionTile[];
    justRead?: SeriesBook["id"] | undefined;
    label: string;
    isComplete: boolean;
    onNearEnd: () => void;
    usesStandIns: boolean;
    volumePage: (volume: number) => ResolvedPathname;
    selection: Selection<PickKey> | undefined;
    onNotConnected?: ((book: SeriesBook) => void) | undefined;
    orderedBy?: SortDirection | undefined;
  } = $props();

  const MOST_COVERS_ON_A_PHONE = 12;

  const foundBook = foundBookReturn();
  const { bookLeft } = bookLiftFor(document);
  const platform = currentPlatform();
  const look = sectionTileLook(platform);
  const width = new WindowWidth();
  const grid = $derived(coversGrid(platform, width.current));
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  const pickingWidth = new PickingWidth();
  const framesPicks = $derived(
    phoneOf(platform, pickingWidth.current) === "android",
  );
  const keepsReadMark = $derived(framesPicks && !isAndroidPhone);
  /** A screenful, and as far as the cover of the book just left, which its page shrinks into. */
  const drawnAtFirst = $derived(
    isAndroidPhone
      ? Math.max(
          MOST_COVERS_ON_A_PHONE,
          tiles.findIndex(
            (tile) => tile.kind === "book" && tile.book.id === bookLeft,
          ) + 1,
        )
      : undefined,
  );
  const marksAway = marksBooksNotConnected(platform);
  const pickOrder = () => pickKeysOf(tiles);
  const motion = new AndroidMotion("navigation", pickingWidth);
  const picksSettle = new PicksSettle<PickKey>();

  $effect(() =>
    selection?.watchBeforeChange(() => {
      picksSettle.beforeChange(motion.allowed);
    }),
  );

  function shownCover(book: SeriesBook): ShownCover {
    if (usesStandIns) {
      return { kind: "standIn" };
    }
    return book.cover === null
      ? { kind: "none" }
      : { kind: "picture", path: book.cover, owner: `book:${book.id}` };
  }
</script>

{#snippet cell(tile: SectionTile)}
  {#if tile.kind === "book"}
    <SectionCover
      book={tile.book}
      showsNew={isAndroidPhone && tile.book.isNew}
      showsPages={isAndroidPhone && tile.book.section === "specials"}
      isJustRead={isAndroidPhone &&
        tile.book.id === justRead &&
        tile.book.reading.state === "read"}
      cover={shownCover(tile.book)}
      isStandIn={usesStandIns}
      onNotConnected={marksAway && tile.book.file.kind === "notConnected"
        ? onNotConnected
        : undefined}
      {look}
      {selection}
      marksPicks={!framesPicks}
      {keepsReadMark}
      {picksSettle}
      order={pickOrder}
    />
  {:else if tile.kind === "volume"}
    <SectionVolumeCover
      {tile}
      href={volumePage(tile.volume)}
      cover={shownCover(tile.chapters[0])}
      {look}
      isStandIn={usesStandIns}
      {selection}
      marksPicks={!framesPicks}
      {keepsReadMark}
      {picksSettle}
      order={pickOrder}
    />
  {:else}
    <SectionGap missing={tile.missing} {look} isStandIn={usesStandIns} />
  {/if}
{/snippet}

<div class="contents" data-frames-picks={framesPicks || undefined}>
  <VirtualGrid
    items={tiles}
    key={tileKey}
    {label}
    {isComplete}
    {onNearEnd}
    {orderedBy}
    itemsBeforeMeasuring={drawnAtFirst}
    onRowsReady={(rows: GridRows) => {
      foundBook?.rowsReady(rows);
    }}
    holdsPlace={(tile: SectionTile) => tile.kind !== "gap"}
    {cell}
    style={grid.track}
    class={grid.gap}
    itemClass="min-inline-none"
    trailingGap={isAndroidPhone ? "dropped" : "kept"}
  />
</div>
