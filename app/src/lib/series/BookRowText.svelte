<script lang="ts">
  import { IOS_ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import NotConnectedTag from "#lib/library/NotConnectedTag.svelte";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { bookListWords } from "#lib/series-sections/book-number-words.ts";

  import BookMarks from "./BookMarks.svelte";
  import BookProgress from "./BookProgress.svelte";
  import { rowSummary } from "./row-summary.ts";

  let {
    book,
    isNotConnected = false,
  }: { book: SeriesBook; isNotConnected?: boolean } = $props();

  const endsWithTag = $derived(isNotConnected && currentPlatform() === "ios");
</script>

<span
  class={[
    "flex flex-1 flex-col gap-xs py-icon-gap",
    endsWithTag ? "min-inline-book-row-words" : "min-inline-none",
  ]}
>
  <span class="flex items-center gap-icon-gap min-inline-none">
    <span
      class={[
        "truncate text-body font-medium ios:font-regular",
        book.reading.state === "read" || isNotConnected
          ? "text-muted picked:text-foreground"
          : "text-foreground",
      ]}
    >
      {bookListWords(book)}
    </span>
    <BookMarks {book} />
  </span>
  <span
    class={[
      "flex flex-wrap items-center gap-sm text-small text-muted picked:text-foreground",
      IOS_ROW_SUBTITLE_TYPE,
    ]}
  >
    {rowSummary(book)}
    {#if isNotConnected && !endsWithTag}
      <NotConnectedTag class="ms-auto" />
    {/if}
  </span>
  <BookProgress {book} />
</span>
{#if endsWithTag}
  <NotConnectedTag />
{/if}
