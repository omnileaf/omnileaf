<script lang="ts">
  import {
    ItemContent,
    ItemDescription,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import NotConnectedTag from "#lib/library/NotConnectedTag.svelte";

  import { bookSummary, justReadWords } from "./book-reading";
  import BookMarks from "./BookMarks.svelte";
  import BookProgress from "./BookProgress.svelte";
  import JustReadBadge from "./JustReadBadge.svelte";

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
    isJustRead ? justReadWords(book.pageCount) : bookSummary(book),
  );
  const summaryLook = $derived(
    isJustRead ? "wrap-anywhere text-native-on-row-current" : "truncate",
  );
</script>

<ItemContent class="gap-2xs min-inline-none">
  <span
    class={[
      "flex items-center gap-icon-gap min-inline-none",
      isJustRead && "flex-wrap",
    ]}
  >
    <ItemTitle
      class={[
        "max-inline-full min-inline-none",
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
    {#if isJustRead}
      <JustReadBadge />
    {/if}
  </span>
  {#if isNotConnected}
    <ItemDescription
      class={[
        "flex flex-wrap items-center gap-sm",
        isJustRead && "text-native-on-row-current",
      ]}
    >
      <span class={summaryLook}>{summary}</span>
      <NotConnectedTag class="ms-auto" />
    </ItemDescription>
  {:else}
    <ItemDescription class={summaryLook}>{summary}</ItemDescription>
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
