<script lang="ts">
  import { IOS_ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import NotConnectedTag from "#lib/library/NotConnectedTag.svelte";
  import { bookListWords } from "#lib/series-sections/book-number-words.ts";

  import { bookSummary } from "./book-reading";
  import BookMarks from "./BookMarks.svelte";
  import BookProgress from "./BookProgress.svelte";

  let {
    book,
    isNotConnected = false,
  }: { book: SeriesBook; isNotConnected?: boolean } = $props();
</script>

<span class="flex flex-1 flex-col gap-xs py-icon-gap min-inline-none">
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
    {bookSummary(book)}
    {#if isNotConnected}
      <NotConnectedTag class="ms-auto" />
    {/if}
  </span>
  <BookProgress {book} />
</span>
