<script lang="ts">
  import { marksGroupedGround } from "#lib/page/page-marks.ts";
  import { CircleAlert, FolderSearch, RefreshCw, Unplug } from "@lucide/svelte";
  import { onMount, tick, untrack } from "svelte";

  import {
    afterNavigate,
    beforeNavigate,
    goto,
    invalidate,
  } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { navigating } from "$app/state";
  import type { ResolvedPathname } from "$app/types";
  import {
    type AdultTreatment,
    commands,
    type Platform,
    type ReadMark,
    type SeriesBook,
    type SeriesBookListing,
    type SeriesDetailSources,
    type SeriesOverview,
  } from "#lib/ipc/bindings.ts";
  import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbPage,
    BreadcrumbSeparator,
  } from "#lib/components/ui/breadcrumb/index.ts";
  import ChangeCover from "#lib/change-cover/ChangeCover.svelte";
  import { CoverChange } from "#lib/change-cover/cover-change.svelte.ts";
  import { coverSeriesOf } from "#lib/change-cover/cover-series.ts";
  import { focusWayIn } from "#lib/change-cover/return-focus.ts";
  import { setsSeriesCover } from "#lib/change-cover/set-series-cover.ts";
  import { coverUrl, pictureOf } from "#lib/library/cover-url.ts";
  import {
    listenForLibraryChanges,
    listenForReadingSaved,
  } from "#lib/library/library-changes.ts";
  import {
    realLook,
    seriesCoverOwner,
    type ShownCover,
    standInLook,
  } from "#lib/library/series-look.ts";
  import { shownCovers } from "#lib/library/shown-covers.ts";
  import { AndroidPhoneEitherWay } from "#lib/page/android-phone-either-way.svelte.ts";
  import { isIpad, WindowWidth } from "#lib/page/breakpoints.ts";
  import { phoneAction } from "#lib/page/action-group.ts";
  import EmptyState from "#lib/page/EmptyState.svelte";
  import PageToolbar from "#lib/page/PageToolbar.svelte";
  import { IOS_GROUND_TO_THE_END } from "#lib/page/plates.ts";
  import { phoneOf } from "#lib/page/platform.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { variantClasses } from "#lib/components/ui/button/looks.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import FindFolderSheet from "#lib/library/FindFolderSheet.svelte";
  import { getEveryFolderRescan } from "#lib/library/coalesced-rescan.ts";
  import { checkFolderAgain } from "#lib/library/folder-check.ts";
  import { noticeNotConnected } from "#lib/library/missing-folder-notices.ts";
  import { marksBooksNotConnected } from "#lib/library/not-connected.ts";
  import { noticingFolderFinder } from "#lib/library/noticing-folder-finder.ts";
  import { rescanFolderReportingFailure } from "#lib/library/rescan-folder.ts";
  import { booksByKind, countsByKind } from "#lib/series/books-by-kind.ts";
  import RelatedSeries from "#lib/series/RelatedSeries.svelte";
  import SeriesNotFound from "#lib/series/SeriesNotFound.svelte";
  import SeriesSkeleton from "#lib/series/SeriesSkeleton.svelte";
  import SeriesWithoutBooks from "#lib/series/SeriesWithoutBooks.svelte";
  import { MAY_LAPSE, noticeFailureOf } from "#lib/notices/notice-failure.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { bookWords } from "#lib/series-sections/book-number-words.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import {
    type ContinuePlace,
    countedByVolumes,
    SERIES_CONTINUE_WORDS,
  } from "#lib/series/continue-card.ts";
  import { type LeftReading, leftReading } from "#lib/reader/left-reading.ts";
  import { READER_ROUTE_ID } from "#lib/reader/reader-route.ts";
  import {
    BookAcknowledgement,
    setBookAcknowledgement,
  } from "#lib/series/book-acknowledgement.svelte.ts";
  import { seriesReadingDirection } from "#lib/reader/reading-direction.svelte.ts";
  import ContinueCard from "#lib/series/ContinueCard.svelte";
  import { listReadSeriesFolder } from "#lib/series/list-read-series-folder.svelte.ts";
  import {
    keptBooksReadTo,
    listedSeriesBooks,
  } from "#lib/series/listed-series-books.svelte.ts";
  import { focusPageHeading } from "#lib/navigation/page-heading.ts";
  import { takeAskToEditDetails } from "#lib/series/asked-to-edit.ts";
  import {
    SERIES_OVERVIEW,
    type SeriesShown,
  } from "#lib/series/series-overview.ts";
  import { getReaderReturns } from "#lib/navigation/reader-returns.ts";
  import {
    FoundBookReturn,
    setFoundBookReturn,
  } from "#lib/series/found-book.ts";
  import { SeriesView } from "#lib/series/series-view.svelte.ts";
  import { readingReportsFor } from "#lib/reader/reading-report.ts";
  import { EVERY_BOOK_IN_ORDER } from "#lib/series/book-listing.ts";
  import type { BooksControls } from "#lib/series/books-controls.ts";
  import SeriesBooks from "#lib/series/SeriesBooks.svelte";
  import {
    type ChapterCounts,
    chaptersOnlyHeading,
    seriesBooksHeading,
  } from "#lib/series/books-heading.ts";
  import { markEveryBook } from "#lib/series/mark-every-book.ts";
  import { getReaderBookmarks } from "#lib/reader/reader-bookmarks.svelte.ts";
  import { seriesBookCommands } from "#lib/series/series-book-commands.ts";
  import { booksFiledIn } from "#lib/series/volume-books.ts";
  import SeriesAbout from "#lib/series/SeriesAbout.svelte";
  import { legacyDetailSources } from "#lib/series/detail-source.ts";
  import SeriesNotConnectedCard from "#lib/series/SeriesNotConnectedCard.svelte";
  import { partlyConnectedWording } from "#lib/series/partly-connected.ts";
  import type { LabelsFrom } from "#lib/library/series-selection.ts";
  import LabelSeriesDialog from "#lib/library/LabelSeriesDialog.svelte";
  import { showFolderLabel, showSeriesFolder } from "#lib/page/show-file.ts";
  import EditDetailsDialog from "#lib/series/EditDetailsDialog.svelte";
  import {
    detailEditing,
    offersNameEditing,
  } from "#lib/screenshot-mode/name-editing.ts";
  import type { EditedSeries } from "#lib/series/edited-series.ts";
  import SeriesBand from "#lib/series/SeriesBand.svelte";
  import SeriesBar from "#lib/series/SeriesBar.svelte";
  import { watchHeadingUnderBar } from "#lib/page/title-under-bar.ts";
  import SeriesTitleBar from "#lib/series/SeriesTitleBar.svelte";
  import {
    standInBook,
    standInOverview,
  } from "#lib/series/series-stand-ins.ts";
  import {
    firstDirection,
    isChaptersOnly,
    type ListingChange,
    sectionListing,
  } from "#lib/series-sections/section-listing.ts";
  import { ListingChoices } from "#lib/series-sections/listing-choices.ts";
  import { browserPreferenceStore } from "#lib/preferences/stored-preference.ts";
  import SeriesSections from "#lib/series-sections/SeriesSections.svelte";

  import type { PageProps } from "./$types";

  const DESKTOPS: readonly Platform[] = ["linux", "macos", "windows"];
  const SHOWS_FOLDERS: readonly Platform[] = [...DESKTOPS, "android"];
  const TRY_AGAIN_ICON_SIZE = 16;
  const TRY_AGAIN_ICON_SIZE_ANDROID = 20;
  const ANDROID_FAILED_PLACE = "px-sm pbe-series-error-lift";
  const TRY_AGAIN = {
    look: "outline",
    class:
      "mbs-lg flex items-center gap-sm rounded-shadcn-button px-lg font-medium min-block-touch-target expanded:text-small expanded:min-block-pointer-button",
  } as const;
  const MACOS_TRY_AGAIN = {
    variant: "secondary",
    size: "large",
    class: "mbs-empty-button-macos",
  } as const;

  let { data }: PageProps = $props();

  const seriesReturn = getReaderReturns().series;
  const returnedTo = untrack(() => seriesReturn.take(navigating.type, data.id));
  let settled:
    | {
        readonly id: string;
        readonly shown: SeriesShown;
        readonly isKept?: boolean;
      }
    | undefined = $state.raw(
    returnedTo === undefined
      ? undefined
      : untrack(() => ({ id: data.id, shown: returnedTo.shown, isKept: true })),
  );
  const booksLeft = returnedTo?.booksLeft;
  let isEveryBookSaved = $state(booksLeft === undefined);
  const shown = $derived(settled?.id === data.id ? settled.shown : undefined);
  const found = $derived(shown?.kind === "found" ? shown : undefined);
  const hasFailed = $derived(shown?.kind === "failed");

  const screenshotMode = getScreenshotMode();
  const width = new WindowWidth();
  const isWide = $derived(width.current === "expanded");
  const phone = $derived(phoneOf(data.appInfo.platform, width.current));
  const isAndroidPhone = $derived(phone === "android");
  const isIphone = $derived(phone === "ios");
  const tryAgainOnIos = $derived(
    data.appInfo.platform === "ios"
      ? phoneAction("ios", "compact", "other")
      : undefined,
  );
  const marksNotConnected = $derived(
    marksBooksNotConnected(data.appInfo.platform),
  );
  const editsInSheet = $derived(isWide || data.appInfo.platform === "ios");
  const hasToolbar = $derived(
    DESKTOPS.includes(data.appInfo.platform) && isWide,
  );
  const notices = getNotices();
  const everyFolderRescan = getEveryFolderRescan();
  const isNotConnected = $derived(
    marksNotConnected && found?.overview.connection.kind === "notConnected",
  );
  const folderFinder = noticingFolderFinder(
    notices,
    () => {
      readAgain();
      return Promise.resolve();
    },
    () => screenshotMode.isOn,
  );
  let chosen: { id: string; change: ListingChange } | undefined = $state();
  const listingChoices = new ListingChoices(browserPreferenceStore());
  const chosenHere = $derived(
    chosen?.id === data.id
      ? chosen.change
      : listingChoices.of(found?.overview.id ?? data.id),
  );
  const sections = $derived(
    found?.overview.sections.map(({ section }) => section) ?? [],
  );
  const listing: SeriesBookListing = $derived({
    ...EVERY_BOOK_IN_ORDER,
    direction: firstDirection(sections, data.appInfo.platform),
    ...chosenHere,
  });
  const listed = $derived(
    sectionListing(listing, sections, {
      platform: data.appInfo.platform,
      width: width.current,
      isIpad: isIpad(),
      holdsChapterVolumes: (found?.chapterVolumes.length ?? 0) > 0,
    }),
  );
  const foundId = $derived(found?.overview.id);
  const continuePlace: ContinuePlace = $derived(
    isAndroidPhone &&
      seriesReadingDirection(found?.overview.id ?? data.id, null, null).mode ===
        "longStrip"
      ? "howFarIn"
      : "pageOfPages",
  );
  const holdsBooks = $derived((found?.overview.bookCount ?? 0) > 0);

  function chapterCounts(shown: SeriesOverview): ChapterCounts {
    const [chapters] = shown.sections;
    return {
      bookCount: shown.bookCount,
      chapterCount: chapters?.bookCount ?? 0,
      readCount: shown.readCount,
      bookmarkCount: shown.bookmarkCount,
    };
  }

  function volumePage(volume: number): ResolvedPathname {
    return resolve("/(app)/series/[id]/volume/[volume]", {
      id: data.id,
      volume: String(volume),
    });
  }
  const overview = $derived(
    found === undefined || !screenshotMode.isOn
      ? found?.overview
      : standInOverview(found.overview),
  );
  const cover = $derived(
    found === undefined
      ? undefined
      : (screenshotMode.isOn ? standInLook : realLook)(found.overview).cover,
  );
  const awaitedBand = $derived(
    isAndroidPhone && shown === undefined && !screenshotMode.isOn
      ? shownCovers.latestOf(seriesCoverOwner(data.id))
      : undefined,
  );

  const listedBooks = listedSeriesBooks(
    () => foundId,
    () => listed,
    returnedTo?.books === undefined
      ? undefined
      : keptBooksReadTo(returnedTo.books, returnedTo.booksLeft),
  );
  const seriesId = $derived(data.id);
  setFoundBookReturn(new FoundBookReturn(returnedTo?.foundBook));
  let returningView = returnedTo?.view;
  const view = $derived.by(() => {
    const kept = returningView;
    returningView = undefined;
    return seriesId === returnedTo?.shown.overview.id && kept !== undefined
      ? kept
      : new SeriesView();
  });
  const isUpNextStale = $derived.by(() => {
    if (settled?.isKept === true) {
      return true;
    }
    const upNext = found?.overview.upNext;
    return (
      !isEveryBookSaved &&
      upNext !== null &&
      upNext !== undefined &&
      upNext.reading.state !== "read" &&
      booksLeft?.get(upNext.id)?.state === "read"
    );
  });
  const books = $derived(listedBooks.pages);
  const loadedBooks = $derived(
    books?.list.kind === "loaded"
      ? screenshotMode.isOn
        ? books.list.items.map(standInBook)
        : books.list.items
      : [],
  );
  const isBookListSettled = $derived(
    !holdsBooks ||
      books?.list.kind === "failed" ||
      (books?.list.kind === "loaded" && books.list.isComplete),
  );
  listReadSeriesFolder(() =>
    found === undefined || isUpNextStale || books?.list.kind !== "loaded"
      ? undefined
      : { upNext: found.overview.upNext, firstShown: books.list.items[0] },
  );
  const partlyAway = $derived.by(() => {
    const connection = found?.overview.connection;
    if (
      !marksNotConnected ||
      overview === undefined ||
      connection?.kind !== "partlyConnected"
    ) {
      return undefined;
    }
    return partlyConnectedWording({
      awayCount: connection.booksNotConnected,
      bookCount: overview.bookCount,
      loaded: loadedBooks,
      usesStandIns: screenshotMode.isOn,
    });
  });

  function choose(change: ListingChange): void {
    chosen = { id: data.id, change: { ...chosenHere, ...change } };
    listingChoices.keep(data.id, chosen.change);
    listedBooks.startAgain();
  }

  let legacySources = $state.raw<{
    overview: SeriesOverview;
    sources: SeriesDetailSources;
  }>();
  const detailSources = $derived(
    found?.overview.detailSources ??
      (legacySources !== undefined && legacySources.overview === found?.overview
        ? legacySources.sources
        : undefined),
  );
  let keepsDetailEdits = $state(returnedTo?.keepsDetailEdits ?? false);
  let keepsLabels = $state(returnedTo?.keepsLabels ?? false);
  let isLabelling = $state(false);
  let labelsFrom = $state<LabelsFrom>("categories");
  const showsFolders = $derived(SHOWS_FOLDERS.includes(data.appInfo.platform));
  let editedSeries = $state<EditedSeries | undefined>();
  let isAskedToEdit = $state(untrack(() => takeAskToEditDetails(data.id)));
  $effect(() => {
    if (
      isAskedToEdit &&
      keepsDetailEdits &&
      found !== undefined &&
      cover !== undefined
    ) {
      isAskedToEdit = false;
      untrack(editDetails);
    }
  });
  $effect(() => {
    if (!offersNameEditing(screenshotMode.isOn)) {
      editedSeries = undefined;
    }
  });
  const androidPhone = new AndroidPhoneEitherWay();
  const coverSeries = $derived(
    androidPhone.isOn &&
      keepsDetailEdits &&
      holdsBooks &&
      found !== undefined &&
      offersNameEditing(screenshotMode.isOn)
      ? coverSeriesOf(found.overview)
      : undefined,
  );
  const coverChange = new CoverChange(
    () => coverSeries,
    notices,
    setsSeriesCover(() => coverSeries?.id, notices, readAgain),
  );
  let adultTreatment: AdultTreatment | undefined = $state(
    returnedTo?.adultTreatment,
  );
  let barHeight = $state(0);
  let pickedCount: number | undefined = $state();
  let isTitleUnderBar = $state(false);
  let heading = $state<HTMLHeadingElement | null>(null);

  async function rescan(): Promise<void> {
    await everyFolderRescan.request("shown");
    readAgain();
  }

  function readAgain(): void {
    void invalidate(SERIES_OVERVIEW);
    void books?.load();
  }

  beforeNavigate(({ to }) => {
    if (to?.route.id === READER_ROUTE_ID && found !== undefined) {
      seriesReturn.keep({
        shown: found,
        ...view.onTheWayBack(data.appInfo.platform, to),
        books: listedBooks.kept(),
        adultTreatment,
        keepsDetailEdits,
        keepsLabels,
      });
    }
  });

  const acknowledgement = new BookAcknowledgement(() => books?.list);
  setBookAcknowledgement(acknowledgement);
  let left = $state.raw<LeftReading>();
  const finished = $derived(left?.hasFinished === true ? left : undefined);
  let justRead = $state<SeriesBook["id"]>();
  afterNavigate(({ complete, shallow }) => {
    if (!shallow) {
      justRead = undefined;
      left = leftReading.get(complete);
      leftReading.delete(complete);
      if (
        isAndroidPhone &&
        left !== undefined &&
        returnedTo?.booksLeft.has(left.book) === true
      ) {
        acknowledgement.onArrival(left);
      }
    }
  });

  $effect(() => {
    const reading = left;
    if (reading === undefined || !isAndroidPhone) {
      return;
    }
    let isHere = true;
    void reading.reported.then((saved) => {
      if (isHere && saved && left === reading) {
        if (reading.hasFinished) {
          justRead = reading.book;
        }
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
    onMarked: (picked, mark, before) => {
      acknowledgement.onceMarked(picked);
      const book = finished?.book;
      if (book === undefined || !picked.includes(book)) {
        return;
      }
      const prior =
        before?.kind === "loaded"
          ? before.items.find(({ id }) => id === book)
          : undefined;
      const wasRead =
        prior === undefined
          ? justRead === book
          : prior.reading.state === "read";
      if (wasRead !== (mark === "read")) {
        left = undefined;
        justRead = undefined;
      }
    },
  });

  function findFolder(): void {
    if (foundId !== undefined) {
      void folderFinder.findFrom(commands.seriesMissingFolder(foundId));
    }
  }

  function findBookFolder(book: SeriesBook): void {
    void folderFinder.findFrom(commands.bookMissingFolder(book.id));
  }

  function sayBookNotConnected(book: SeriesBook): void {
    noticeNotConnected(notices, bookWords(book), () => {
      findBookFolder(book);
    });
  }

  async function checkAgain(): Promise<void> {
    const id = foundId;
    if (id === undefined) {
      return;
    }
    const checked = await checkFolderAgain(
      () => commands.seriesMissingFolder(id),
      rescanFolderReportingFailure,
    );
    if (checked.status === "error") {
      noticeFailureOf(
        notices,
        checked.error,
        m.series_check_failed(),
        MAY_LAPSE,
      );
    } else if (checked.data === "stillAway") {
      notices.show({
        tone: "plain",
        icon: Unplug,
        title: m.series_still_not_connected(),
      });
    } else {
      readAgain();
    }
  }

  async function markAll(read: ReadMark): Promise<void> {
    if (foundId === undefined) {
      return;
    }
    await markEveryBook(
      {
        series: foundId,
        listing: EVERY_BOOK_IN_ORDER,
        mark: bookCommands.markWithUndo,
        notices,
      },
      read,
    );
  }

  function labelAction(from: LabelsFrom): (() => void) | undefined {
    if (!keepsLabels || found === undefined) {
      return undefined;
    }
    return () => {
      labelsFrom = from;
      isLabelling = true;
    };
  }

  $effect(() => {
    const { id, shown: coming } = data;
    if (!(coming instanceof Promise)) {
      settled = { id, shown: coming };
      return undefined;
    }
    let isAwaited = true;
    void coming.then(async (read) => {
      if (!isAwaited) {
        return;
      }
      const isFirst = settled?.id !== id;
      settled = { id, shown: read };
      await tick();
      if (isFirst && document.activeElement === document.body) {
        focusPageHeading();
      }
    });
    return () => {
      isAwaited = false;
    };
  });

  $effect(() => {
    const current = found?.overview;
    if (current === undefined || current.detailSources !== undefined) {
      return;
    }
    let isHere = true;
    void commands.seriesDetails(current.id).then(
      (read) => {
        if (isHere && read.status === "ok") {
          legacySources = {
            overview: current,
            sources: legacyDetailSources(current, read.data),
          };
        }
      },
      (cause: unknown) => {
        console.warn("Could not load series metadata sources.", cause);
      },
    );
    return () => {
      isHere = false;
    };
  });

  $effect(() => {
    if (heading !== null && barHeight > 0 && !hasToolbar) {
      return watchHeadingUnderBar(heading, barHeight, (isUnder) => {
        isTitleUnderBar = isUnder;
      });
    }
    return undefined;
  });

  async function readAdultTreatment(): Promise<void> {
    const read = await commands.libraryAdultContent();
    if (read.status === "error") {
      reportError(read.error);
      return;
    }
    adultTreatment = read.data.treatment;
  }

  /** The series may be read again before the book just closed is saved, and would then still name it as the next one. */
  async function catchUpWithBooksLeft(): Promise<void> {
    await readingReportsFor(document).settled;
    await data.shown;
    if (isUpNextStale) {
      await invalidate(SERIES_OVERVIEW);
      await data.shown;
    }
    isEveryBookSaved = true;
  }

  onMount(() => {
    if (!isEveryBookSaved) {
      void catchUpWithBooksLeft();
    }
    void readAdultTreatment();
    void loadDetailEditSupport();
    void loadLabelSupport();
    return listenForLibraryChanges(() => {
      readAgain();
    }, reportFailure);
  });

  async function loadDetailEditSupport(): Promise<void> {
    keepsDetailEdits = await commands.keepsDetailEdits().catch(() => false);
  }

  async function loadLabelSupport(): Promise<void> {
    const labels = await commands.seriesLabels([]);
    if (labels.status === "ok") {
      keepsLabels = labels.data.keepsLabels;
    }
  }

  function editDetails(): void {
    if (found !== undefined && cover !== undefined) {
      editedSeries = {
        id: found.overview.id,
        title: overview?.title ?? found.overview.title,
        cover,
        changing: { ...coverSeriesOf(found.overview), cover },
      };
    }
  }

  function editDetailsFromMenu(): void {
    if (editsInSheet) {
      editDetails();
    } else {
      void goto(resolve("/(app)/series/[id]/edit", { id: data.id }));
    }
  }

  function showInFolder(): void {
    if (foundId !== undefined) {
      showSeriesFolder(foundId, notices);
    }
  }

  $effect(() => {
    if (foundId === undefined) {
      return undefined;
    }
    return listenForReadingSaved(
      foundId,
      () => {
        readAgain();
      },
      reportFailure,
    );
  });
</script>

{#snippet continueReading(overview: SeriesOverview, cover: ShownCover)}
  {#if isNotConnected}
    <SeriesNotConnectedCard
      title={m.series_not_connected_title({ title: overview.title })}
      body={m.series_not_connected_body()}
      isFinal
      onFind={findFolder}
      onCheckAgain={() => {
        void checkAgain();
      }}
    />
  {:else if partlyAway !== undefined}
    <SeriesNotConnectedCard
      title={partlyAway.title}
      body={partlyAway.body}
      isFinal={false}
      onFind={findFolder}
    />
  {/if}
  {const counted = $derived(
    countsByKind(data.appInfo.platform, width.current)
      ? countedByVolumes(overview)
      : { progress: overview, words: SERIES_CONTINUE_WORDS },
  )}
  <ContinueCard
    progress={counted.progress}
    words={counted.words}
    {cover}
    {coverUrl}
    {isWide}
    onFind={findBookFolder}
    place={continuePlace}
    isWaiting={isUpNextStale}
  />
{/snippet}

{#if hasToolbar && data.appInfo.platform === "macos"}
  <PageToolbar>
    <SeriesTitleBar
      title={overview?.title}
      status={pickedCount === undefined || found === undefined
        ? undefined
        : m.series_selected_of({
            count: pickedCount,
            total: found.overview.bookCount,
          })}
    />
  </PageToolbar>
{:else if hasToolbar}
  <PageToolbar>
    <Breadcrumb
      aria-label={m.series_breadcrumb()}
      class="flex items-center text-small text-muted min-inline-none"
    >
      <BreadcrumbItem class="shrink-0">
        <a
          href={resolve("/(app)")}
          data-back-link
          class="transition-control hover:text-foreground"
        >
          {m.series_back()}
        </a>
      </BreadcrumbItem>
      {#if overview !== undefined}
        <BreadcrumbSeparator />
        <BreadcrumbItem class="min-inline-none">
          <BreadcrumbPage
            class="block truncate text-foreground max-inline-series-crumb-title"
          >
            {overview.title}
          </BreadcrumbPage>
        </BreadcrumbItem>
      {/if}
    </Breadcrumb>
  </PageToolbar>
{/if}
<div
  {@attach marksGroupedGround}
  data-ground="grouped"
  class={[
    "@container relative isolate -me-page-end flex flex-1 flex-col pe-page-end max-medium:-ms-page-start max-medium:ps-page-start medium:-ms-gutter medium:ps-gutter touch:bg-native-grouped-ground",
    IOS_GROUND_TO_THE_END,
    hasToolbar ? "pbs-xl" : "-mbs-page-top",
  ]}
>
  {#if cover !== undefined || awaitedBand !== undefined}
    <SeriesBand source={cover === undefined ? awaitedBand : pictureOf(cover)} />
  {/if}
  {#if !hasToolbar}
    <SeriesBar
      title={overview?.title}
      isTitleUnderBar={isTitleUnderBar || (hasFailed && isAndroidPhone)}
      isLoading={shown === undefined}
      bind:height={barHeight}
      onMarkAll={found === undefined ? undefined : markAll}
      isEveryBookRead={overview === undefined
        ? undefined
        : overview.bookCount > 0 && overview.readCount === overview.bookCount}
      onLabel={labelAction("categories")}
      onEditDetails={keepsDetailEdits &&
      holdsBooks &&
      offersNameEditing(screenshotMode.isOn)
        ? editDetailsFromMenu
        : undefined}
      onChangeCover={coverSeries === undefined
        ? undefined
        : () => {
            coverChange.open();
          }}
      showFolder={{
        label: showFolderLabel(data.appInfo.platform),
        onShow: showsFolders ? showInFolder : undefined,
      }}
    />
  {/if}
  {#if found !== undefined && overview !== undefined && cover !== undefined}
    <div
      class="flex flex-col gap-xl max-expanded:mbs-sm @series-split:flex-row @series-split:items-start @series-split:gap-2xl ios:max-medium:mbs-none"
    >
      {#snippet continueUnderHead()}
        {@render continueReading(overview, cover)}
      {/snippet}
      {#snippet withoutBooks()}
        <SeriesWithoutBooks
          platform={data.appInfo.platform}
          onRescan={rescan}
          onShowFolder={showInFolder}
        />
      {/snippet}
      <SeriesAbout
        bind:heading
        {view}
        {overview}
        sources={detailSources}
        {cover}
        {coverUrl}
        {isWide}
        onMarkAll={markAll}
        onLabel={labelAction("tags")}
        creators={found.overview.creators}
        usesStandIns={screenshotMode.isOn}
        editing={detailEditing(
          {
            keepsEdits: keepsDetailEdits,
            usesStandIns: screenshotMode.isOn,
          },
          editDetailsFromMenu,
        )}
        underHead={isAndroidPhone
          ? overview.bookCount > 0
            ? continueUnderHead
            : withoutBooks
          : undefined}
        underActions={isIphone && overview.bookCount > 0
          ? continueUnderHead
          : undefined}
      />
      <div class="flex flex-1 flex-col gap-native-series-gap min-inline-none">
        {#if overview.bookCount === 0}
          {#if !isAndroidPhone}
            {@render withoutBooks()}
          {/if}
        {:else}
          {#if !isAndroidPhone && !isIphone}
            {@render continueReading(overview, cover)}
          {/if}
          {#key foundId}
            <div class="contents" data-place-rows>
              <SeriesSections
                {view}
                sections={found.overview.sections}
                missingVolumes={found.overview.missingVolumes}
                lastVolume={found.overview.lastVolume}
                volumesRead={found.overview.volumesRead}
                readCount={found.overview.readCount}
                chapterVolumes={{
                  counts: found.chapterVolumes,
                  pageOf: volumePage,
                  booksOf: (volume: number) =>
                    booksFiledIn(found.overview.id, volume),
                }}
                listing={listed}
                onListing={choose}
                shownDirection={listedBooks.shownDirection}
                {books}
                {justRead}
                usesStandIns={screenshotMode.isOn}
                onMark={bookCommands.markWithUndo}
                {bookCommands}
                onNotConnected={sayBookNotConnected}
                onPickedCount={(count: number | undefined) => {
                  pickedCount = count;
                }}
              >
                {#snippet children(controls: BooksControls)}
                  {#if books?.list.kind === "failed"}
                    <p class="text-body text-muted">
                      {m.series_books_failed()}
                    </p>
                  {:else if books?.list.kind === "loaded"}
                    <SeriesBooks
                      books={loadedBooks}
                      {justRead}
                      {sections}
                      seriesTitle={overview.title}
                      heading={data.appInfo.platform === "android" &&
                      isChaptersOnly(sections)
                        ? chaptersOnlyHeading(
                            chapterCounts(found.overview),
                            listing.direction,
                          )
                        : hasToolbar &&
                            countsByKind(data.appInfo.platform, width.current)
                          ? {
                              ...seriesBooksHeading(found.overview),
                              title: booksByKind(found.overview),
                            }
                          : seriesBooksHeading(found.overview)}
                      listing={listed}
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
                      onPickedCount={(count: number | undefined) => {
                        pickedCount = count;
                      }}
                      {controls}
                      {view}
                    />
                  {/if}
                {/snippet}
              </SeriesSections>
            </div>
          {/key}
        {/if}
        {#if adultTreatment !== undefined && isBookListSettled && !(isAndroidPhone && overview.bookCount === 0)}
          <RelatedSeries
            related={found.overview.related}
            usesStandIns={screenshotMode.isOn}
            {adultTreatment}
          />
        {/if}
      </div>
    </div>
  {:else if shown === undefined}
    <SeriesSkeleton />
  {:else if shown.kind === "missing" && tryAgainOnIos !== undefined && phone === undefined}
    <div class="flex flex-1 flex-col">
      <EmptyState
        icon={FolderSearch}
        iosIcon="folder-search"
        title={m.series_not_found()}
        body={m.series_not_found_body()}
        headingLevel={1}
      >
        <a
          href={resolve("/(app)")}
          class={[
            "mbs-lg",
            variantClasses(
              tryAgainOnIos.variant,
              tryAgainOnIos.size,
              false,
              "ios",
            ),
            tryAgainOnIos.fit,
          ]}
        >
          <Icon name="library" size={TRY_AGAIN_ICON_SIZE} />
          {m.series_back_label()}
        </a>
      </EmptyState>
    </div>
  {:else if shown.kind === "missing"}
    <SeriesNotFound platform={data.appInfo.platform} />
  {:else}
    <h1 tabindex="-1" class="sr-only">{m.library_title()}</h1>
    <div class="flex flex-1 flex-col">
      <EmptyState
        icon={CircleAlert}
        iosIcon="circle-alert"
        role="alert"
        title={m.series_failed()}
        body={m.library_unchanged()}
        class={isAndroidPhone ? ANDROID_FAILED_PLACE : undefined}
      >
        {#if isAndroidPhone}
          <Button
            type="button"
            variant="outline"
            class="mbs-sm text-muted"
            onclick={readAgain}
          >
            <Icon name="refresh-cw" size={TRY_AGAIN_ICON_SIZE_ANDROID} />
            {m.library_try_again()}
          </Button>
        {:else if tryAgainOnIos !== undefined}
          <Button
            type="button"
            variant={tryAgainOnIos.variant}
            size={tryAgainOnIos.size}
            class={["mbs-lg", tryAgainOnIos.fit]}
            onclick={readAgain}
          >
            <Icon name="refresh-cw" size={TRY_AGAIN_ICON_SIZE} />
            {m.library_try_again()}
          </Button>
        {:else}
          <Button
            type="button"
            {...data.appInfo.platform === "macos" ? MACOS_TRY_AGAIN : TRY_AGAIN}
            onclick={readAgain}
          >
            <RefreshCw size={TRY_AGAIN_ICON_SIZE} aria-hidden="true" />
            {m.library_try_again()}
          </Button>
        {/if}
      </EmptyState>
    </div>
  {/if}
</div>

<EditDetailsDialog
  series={editedSeries}
  usesStandIns={screenshotMode.isOn}
  platform={data.appInfo.platform}
  {coverUrl}
  onClose={() => {
    editedSeries = undefined;
  }}
  onSaved={() => {
    editedSeries = undefined;
    readAgain();
  }}
/>

<ChangeCover
  change={coverChange}
  onReturnFocus={() => {
    focusWayIn('[data-menu-opens="edit-details"]');
  }}
/>

<FindFolderSheet finder={folderFinder} platform={data.appInfo.platform} />

{#if foundId !== undefined}
  <LabelSeriesDialog
    bind:isOpen={isLabelling}
    series={[foundId]}
    from={labelsFrom}
    onApplied={readAgain}
  />
{/if}
