<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    ANDROID_PICKED_ROW,
    ITEM_LOOKS,
    ROW_FOCUS_RING,
  } from "#lib/components/ui/item/looks.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import ListCover from "#lib/library/ListCover.svelte";
  import type { ShownCover } from "#lib/library/series-look.ts";
  import type { ListState } from "#lib/paging/paged-list.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { bookListWords } from "#lib/series-sections/book-number-words.ts";
  import { SECTION_NAMES } from "#lib/series-sections/section-names.ts";
  import {
    DISABLED_ICON,
    DISABLED_ROW,
  } from "#lib/settings/setting-row-look.ts";
  import VirtualGrid from "#lib/virtual-grid/VirtualGrid.svelte";

  import {
    coverBookState,
    type CoverListItem,
    underHeadings,
  } from "./cover-books.ts";

  let {
    list,
    away,
    hasManySections,
    current,
    onChoose,
    onNearEnd,
    onTryAgain,
  }: {
    list: ListState<SeriesBook>;
    /** Books found out of reach since they were listed. */
    away: readonly SeriesBook["id"][];
    hasManySections: boolean;
    /** The book whose pages stand beside the list. */
    current?: SeriesBook["id"] | undefined;
    onChoose: (book: SeriesBook) => void;
    onNearEnd: () => void;
    onTryAgain: () => void;
  } = $props();

  const items = $derived.by((): readonly CoverListItem[] => {
    if (list.kind !== "loaded") {
      return [];
    }
    return hasManySections
      ? underHeadings(list.items)
      : list.items.map((book) => ({ kind: "book", book }));
  });

  function coverOf(book: SeriesBook): ShownCover {
    return book.cover === null
      ? { kind: "none" }
      : { kind: "picture", path: book.cover, owner: `book:${book.id}` };
  }
</script>

{#snippet row(item: CoverListItem)}
  {#if item.kind === "heading"}
    <h2
      class="px-native-row-start pbs-lg pbe-sm text-native-group-heading/native-group-heading font-native-group-heading tracking-native-group-heading text-accent"
    >
      {SECTION_NAMES[item.section]()}
    </h2>
  {:else}
    {const { book } = $derived(item)}
    {const { line, canChoose } = $derived(coverBookState(book, away))}
    {const isCurrent = $derived(book.id === current)}
    <Button
      type="button"
      look="row"
      aria-disabled={!canChoose}
      aria-current={isCurrent ? "true" : undefined}
      data-picked={isCurrent || undefined}
      class={[
        ITEM_LOOKS.row,
        ROW_FOCUS_RING,
        ANDROID_PICKED_ROW,
        current !== undefined && "rounded-android-lg",
        "min-block-native-row-two aria-disabled:cursor-default aria-disabled:hover:bg-transparent",
      ]}
      onclick={() => {
        if (canChoose) {
          onChoose(book);
        }
      }}
    >
      <ListCover
        cover={coverOf(book)}
        {coverUrl}
        class={[
          "rounded-native-cover border-0 block-cover-thumb",
          !canChoose && DISABLED_ICON,
        ]}
      />
      <span
        class={[
          "flex flex-1 flex-col min-inline-none",
          !canChoose && DISABLED_ROW,
        ]}
      >
        <span data-slot="item-title">{bookListWords(book)}</span>
        {#if line !== undefined}
          <span data-slot="item-description" class="text-muted">{line}</span>
        {/if}
      </span>
    </Button>
  {/if}
{/snippet}

{#if list.kind === "failed"}
  <div class="flex flex-col items-start gap-sm px-lg py-sm">
    <p role="alert" class="text-body">{m.series_books_failed()}</p>
    <Button type="button" variant="secondary" onclick={onTryAgain}>
      {m.library_try_again()}
    </Button>
  </div>
{:else}
  <VirtualGrid
    {items}
    key={(item: CoverListItem) =>
      item.kind === "heading" ? item.section : item.book.id}
    label={m.cover_books()}
    isComplete={list.kind === "loaded" && list.isComplete}
    {onNearEnd}
    isHeading={({ kind }: CoverListItem) => kind === "heading"}
    cell={row}
    class="grid-cols-1"
    itemClass="min-inline-none"
    trailingGap="dropped"
  />
{/if}
