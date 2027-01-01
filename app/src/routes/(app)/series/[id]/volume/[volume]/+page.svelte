<script lang="ts">
  import { marksGroupedGround } from "#lib/page/page-marks.ts";
  import { onMount, untrack } from "svelte";

  import { afterNavigate, beforeNavigate, invalidate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { navigating } from "$app/state";
  import {
    commands,
    type ReadMark,
    type SeriesBook,
    type SeriesBookListing,
  } from "#lib/ipc/bindings.ts";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import FindFolderSheet from "#lib/library/FindFolderSheet.svelte";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import { noticeNotConnected } from "#lib/library/missing-folder-notices.ts";
  import { noticingFolderFinder } from "#lib/library/noticing-folder-finder.ts";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import { getBackGoesUp } from "#lib/navigation/back-goes-up.ts";
  import { getReaderReturns } from "#lib/navigation/reader-returns.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { IPHONE_GROUND_TO_THE_END } from "#lib/page/plates.ts";
  import { phoneOf } from "#lib/page/platform.ts";
  import {
    sayNotShown,
    showBookFile,
    showFolderLabel,
  } from "#lib/page/show-file.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { bookWords } from "#lib/series-sections/book-number-words.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { EVERY_BOOK_IN_ORDER } from "#lib/series/book-listing.ts";
  import { volumeBooksHeading } from "#lib/series/books-heading.ts";
  import {
    type ContinueProgress,
    VOLUME_CONTINUE_WORDS,
  } from "#lib/series/continue-card.ts";
  import ContinueCard from "#lib/series/ContinueCard.svelte";
  import {
    keptBooksReadTo,
    listedSeriesBooks,
  } from "#lib/series/listed-series-books.svelte.ts";
  import { VOLUME_MARK_ALL_WORDS } from "#lib/series/mark-all-words.ts";
  import { markEveryBook } from "#lib/series/mark-every-book.ts";
  import { type LeftReading, leftReading } from "#lib/reader/left-reading.ts";
  import { READER_ROUTE_ID } from "#lib/reader/reader-route.ts";
  import { readingReportsFor } from "#lib/reader/reading-report.ts";
  import {
    FoundBookReturn,
    setFoundBookReturn,
  } from "#lib/series/found-book.ts";
  import { SeriesView } from "#lib/series/series-view.svelte.ts";
  import { getReaderBookmarks } from "#lib/reader/reader-bookmarks.svelte.ts";
  import {
    BookAcknowledgement,
    setBookAcknowledgement,
  } from "#lib/series/book-acknowledgement.svelte.ts";
  import { seriesBookCommands } from "#lib/series/series-book-commands.ts";
  import { SERIES_OVERVIEW } from "#lib/series/series-overview.ts";
  import { volumeKey } from "#lib/series/series-return.ts";
  import {
    shownVolumeName,
    standInBook,
    standInOverview,
    standInVolume,
  } from "#lib/series/series-stand-ins.ts";
  import SeriesBar from "#lib/series/SeriesBar.svelte";
  import SeriesBooks from "#lib/series/SeriesBooks.svelte";
  import { watchTitleUnderBar } from "#lib/page/title-under-bar.ts";
  import VolumeAbout from "#lib/series/VolumeAbout.svelte";
  import type { ListingChange } from "#lib/series-sections/section-listing.ts";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const backGoesUp = getBackGoesUp();
  const notices = getNotices();
  const screenshotMode = getScreenshotMode();
  const seriesId = $derived(data.overview.id);
  const volumeNumber = $derived(data.volume.volume);
  const shownKey = $derived(volumeKey(seriesId, volumeNumber));
  const volumeReturn = getReaderReturns().volume;
  const returned = untrack(() => volumeReturn.take(navigating.type, shownKey));
  setFoundBookReturn(new FoundBookReturn(returned?.screen.foundBook));
  const view = returned?.screen.view ?? new SeriesView();
  let chosen: { volume: string; change: ListingChange } | undefined = $state(
    returned === undefined
      ? undefined
      : untrack(() => ({
          volume: shownKey,
          change: returned.screen.chosen,
        })),
  );
  const chosenHere = $derived(chosen?.volume === shownKey ? chosen.change : {});
  const everyChapter: SeriesBookListing = $derived({
    ...EVERY_BOOK_IN_ORDER,
    volume: volumeNumber,
  });
  const listing: SeriesBookListing = $derived({
    ...EVERY_BOOK_IN_ORDER,
    ...chosenHere,
    volume: volumeNumber,
  });
  const listedBooks = listedSeriesBooks(
    () => seriesId,
    () => listing,
    returned === undefined
      ? undefined
      : keptBooksReadTo(returned.screen.books, returned.booksLeft),
    readingReportsFor(document).settled,
  );
  beforeNavigate(({ to }) => {
    const kept = listedBooks.kept();
    if (to?.route.id === READER_ROUTE_ID && kept !== undefined) {
      volumeReturn.keep(shownKey, {
        overview: data.overview,
        volume: data.volume,
        books: kept,
        chosen: chosenHere,
        ...view.onTheWayBack(data.appInfo.platform, to),
      });
    }
  });
  const books = $derived(listedBooks.pages);
  const overview = $derived(
    screenshotMode.isOn ? standInOverview(data.overview) : data.overview,
  );
  const volume = $derived(
    screenshotMode.isOn ? standInVolume(data.volume) : data.volume,
  );
  const volumeName = $derived(
    shownVolumeName(data.volume, screenshotMode.isOn),
  );
  const progress: ContinueProgress = $derived({ ...volume, secondsLeft: null });
  const width = new WindowWidth();
  const isWide = $derived(width.current === "expanded");
  const isAndroidPhone = $derived(
    phoneOf(data.appInfo.platform, width.current) === "android",
  );
  const cover = $derived(
    (screenshotMode.isOn ? standInLook : realLook)(
      {
        ...data.overview,
        cover: data.volume.cover,
      },
      `volume:${seriesId}:${String(data.volume.volume)}`,
    ).cover,
  );
  let isUpNextStale = $state(untrack(() => data.isKept));
  let barHeight = $state(0);
  let isTitleUnderBar = $state(false);

  async function leaveIfGone(): Promise<boolean> {
    const left = await commands.seriesVolume(seriesId, volumeNumber);
    const isGone = left.status === "ok" && left.data === null;
    if (isGone) {
      await backGoesUp.followLinkTo(
        resolve("/(app)/series/[id]", { id: seriesId }),
      );
    }
    return isGone;
  }

  async function readAgainOrLeave(): Promise<void> {
    if (!(await leaveIfGone())) {
      void invalidate(SERIES_OVERVIEW);
      void books?.load();
    }
  }

  /** The chapter just closed may not be saved yet, and the volume would still name it as the next one. */
  async function catchUp(): Promise<void> {
    await readingReportsFor(document).settled;
    if (!(await leaveIfGone())) {
      await invalidate(SERIES_OVERVIEW);
      isUpNextStale = false;
    }
  }

  function readAgain(): void {
    void readAgainOrLeave();
  }

  const acknowledgement = new BookAcknowledgement(() => books?.list);
  setBookAcknowledgement(acknowledgement);
  let left = $state.raw<LeftReading>();
  afterNavigate(({ complete, shallow }) => {
    if (!shallow) {
      left = leftReading.get(complete);
      leftReading.delete(complete);
    }
  });

  $effect(() => {
    const reading = left;
    if (reading === undefined || !isAndroidPhone) {
      return;
    }
    let isHere = true;
    void reading.reported.then((saved) => {
      if (isHere && saved) {
        acknowledgement.onceReturned(reading);
        readAgain();
      }
    });
    return () => {
      isHere = false;
    };
  });

  const bookCommands = seriesBookCommands({
    bookmarks: getReaderBookmarks(),
    listed: () => books?.list,
    notices,
    readAgain,
    onMarked: (picked) => {
      acknowledgement.onceMarked(picked);
    },
  });

  const folderFinder = noticingFolderFinder(
    notices,
    () => {
      readAgain();
      return Promise.resolve();
    },
    () => screenshotMode.isOn,
  );

  function findBookFolder(book: SeriesBook): void {
    void folderFinder.findFrom(commands.bookMissingFolder(book.id));
  }

  function sayBookNotConnected(book: SeriesBook): void {
    noticeNotConnected(notices, bookWords(book), () => {
      findBookFolder(book);
    });
  }

  function markAll(read: ReadMark): Promise<void> {
    return markEveryBook(
      {
        series: seriesId,
        listing: everyChapter,
        mark: bookCommands.markWithUndo,
        notices,
      },
      read,
    );
  }

  async function showChapterFolder(): Promise<void> {
    const first = await commands.seriesBooks(seriesId, everyChapter, null);
    const chapter = first.status === "ok" ? first.data.books[0] : undefined;
    if (chapter === undefined) {
      sayNotShown(notices);
      return;
    }
    showBookFile(chapter.id, notices);
  }

  function choose(change: ListingChange): void {
    chosen = { volume: shownKey, change: { ...chosenHere, ...change } };
    listedBooks.startAgain();
  }

  $effect(() => {
    if (barHeight === 0) {
      return undefined;
    }
    return watchTitleUnderBar(barHeight, (isUnder) => {
      isTitleUnderBar = isUnder;
    });
  });

  onMount(() => {
    if (isUpNextStale) {
      void catchUp();
    }
    return listenForLibraryChanges(readAgain, (error: unknown) => {
      reportError(error);
    });
  });
</script>

<div
  {@attach marksGroupedGround}
  data-ground="grouped"
  class={[
    "@container relative isolate -me-page-end -mbs-page-top flex flex-1 flex-col pe-page-end max-medium:-ms-page-start max-medium:ps-page-start medium:-ms-gutter medium:ps-gutter touch:bg-native-grouped-ground",
    IPHONE_GROUND_TO_THE_END,
  ]}
>
  <SeriesBar
    title={volumeName}
    {isTitleUnderBar}
    bind:height={barHeight}
    onMarkAll={isAndroidPhone ? markAll : undefined}
    onLabel={undefined}
    onEditDetails={undefined}
    showFolder={{
      label: showFolderLabel(data.appInfo.platform),
      onShow: isAndroidPhone
        ? () => {
            void showChapterFolder();
          }
        : undefined,
    }}
    backToSeries={overview}
    restingPlacement="folded"
    markWords={VOLUME_MARK_ALL_WORDS}
  />
  <div class="flex flex-col gap-xl max-expanded:mbs-sm">
    {#snippet continueReading()}
      <ContinueCard
        {progress}
        words={VOLUME_CONTINUE_WORDS}
        {cover}
        {coverUrl}
        {isWide}
        onFind={findBookFolder}
        isWaiting={isUpNextStale}
      />
    {/snippet}
    <VolumeAbout
      title={volumeName}
      series={overview}
      {volume}
      {cover}
      {coverUrl}
      underHead={isAndroidPhone ? continueReading : undefined}
    />
    {#if !isAndroidPhone}
      {@render continueReading()}
    {/if}
    {#if books?.list.kind === "failed"}
      <p class="text-body text-muted">{m.series_books_failed()}</p>
    {:else if books?.list.kind === "loaded"}
      <div class="contents" data-place-rows>
        <SeriesBooks
          books={screenshotMode.isOn
            ? books.list.items.map(standInBook)
            : books.list.items}
          sections={[]}
          seriesTitle={overview.title}
          heading={volumeBooksHeading(data.volume)}
          hasShownChoices={false}
          {listing}
          onListing={choose}
          orderedBy={listedBooks.shownDirection}
          isComplete={books.list.isComplete}
          onNearEnd={() => {
            void books.loadMore();
          }}
          onLoadAll={() => books.loadAll()}
          onMark={bookCommands.mark}
          onMarkWithUndo={bookCommands.markWithUndo}
          onBookmark={bookCommands.bookmark}
          onRemoveBookmarks={bookCommands.removeBookmarks}
          onRemove={bookCommands.remove}
          onShowInFolder={bookCommands.showFile}
          onNotConnected={sayBookNotConnected}
          onFindFolder={findBookFolder}
          platform={data.appInfo.platform}
          usesStandIns={screenshotMode.isOn}
          {view}
        />
      </div>
    {/if}
  </div>
</div>

<FindFolderSheet finder={folderFinder} platform={data.appInfo.platform} />
