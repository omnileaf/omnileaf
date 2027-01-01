<script lang="ts">
  import type { Snippet } from "svelte";

  import type {
    BookSection,
    BooksShown,
    ReadMark,
    SeriesBook,
    SortDirection,
  } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import type { PhonePlatform } from "#lib/page/platform.ts";
  import NoShownBooks from "#lib/series/NoShownBooks.svelte";
  import type { CoverBookCommands } from "#lib/series/picked-books.svelte.ts";

  import { type ChapterVolumes, foldsChapterVolumes } from "./chapter-volumes";
  import type { ListedBooks } from "./listed-books";
  import PickedCovers from "./PickedCovers.svelte";
  import type { SectionView } from "./section-listing";
  import { SECTION_NAMES } from "./section-names";
  import { tilesMatching } from "./section-search";
  import type { NotedSeries } from "./section-note";
  import SectionNote from "./SectionNote.svelte";
  import {
    booksOnly,
    withChapterVolumesFolded,
    withGaps,
  } from "./section-tiles";

  let {
    section,
    noted,
    view,
    series,
    chapterVolumes,
    direction,
    shown,
    search,
    books,
    justRead,
    usesStandIns,
    onMark,
    bookCommands,
    onNotConnected,
    onPickedCount,
    children,
    phone,
    emptyLook,
    onClearSearch,
    onShowAll,
  }: {
    section: BookSection | undefined;
    noted: BookSection | undefined;
    view: SectionView;
    series: NotedSeries;
    chapterVolumes: ChapterVolumes;
    direction: SortDirection;
    shown: BooksShown;
    search: string;
    books: ListedBooks | undefined;
    justRead?: SeriesBook["id"] | undefined;
    usesStandIns: boolean;
    onMark: (picked: SeriesBook["id"][], read: ReadMark) => Promise<boolean>;
    bookCommands: CoverBookCommands;
    onNotConnected: (book: SeriesBook) => void;
    onPickedCount?: ((count: number | undefined) => void) | undefined;
    children: Snippet;
    phone: PhonePlatform | undefined;
    emptyLook: PhonePlatform | undefined;
    onClearSearch: () => void;
    onShowAll: () => void;
  } = $props();

  const isSearching = $derived(search.trim() !== "");
  let foldHeldWhilePicking: boolean | undefined = $state();
  const foldsVolumes = $derived(
    foldHeldWhilePicking ?? foldsChapterVolumes(phone),
  );

  function holdFoldWhilePicking(isPicking: boolean): void {
    foldHeldWhilePicking = isPicking ? foldsVolumes : undefined;
  }

  const loaded = $derived(
    books?.list.kind === "loaded" ? books.list : undefined,
  );
  const isComplete = $derived(loaded?.isComplete ?? true);
  const tiles = $derived(
    loaded === undefined ? [] : tilesOf(loaded.items, loaded.isComplete),
  );

  function tilesOf(listed: readonly SeriesBook[], isComplete: boolean) {
    const tiles = listedTiles(listed, isComplete);
    return isSearching
      ? tilesMatching(tiles, search, getLocale(), usesStandIns)
      : tiles;
  }

  function listedTiles(listed: readonly SeriesBook[], isComplete: boolean) {
    if (section !== "volumes" || shown !== "all") {
      return booksOnly(listed);
    }
    const tiles = withGaps(listed, {
      missing: series.missingVolumes,
      direction,
      isComplete,
    });
    return foldsVolumes
      ? withChapterVolumesFolded(tiles, chapterVolumes.counts, direction)
      : tiles;
  }
</script>

{#if noted !== undefined}
  <SectionNote
    section={noted}
    {series}
    {usesStandIns}
    hasGapTiles={view === "covers"}
  />
{/if}
{#if view === "books"}
  {#if books !== undefined}
    {@render children()}
  {/if}
{:else if books?.list.kind === "failed"}
  <p class="text-body text-muted">{m.series_books_failed()}</p>
{:else if books?.list.kind === "loaded" && section !== undefined}
  {#if isComplete && tiles.length === 0 && (isSearching || shown !== "all")}
    <NoShownBooks
      phone={emptyLook}
      {search}
      {shown}
      tab={emptyLook === "android" && series.sections.length > 1
        ? section
        : undefined}
      {onClearSearch}
      {onShowAll}
    />
  {/if}
  {#key section}
    <PickedCovers
      {tiles}
      {justRead}
      label={SECTION_NAMES[section]()}
      {isComplete}
      onNearEnd={() => {
        void books.loadMore();
      }}
      {usesStandIns}
      volumePage={chapterVolumes.pageOf}
      volumeBooks={chapterVolumes.booksOf}
      orderedBy={direction}
      {onMark}
      {bookCommands}
      {onNotConnected}
      {onPickedCount}
      onPicking={holdFoldWhilePicking}
      onLoadAll={() => books.loadAll()}
    />
  {/key}
{/if}
