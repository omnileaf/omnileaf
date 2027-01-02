<script lang="ts">
  import { SvelteMap, SvelteSet } from "svelte/reactivity";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { CoverPage } from "#lib/ipc/bindings.ts";
  import { omniUrl } from "#lib/omni/omni-url.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { AskedImages } from "#lib/reader/asked-images.svelte.ts";
  import { thumbnailLoads } from "#lib/reader/image-loads.svelte.ts";
  import VirtualGrid from "#lib/virtual-grid/VirtualGrid.svelte";

  import {
    COVER_PAGES_LOOK,
    type CoverPagesPlace,
  } from "./change-cover-look.ts";

  type Thumbnail = "wide" | "upright" | "failed";

  interface Cell {
    readonly index: number;
    /** Absent while the book's pages are still being listed. */
    readonly page: CoverPage | undefined;
  }

  let {
    pages,
    count,
    place,
    onChoose,
  }: {
    pages: readonly CoverPage[] | undefined;
    /** How many pages the book is known to have before they are listed. */
    count: number | null;
    place: CoverPagesPlace;
    onChoose: (path: CoverPage["path"]) => void;
  } = $props();

  const UNKNOWN_COUNT = 12;
  const PICTURE_ICON_SIZE = 24;

  const cells = $derived.by((): readonly Cell[] =>
    pages === undefined
      ? Array.from({ length: count ?? UNKNOWN_COUNT }, (_, index) => ({
          index,
          page: undefined,
        }))
      : pages.map((page, index) => ({ index, page })),
  );
  const asked = new AskedImages(thumbnailLoads);
  const drawn = new SvelteSet<number>();
  const shown = new SvelteMap<number, Thumbnail>();

  $effect(() => {
    asked.askFor([...drawn].toSorted((one, other) => one - other));
  });

  function asksFor(index: number) {
    return () => {
      drawn.add(index);
      return () => {
        drawn.delete(index);
      };
    };
  }

  function shapeOf({
    naturalWidth,
    naturalHeight,
  }: HTMLImageElement): Thumbnail {
    return naturalWidth > naturalHeight ? "wide" : "upright";
  }

  function labelOf(index: number): string {
    const page = index + 1;
    switch (shown.get(index)) {
      case "failed":
        return m.cover_page_failed({ page });
      case "wide":
        return m.cover_page_double({ page });
      case "upright":
      case undefined:
        return m.reader_page({ page });
    }
  }
</script>

{#snippet cell({ index, page }: Cell)}
  {const isFailed = $derived(shown.get(index) === "failed")}
  <button
    type="button"
    aria-label={labelOf(index)}
    aria-disabled={page === undefined || isFailed}
    class="group/page flex flex-col gap-sm text-center outline-none inline-full"
    onclick={() => {
      if (page !== undefined && !isFailed) {
        onChoose(page.path);
      }
    }}
  >
    <span
      data-cover-page
      class="relative grid aspect-cover place-items-center overflow-hidden rounded-native-cover bg-native-card text-muted inline-full group-focus-visible/page:focus-ring"
    >
      {#if isFailed}
        <Icon name="image-off" size={PICTURE_ICON_SIZE} />
      {:else if page !== undefined}
        <img
          {@attach asksFor(index)}
          {@attach asked.freshImage(index)}
          {@attach asked.loadWhenAsked(index, omniUrl(page.thumbnail), () => {
            shown.set(index, "failed");
          })}
          alt=""
          decoding="async"
          draggable="false"
          class="absolute inset-none object-contain block-full inline-full"
          onload={(event) => {
            if (event.currentTarget instanceof HTMLImageElement) {
              shown.set(index, shapeOf(event.currentTarget));
            }
          }}
          onerror={() => {
            shown.set(index, "failed");
          }}
        />
      {/if}
    </span>
    <span
      aria-hidden="true"
      class="text-native-tile-title/native-tile-title font-native-tile-title tracking-native-tile-title"
    >
      {index + 1}
    </span>
  </button>
{/snippet}

<VirtualGrid
  items={cells}
  key={({ index }: Cell) => String(index)}
  label={m.cover_pages()}
  isComplete
  {cell}
  class={COVER_PAGES_LOOK[place]}
  itemClass="min-inline-none"
  trailingGap="dropped"
/>
