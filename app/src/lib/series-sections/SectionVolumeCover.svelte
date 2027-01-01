<script lang="ts">
  import type { ResolvedPathname } from "$app/types";
  import { cn } from "#lib/components/cn.ts";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import CoverImage from "#lib/library/CoverImage.svelte";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import PickableLink from "#lib/library/PickableLink.svelte";
  import type { PicksSettle } from "#lib/library/picks-settle.ts";
  import SelectionMark from "#lib/library/SelectionMark.svelte";
  import type { ShownCover } from "#lib/library/series-look.ts";
  import type { Selection } from "#lib/page/selection.svelte.ts";
  import { ROW_PROGRESS } from "#lib/series/row-progress.ts";

  import type { SectionTileLook } from "./section-tile";
  import { type PickKey, type SectionTile, volumeKey } from "./section-tiles";
  import {
    volumeProgressOf,
    volumeTileMeta,
    volumeTileName,
  } from "./volume-tile-words";

  let {
    tile,
    href,
    cover,
    look,
    isStandIn,
    selection,
    marksPicks,
    keepsReadMark,
    picksSettle,
    order,
  }: {
    tile: Extract<SectionTile, { kind: "volume" }>;
    href: ResolvedPathname;
    cover: ShownCover;
    look: SectionTileLook;
    isStandIn: boolean;
    selection: Selection<PickKey> | undefined;
    marksPicks: boolean;
    /** Whether a read volume keeps its tick while covers are being picked. */
    keepsReadMark: boolean;
    picksSettle: PicksSettle<PickKey>;
    order: () => readonly PickKey[];
  } = $props();

  const key = $derived(volumeKey(tile.volume));
  const title = $derived(volumeTileName(tile, isStandIn));
  const meta = $derived(
    tile.counts === undefined ? undefined : volumeTileMeta(tile.counts),
  );
  const progress = $derived(
    tile.counts === undefined ? undefined : volumeProgressOf(tile.counts),
  );
  const isRead = $derived(
    tile.counts !== undefined &&
      tile.counts.readCount === tile.counts.bookCount,
  );
  const isSelecting = $derived(selection?.isSelecting === true);
  const isPicked = $derived(selection?.has(key) === true);
</script>

<div data-pick-key={key} class={look.cell}>
  <PickableLink
    id={key}
    {href}
    {title}
    {selection}
    {order}
    data-volume-link
    class={look.link}
  >
    <span
      {@attach picksSettle.cover(key)}
      class={[look.cover, isPicked && look.pickedCover]}
    >
      <CoverImage {cover} {coverUrl} />
      {#if isSelecting && marksPicks}
        <SelectionMark
          isOn={isPicked}
          class={look.mark}
          onClass={look.markOn}
          offClass={look.markOff}
        />
      {:else if isRead && (!isSelecting || keepsReadMark)}
        <span data-read-mark aria-hidden="true" class={look.readMark}>
          <Icon name="check" size={look.readCheckSize} />
        </span>
      {/if}
    </span>
    <span aria-hidden="true" class={look.progressRow}>
      {#if progress !== undefined}
        <Progress
          aria-label={meta}
          max={progress.total}
          value={progress.read}
          class={cn(ROW_PROGRESS, "inline-full")}
        />
      {/if}
    </span>
    <span class={look.caption}>
      <span class={look.title}>{title}</span>
      {#if meta !== undefined}
        <span class={look.meta}>{meta}</span>
      {/if}
    </span>
  </PickableLink>
</div>
