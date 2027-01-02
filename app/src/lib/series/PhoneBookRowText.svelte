<script lang="ts">
  import {
    ItemContent,
    ItemDescription,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import NotConnectedTag from "#lib/library/NotConnectedTag.svelte";
  import { isIpad } from "#lib/page/breakpoints.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { bookListWords } from "#lib/series-sections/book-number-words.ts";

  import { bookAcknowledgement } from "./book-acknowledgement.svelte.ts";
  import { justReadWords, progressOf } from "./book-reading";
  import BookMarks from "./BookMarks.svelte";
  import BookProgress from "./BookProgress.svelte";
  import JustReadBadge from "./JustReadBadge.svelte";
  import { rowSummary } from "./row-summary.ts";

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

  const acknowledgement = bookAcknowledgement();
  const summary = $derived(
    isJustRead ? justReadWords(book.pageCount) : rowSummary(book),
  );
  const endsWithTag = $derived(isNotConnected && currentPlatform() === "ios");
  const progressPlace = $derived(
    endsWithTag && progress === "beside" ? "below" : progress,
  );
  const hasStrip = $derived(
    progressPlace === "below" && progressOf(book) !== undefined,
  );
  const summaryLook = $derived([
    isJustRead || isIpad() ? "wrap-anywhere" : "truncate",
    isJustRead && "text-native-on-row-current",
  ]);
</script>

<ItemContent
  class={[
    "gap-2xs android:gap-none android:py-xs",
    endsWithTag ? "min-inline-book-row-words" : "min-inline-none",
  ]}
>
  <span
    class={[
      "flex items-center gap-icon-gap min-inline-none android:gap-sm",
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
      {bookListWords(book)}
    </ItemTitle>
    <BookMarks {book} {isJustRead} />
    {#if isJustRead}
      <JustReadBadge />
    {/if}
  </span>
  {#if isNotConnected && !endsWithTag}
    <ItemDescription
      class={[
        "flex flex-wrap items-center gap-sm",
        isJustRead && "text-native-on-row-current",
      ]}
    >
      <span {@attach acknowledgement?.words(book.id)} class={summaryLook}>
        {summary}
      </span>
      <NotConnectedTag class="ms-auto" />
    </ItemDescription>
  {:else}
    <ItemDescription
      {@attach acknowledgement?.words(book.id)}
      class={summaryLook}
    >
      {summary}
    </ItemDescription>
  {/if}
  {#if hasStrip}
    <span
      {@attach acknowledgement?.words(book.id)}
      class="mbs-sm flex block-progress-thin"
    >
      <BookProgress
        {book}
        class="inline-native-book-progress max-inline-full"
      />
    </span>
  {/if}
</ItemContent>
{#if progressPlace === "beside"}
  <BookProgress {book} class="shrink-0 inline-native-book-progress" />
{/if}
{#if endsWithTag}
  <NotConnectedTag />
{/if}
