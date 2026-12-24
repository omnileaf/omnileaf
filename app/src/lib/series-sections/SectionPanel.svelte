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
  import type { PickedBookCommands } from "#lib/series/picked-books.svelte.ts";
  import { standInBook } from "#lib/series/series-stand-ins.ts";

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
    bookCommands: PickedBookCommands;
    onNotConnected: (book: SeriesBook) => void;
    onPickedCount?: ((count: number | undefined) => void) | undefined;
    children: Snippet;
    phone: PhonePlatform | undefined;
    onClearSearch: () => void;
    onShowAll: () => void;
  } = $props();

  const isSearching = $derived(search.trim() !== "");

  function tilesOf(listed: readonly SeriesBook[], isComplete: boolean) {
    const drawn = usesStandIns ? listed.map(standInBook) : listed;
    const tiles = listedTiles(drawn, isComplete);
    return isSearching
      ? tilesMatching(tiles, search, getLocale(), usesStandIns)
      : tiles;
  }

  function listedTiles(drawn: readonly SeriesBook[], isComplete: boolean) {
    if (section !== "volumes" || shown !== "all") {
      return booksOnly(drawn);
    }
    const tiles = withGaps(drawn, {
      missing: series.missingVolumes,
      direction,
      isComplete,
    });
    return foldsChapterVolumes(phone)
      ? withChapterVolumesFolded(tiles, chapterVolumes.counts, direction)
      : tiles;
  }
</script>

{#if noted !== undefined}
  <SectionNote section={noted} {series} {usesStandIns} />
{/if}
{#if view === "books"}
  {#if books !== undefined}
    {@render children()}
  {/if}
{:else if books?.list.kind === "failed"}
  <p class="text-body text-muted">{m.series_books_failed()}</p>
{:else if books?.list.kind === "loaded" && section !== undefined}
  {@const tiles = tilesOf(books.list.items, books.list.isComplete)}
  {#if books.list.isComplete && tiles.length === 0 && (isSearching || shown !== "all")}
    <NoShownBooks
      {phone}
      {search}
      {shown}
      tab={phone === "android" && series.sections.length > 1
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
      isComplete={books.list.isComplete}
      onNearEnd={() => {
        void books.loadMore();
      }}
      {usesStandIns}
      volumePage={chapterVolumes.pageOf}
      orderedBy={direction}
      {onMark}
      {bookCommands}
      {onNotConnected}
      {onPickedCount}
      onLoadAll={() => books.loadAll()}
    />
  {/key}
{/if}
