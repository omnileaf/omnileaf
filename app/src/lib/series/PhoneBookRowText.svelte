<script lang="ts">
  import {
    ItemContent,
    ItemDescription,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";
  import NotConnectedTag from "#lib/library/NotConnectedTag.svelte";

  import { bookSummary } from "./book-reading";
  import BookMarks from "./BookMarks.svelte";
  import BookProgress from "./BookProgress.svelte";

  let {
    book,
    progress,
    hasTwoLineTitle,
    isNotConnected = false,
    isJustRead = false,
  }: {
    book: SeriesBook;
    progress: "beside" | "below" | "none";
    hasTwoLineTitle: boolean;
    isNotConnected?: boolean;
    isJustRead?: boolean;
  } = $props();

  const summary = $derived(
    isJustRead
      ? book.pageCount === null
        ? m.series_book_read_just_now()
        : m.series_book_read_just_now_pages({ pages: book.pageCount })
      : bookSummary(book),
  );
</script>

<ItemContent class="gap-2xs min-inline-none">
  <span class="flex items-center gap-icon-gap min-inline-none">
    <ItemTitle
      class={[
        "min-inline-none",
        hasTwoLineTitle
          ? "line-clamp-2 wrap-break-word min-block-two-lines"
          : "truncate",
        !isJustRead &&
          (book.reading.state === "read" || isNotConnected) &&
          "text-muted",
      ]}
    >
      {book.title}
    </ItemTitle>
    <BookMarks {book} {isJustRead} />
  </span>
  {#if isNotConnected}
    <ItemDescription
      class={[
        "flex flex-wrap items-center gap-sm",
        isJustRead && "text-native-on-row-current",
      ]}
    >
      <span class="truncate">{summary}</span>
      <NotConnectedTag class="ms-auto" />
    </ItemDescription>
  {:else}
    <ItemDescription
      class={["truncate", isJustRead && "text-native-on-row-current"]}
    >
      {summary}
    </ItemDescription>
  {/if}
  {#if progress === "below"}
    <span class="mbs-xs flex block-progress-thin">
      <BookProgress
        {book}
        class="inline-native-book-progress max-inline-full"
      />
    </span>
  {/if}
</ItemContent>
{#if progress === "beside"}
  <BookProgress {book} class="shrink-0 inline-native-book-progress" />
{/if}
