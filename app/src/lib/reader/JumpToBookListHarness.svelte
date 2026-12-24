<script lang="ts">
  import { untrack } from "svelte";

  import type { Platform, SeriesBook } from "#lib/ipc/bindings.ts";

  import JumpToBookList from "./JumpToBookList.svelte";
  import { ReaderChrome, setReaderChrome } from "./reader-chrome.svelte.ts";

  let {
    platform,
    currentTitle,
    bookCount = 3,
  }: {
    platform: Platform;
    currentTitle?: string | undefined;
    bookCount?: number;
  } = $props();

  setReaderChrome(untrack(() => new ReaderChrome(platform)));

  function bookWith(
    position: number,
    reading: SeriesBook["reading"],
    isBookmarked: boolean,
  ): SeriesBook {
    return {
      id: `0190a3e4-0000-8000-8000-${String(position).padStart(12, "0")}` as SeriesBook["id"],
      position,
      title: `Volume ${String(position)}`,
      ownTitle: null,
      cover: null,
      addedAtMs: 0,
      reading,
      pageCount: 188,
      isBookmarked,
      isFirstPageBookmarked: isBookmarked,
      isNew: false,
      file: { kind: "present" },
      kind: "volume",
      numbers: { first: position, last: position },
      volume: null,
      section: null,
    };
  }

  const started = {
    ...bookWith(2, { state: "started", page: 14 }, false),
    ownTitle: untrack(() => currentTitle ?? null),
  };
  const books = [
    bookWith(1, { state: "read" }, true),
    started,
    ...Array.from({ length: untrack(() => bookCount) - 2 }, (_, index) =>
      bookWith(index + 3, { state: "notStarted" }, false),
    ),
  ];

  function nothing(): void {}
</script>

<JumpToBookList
  {books}
  current={started.id}
  currentPage={14}
  onClose={nothing}
/>
