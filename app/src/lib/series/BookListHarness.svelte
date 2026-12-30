<script lang="ts">
  import type { PhonePlatform } from "#lib/page/platform.ts";
  import { Selection } from "#lib/page/selection.svelte.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";

  import BookList from "./BookList.svelte";
  import {
    SwipeActionsSetting,
    setSwipeActionsSetting,
  } from "./swipe-actions.svelte.ts";

  let {
    phone,
    books,
    onNotConnected = () => undefined,
    onStartPicking = () => undefined,
    onSwiped = () => undefined,
    onFindFolder,
  }: {
    phone: PhonePlatform | undefined;
    books: readonly SeriesBook[];
    onNotConnected?: (book: SeriesBook) => void;
    onStartPicking?: (book: SeriesBook) => void;
    onSwiped?: (book: SeriesBook) => void;
    onFindFolder?: (book: SeriesBook) => void;
  } = $props();

  setSwipeActionsSetting(new SwipeActionsSetting(undefined));
  const selection = new Selection<SeriesBook["id"]>();
</script>

<main>
  <BookList
    {phone}
    {books}
    rows="books"
    seriesTitle="Sample Series 04"
    hasTwoLineTitles={false}
    usesStandIns={false}
    isComplete
    onNearEnd={() => undefined}
    {selection}
    {onStartPicking}
    onPickedNone={() => undefined}
    onMark={() => undefined}
    {onSwiped}
    {onNotConnected}
    {onFindFolder}
  />
</main>
