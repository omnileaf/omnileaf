<script lang="ts">
  import { marksGroupedGround } from "#lib/page/page-marks.ts";
  import { ArrowLeft } from "@lucide/svelte";
  import { onDestroy, onMount, type Snippet, tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import { beforeNavigate, goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { navigating, page } from "$app/state";
  import { getAnimationsSetting } from "#lib/appearance/animations.svelte.ts";
  import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbPage,
    BreadcrumbSeparator,
  } from "#lib/components/ui/breadcrumb/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import {
    type AdultContent,
    type AdultTreatment,
    type ChapterHit,
    commands,
    type FoundSeries,
    type LibrarySearch,
    type LibrarySeries,
    type LibraryView,
    type ListedTitles,
    type Platform,
    type SpellingSuggestion,
  } from "#lib/ipc/bindings.ts";
  import { NEW_ADULT_CONTENT } from "#lib/library/adult-content.ts";
  import { CoversArrive } from "#lib/library/covers-arrive.ts";
  import { CountFailures } from "#lib/library/count-failures.svelte.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import FindFolderSheet from "#lib/library/FindFolderSheet.svelte";
  import type { MissingFolderLookup } from "#lib/library/folder-finder.svelte.ts";
  import { noticeNotConnected } from "#lib/library/missing-folder-notices.ts";
  import { noticingFolderFinder } from "#lib/library/noticing-folder-finder.ts";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import {
    type FilterCondition,
    filtersOn,
  } from "#lib/library/library-listing.ts";
  import type { SeriesCursor } from "#lib/library/library-series.svelte.ts";
  import { LibrarySeriesCount } from "#lib/library/library-series-count.svelte.ts";
  import { durationMs } from "#lib/library/settle-row.ts";
  import { StoredChoice } from "#lib/library/stored-choice.svelte.ts";
  import { getBackGoesUp } from "#lib/navigation/back-goes-up.ts";
  import { getReaderReturns } from "#lib/navigation/reader-returns.ts";
  import { READER_ROUTE_ID } from "#lib/reader/reader-route.ts";
  import { readingReportsFor } from "#lib/reader/reading-report.ts";
  import type { ChapterCursor, KeptSearch } from "#lib/search/kept-search.ts";
  import { SECTION_ROUTE_IDS } from "#lib/navigation/sections.ts";
  import {
    LARGE_QUERY,
    NARROW_POINTER_QUERY,
    WindowWidth,
  } from "#lib/page/breakpoints.ts";
  import { restsOnKeyboard } from "#lib/page/keyboard-inset.ts";
  import PageToolbar from "#lib/page/PageToolbar.svelte";
  import { variantClasses } from "#lib/components/ui/button/looks.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import {
    ANDROID_BAR_BUTTON,
    backIcon,
    NATIVE_TOP_BAR,
  } from "#lib/page/top-bar.ts";
  import { hasTopTabBar, phoneOf } from "#lib/page/platform.ts";
  import BottomEdge from "#lib/page/BottomEdge.svelte";
  import { PAGE_GROUND } from "#lib/page/plates.ts";
  import { choiceFailures } from "#lib/library/choice-failures.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { browserPreferenceStore } from "#lib/preferences/stored-preference.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import { standInChapterHit } from "#lib/series/series-stand-ins.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import ConditionChips from "#lib/search/ConditionChips.svelte";
  import { filterWords } from "#lib/search/condition-labels.ts";
  import KeyHints from "#lib/search/KeyHints.svelte";
  import NothingFound from "#lib/search/NothingFound.svelte";
  import { narrowedLine } from "#lib/search/narrowed-line.ts";
  import { nothingFoundTitle } from "#lib/search/nothing-found.ts";
  import {
    ANDROID_SEARCH_VIEW,
    IOS_SEARCH,
    type FilterPlace,
    searchLook,
  } from "#lib/search/search-look.ts";
  import { searchTextIn } from "#lib/search/search-route.ts";
  import SearchField from "#lib/search/SearchField.svelte";
  import {
    SearchQuery,
    type SearchScope,
  } from "#lib/search/search-query.svelte.ts";
  import { isForField, movesPick } from "#lib/search/field-keys.ts";
  import { RecentSearches } from "#lib/search/recent-searches.svelte.ts";
  import ChapterTitleResults from "#lib/search/ChapterTitleResults.svelte";
  import type { ChapterCount } from "#lib/search/chapter-count.ts";
  import { type ListState, PagedList } from "#lib/paging/paged-list.svelte.ts";
  import SearchResults from "#lib/search/SearchResults.svelte";
  import SearchStart from "#lib/search/SearchStart.svelte";
  import ScopeChips from "#lib/search/ScopeChips.svelte";
  import {
    columnsOf,
    movedTo,
    optionId,
    type Reveal,
  } from "#lib/virtual-grid/grid-keys.ts";

  import { jumpToTop } from "#lib/virtual-grid/go-to-top.ts";
  import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

  import { defaultLibraryView } from "#lib/library/library-view.ts";

  import type { PageProps } from "./$types";

  type ChapterAnswer = "waiting" | "none" | "some" | "failed";

  interface ShownChapters {
    readonly hits: readonly ChapterHit[];
    readonly count: ChapterCount;
    readonly isComplete: boolean;
    readonly hasFailed: boolean;
  }

  interface SeriesPart {
    readonly key: string;
    readonly words: string;
    readonly list: ListState<FoundSeries>;
    readonly count: number | undefined;
  }

  interface ChapterPart {
    readonly key: string;
    readonly words: string;
    readonly answer: ChapterAnswer;
    readonly shown: ShownChapters;
  }

  interface DrawnAnswer {
    readonly series: SeriesPart | undefined;
    readonly chapters: ChapterPart | undefined;
  }

  const NO_CHAPTERS: ShownChapters = {
    hits: [],
    count: { value: 0, isAtLeast: false },
    isComplete: true,
    hasFailed: false,
  };

  let { data }: PageProps = $props();

  const screenshotMode = getScreenshotMode();
  const animations = getAnimationsSetting();
  const lookOf = $derived(screenshotMode.isOn ? standInLook : realLook);
  const backGoesUp = getBackGoesUp();
  const searchReturn = getReaderReturns().search;
  /** A link to Search may be followed by stepping back to it, which is still no way back to the search left there. */
  const returnedTo = untrack(() =>
    searchReturn.take(
      backGoesUp.isMoving ? "link" : navigating.type,
      addressOf(page.url),
    ),
  )?.screen;
  const returnedAnswer = returnedTo?.answer;
  const recent = new RecentSearches(browserPreferenceStore());
  const adultContent = new StoredChoice<AdultContent>(
    {
      read: () => commands.libraryAdultContent(),
      store: (chosen: AdultContent) => commands.setLibraryAdultContent(chosen),
      fallback: { ...NEW_ADULT_CONTENT, treatment: "blur" },
    },
    choiceFailures(getNotices()),
    returnedTo?.adultContent,
  );
  const adultTreatment = $derived<AdultTreatment>(
    adultContent.reading.kind === "read"
      ? adultContent.reading.value.treatment
      : "blur",
  );
  const libraryView = new StoredChoice<LibraryView>(
    {
      read: () => commands.libraryView(),
      store: (chosen: LibraryView) => commands.setLibraryView(chosen),
      fallback: defaultLibraryView(untrack(() => data.appInfo.platform)),
    },
    choiceFailures(getNotices()),
    returnedTo?.view,
  );
  const LEADS_BACK: ReadonlySet<string | null | undefined> = new Set([
    READER_ROUTE_ID,
    "/(app)/series/[id]",
  ]);
  const BACK_ICON_SIZE = 22;
  const DESKTOPS: readonly Platform[] = ["linux", "macos", "windows"];
  const width = new WindowWidth();
  const isWide = $derived(width.current === "expanded");
  const isLarge = new MediaQuery(LARGE_QUERY);
  const isNarrowPointer = new MediaQuery(NARROW_POINTER_QUERY);
  const hasToolbar = $derived(
    DESKTOPS.includes(data.appInfo.platform) &&
      (isWide || isNarrowPointer.current),
  );

  const query = new SearchQuery(filterWords(), getLocale(), returnedTo?.asked);
  const leftKey =
    returnedTo === undefined ? undefined : JSON.stringify(query.search);
  const returnedKey = returnedAnswer === undefined ? undefined : leftKey;

  let listedSearch = query.search;
  const results = new PagedList<FoundSeries, SeriesCursor>(async (after) => {
    const page = await commands.librarySearch(after, listedSearch, "reasons");
    return page.status === "ok"
      ? {
          status: "ok",
          data: { items: page.data.series, next: page.data.next },
        }
      : page;
  }, returnedAnswer?.series);
  let listedChapterSearch = query.search;
  let latestChapterFirstPage = 0;
  let chapterTotal = $state<
    { readonly key: string; readonly count: number | null } | undefined
  >(
    returnedKey === undefined || returnedAnswer?.chapters === undefined
      ? undefined
      : { key: returnedKey, count: returnedAnswer.chapters.total },
  );
  const chapters = new PagedList<ChapterHit, ChapterCursor>(async (after) => {
    const key = chaptersAskedKey;
    const firstPage = after === null ? ++latestChapterFirstPage : null;
    const page = await commands.librarySearchChapters(
      listedChapterSearch,
      after,
    );
    if (
      page.status === "ok" &&
      firstPage === latestChapterFirstPage &&
      key === searchKey
    ) {
      chapterTotal = { key, count: page.data.count };
    }
    return page.status === "ok"
      ? {
          status: "ok",
          data: { items: page.data.hits, next: page.data.next },
        }
      : page;
  }, returnedAnswer?.chapters?.pages);
  const countFailures = new CountFailures((error) => {
    reportError(error);
  });
  $effect(() => {
    countFailures.settle();
  });
  onDestroy(() => {
    countFailures.stop();
  });
  const found = new LibrarySeriesCount(
    () => commands.librarySearchCount(query.search),
    (error) => {
      countFailures.hold(error, () => results.list.kind);
    },
    returnedAnswer?.count,
  );

  const isLookingFor = $derived(hasSomethingToFind(query.search));
  const field: Snippet = searchField;
  const isMacToolbar = $derived(
    hasToolbar && data.appInfo.platform === "macos",
  );
  const isIos = $derived(data.appInfo.platform === "ios");
  const isIPhone = $derived(
    phoneOf(data.appInfo.platform, width.current) === "ios",
  );
  const hasTabsAtTop = $derived(
    hasTopTabBar(data.appInfo.platform, width.current),
  );
  const isAndroidPhone = $derived(
    phoneOf(data.appInfo.platform, width.current) === "android",
  );
  const isAndroid = $derived(data.appInfo.platform === "android");
  const narrowed = $derived(narrowedLine(query.conditions, query.search.text));
  const shownLook = $derived(
    searchLook(data.appInfo.platform, width.current, isLarge.current),
  );
  const picksResults = $derived(shownLook.isListbox || shownLook.keepsPick);
  const marksNotConnected = $derived(shownLook.notConnected !== undefined);
  const notices = getNotices();
  const folderFinder = noticingFolderFinder(
    notices,
    refreshAfterFindingFolder,
    () => screenshotMode.isOn,
  );
  const listsChapterTitles = $derived(
    data.appInfo.platform === "macos" || isAndroid,
  );
  const filterPlace: FilterPlace = $derived.by(() => {
    if (isIPhone) {
      return "token";
    }
    return width.current === "compact" && !isAndroidPhone ? "row" : "field";
  });
  /** The search as typed with its edges trimmed, so a space after the words changes nothing. */
  const searchKey = $derived(JSON.stringify(query.search));
  let answeredKey: string | undefined = $state(returnedKey);
  let latestSeriesRead = 0;
  const isAnswered = $derived(answeredKey === searchKey);
  const shownSeries = $derived(
    isAnswered ? results.list : { kind: "loading" as const },
  );
  const returnedChaptersKey =
    returnedAnswer?.chapters === undefined ? undefined : returnedKey;
  let chaptersAnsweredKey: string | undefined = $state(returnedChaptersKey);
  let chaptersAskedKey: string | undefined = untrack(() =>
    listsChapterTitles ? leftKey : undefined,
  );
  let expandedKey: string | undefined = $state(
    returnedTo?.showsEveryChapter === true ? leftKey : undefined,
  );
  let latestChapterLook = 0;
  let chaptersKeptOnFailure = $state<{
    readonly key: string;
    readonly hits: readonly ChapterHit[];
  }>();
  const shownChapters: ShownChapters = $derived.by(() => {
    if (!listsChapterTitles) {
      return NO_CHAPTERS;
    }
    const total = chapterTotal?.key === searchKey ? chapterTotal.count : null;
    const countOf = (listed: number, isComplete: boolean): ChapterCount =>
      total === null
        ? { value: listed, isAtLeast: !isComplete }
        : { value: total, isAtLeast: false };
    if (chaptersAnsweredKey !== searchKey) {
      return {
        hits: [],
        count: countOf(0, false),
        isComplete: false,
        hasFailed: false,
      };
    }
    if (chapters.list.kind === "loaded") {
      return {
        hits: chapters.list.items,
        count: countOf(chapters.list.items.length, chapters.list.isComplete),
        isComplete: chapters.list.isComplete,
        hasFailed: false,
      };
    }
    const hasFailed = chapters.list.kind === "failed";
    const kept =
      hasFailed && chaptersKeptOnFailure?.key === searchKey
        ? chaptersKeptOnFailure.hits
        : [];
    return {
      hits: kept,
      count: countOf(kept.length, false),
      isComplete: false,
      hasFailed,
    };
  });
  const chapterAnswer = $derived.by((): ChapterAnswer => {
    if (!listsChapterTitles) {
      return "none";
    }
    if (chaptersAnsweredKey !== searchKey) {
      return "waiting";
    }
    if (chapters.list.kind === "failed") {
      return "failed";
    }
    return shownChapters.hits.length > 0 ? "some" : "none";
  });
  const findsNoSeries = $derived(
    shownSeries.kind === "loaded" && shownSeries.items.length === 0,
  );
  const findsChaptersAlone = $derived(
    findsNoSeries && chapterAnswer === "some",
  );
  const chaptersFailAlone = $derived(
    findsNoSeries && chapterAnswer === "failed",
  );
  const findsNothing = $derived(findsNoSeries && chapterAnswer === "none");
  const isAnswerReady = $derived(
    shownSeries.kind === "failed" ||
      (shownSeries.kind === "loaded" &&
        (shownSeries.items.length > 0 || chapterAnswer !== "waiting")),
  );
  const seriesPart: SeriesPart = $derived({
    key: searchKey,
    words: query.search.text,
    list: shownSeries,
    count:
      found.reading.kind === "counting" &&
      shownSeries.kind === "loaded" &&
      shownSeries.isComplete
        ? shownSeries.items.length
        : found.count,
  });
  const chapterPart: ChapterPart = $derived({
    key: searchKey,
    words: query.search.text,
    answer: chapterAnswer,
    shown: shownChapters,
  });
  let kept: DrawnAnswer | undefined;
  /** Each part keeps what the search before found until its own answer is in, so nothing empties between two letters. */
  const drawnAnswer: DrawnAnswer | undefined = $derived.by(() => {
    const now: DrawnAnswer = {
      series: shownSeries.kind === "loading" ? kept?.series : seriesPart,
      chapters: chapterAnswer === "waiting" ? kept?.chapters : chapterPart,
    };
    const isDrawn =
      isLookingFor && (isAnswerReady || (kept !== undefined && findsAny(now)));
    kept = isDrawn ? worthKeeping(now) : undefined;
    return isDrawn ? now : undefined;
  });
  const isBusy = $derived(
    shownSeries.kind === "loading" || chapterAnswer === "waiting",
  );
  const drawsSeries = $derived(seriesFoundIn(drawnAnswer?.series).length > 0);
  const leadingKey = $derived(
    drawsSeries ? drawnAnswer?.series?.key : drawnAnswer?.chapters?.key,
  );
  let scrolledKey: string | undefined;
  let answerPane: HTMLDivElement | null | undefined = $state();
  let revealedPane: HTMLDivElement | undefined;
  let isReturnToReveal = returnedAnswer !== undefined;

  function seriesFoundIn(part: SeriesPart | undefined): readonly FoundSeries[] {
    return part?.list.kind === "loaded" ? part.list.items : [];
  }

  function findsAny({ series, chapters }: DrawnAnswer): boolean {
    return (
      seriesFoundIn(series).length > 0 ||
      (chapters !== undefined && chapters.shown.hits.length > 0)
    );
  }

  /** Leaves out a part that failed or found nothing, which says something of its own search alone. */
  function worthKeeping({
    series,
    chapters,
  }: DrawnAnswer): DrawnAnswer | undefined {
    if (series?.list.kind === "failed") {
      return undefined;
    }
    const worth: DrawnAnswer = {
      series: seriesFoundIn(series).length > 0 ? series : undefined,
      chapters: chapters?.answer === "some" ? chapters : undefined,
    };
    return findsAny(worth) ? worth : undefined;
  }

  /** Starts a new search's results from their top once they lead the pane, however far the ones before were scrolled. */
  $effect(() => {
    const key = leadingKey;
    if (key === undefined || key === scrolledKey) {
      return;
    }
    if (scrolledKey !== undefined && answerPane != null) {
      jumpToTop(scrollerOf(answerPane));
    }
    scrolledKey = key;
  });

  $effect(() => {
    const pane = answerPane;
    const canMove = animations.moves("loading") && !screenshotMode.isOn;
    if (pane == null || revealedPane === pane) {
      return;
    }
    revealedPane = pane;
    const isReturn = isReturnToReveal;
    isReturnToReveal = false;
    if (isReturn || !canMove || typeof pane.animate !== "function") {
      return;
    }
    const style = getComputedStyle(pane);
    const duration = durationMs(
      style.getPropertyValue("--transition-duration-fade"),
    );
    const easing = style.getPropertyValue("--ease-out").trim();
    if (duration <= 0) {
      return;
    }
    const fade = pane.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration,
      easing,
    });
    const stop = screenshotMode.onMaskChanged(() => {
      fade.cancel();
    });
    return () => {
      stop();
      fade.cancel();
    };
  });
  const coversArrive = new CoversArrive(new AndroidMotion("navigation"), {
    isDue: returnedTo === undefined,
    mayFade: false,
  });
  $effect(() => {
    const pane = answerPane;
    if (seriesFoundIn(drawnAnswer?.series).length > 0) {
      untrack(() => {
        coversArrive.play(pane, "li");
      });
    }
  });
  let suggestion = $state<{
    readonly key: string;
    readonly found: SpellingSuggestion | null;
  }>();
  const shownSuggestion = $derived(
    !screenshotMode.isOn && suggestion?.key === searchKey
      ? suggestion.found
      : null,
  );
  $effect(() => {
    const search = query.search;
    if (screenshotMode.isOn || !findsNothing || search.text === "") {
      return;
    }
    const key = searchKey;
    const listed: ListedTitles = listsChapterTitles
      ? "seriesAndChapters"
      : "series";
    let isCurrent = true;
    void commands.librarySpellingSuggestion(search, listed).then((likely) => {
      if (isCurrent) {
        suggestion = {
          key,
          found: likely.status === "ok" ? likely.data : null,
        };
      }
    });
    return () => {
      isCurrent = false;
    };
  });
  const announcement = $derived.by(() => {
    const said = answerSaid();
    return isAndroidPhone && said !== "" && narrowed !== undefined
      ? `${narrowed} ${said}`
      : said;
  });

  function answerSaid(): string {
    if (!isLookingFor) {
      return "";
    }
    if (shownSeries.kind === "failed") {
      return m.search_failed();
    }
    if (
      chaptersFailAlone ||
      (isAnswered && chapterAnswer === "failed" && !findsNoSeries)
    ) {
      return m.search_failed();
    }
    if (findsChaptersAlone) {
      const { value, isAtLeast } = shownChapters.count;
      return isAtLeast
        ? m.search_chapters_found_at_least({ count: value })
        : m.search_chapters_found({ count: value });
    }
    if (findsNothing) {
      return nothingFoundTitle(query.search.text);
    }
    if (shownSeries.kind !== "loaded" || shownSeries.items.length === 0) {
      return "";
    }
    return found.count === undefined
      ? ""
      : m.search_found({ count: found.count });
  }
  const listId = $props.id();
  let activeKey: string | undefined = $state(returnedTo?.activeKey);
  let drawnOptionId: string | undefined = $state();
  let revealResult: Reveal | undefined = $state();
  let searchInput = $state<HTMLInputElement | null>(null);
  let folderOpener: HTMLButtonElement | undefined;
  $effect.pre(() => {
    if (!drawsSeries) {
      drawnOptionId = undefined;
      revealResult = undefined;
    }
  });
  const shown: readonly LibrarySeries[] = $derived(
    shownSeries.kind === "loaded"
      ? shownSeries.items.map((one) => one.series)
      : [],
  );
  const activeIndex = $derived.by(() => {
    const index = shown.findIndex((series) => series.id === activeKey);
    return index === -1 ? undefined : index;
  });
  const activeSeries = $derived(
    activeIndex === undefined ? undefined : shown[activeIndex],
  );

  const activeOptionId = $derived(
    shownLook.isListbox &&
      activeSeries !== undefined &&
      drawnOptionId === optionId(listId, activeSeries.id)
      ? drawnOptionId
      : undefined,
  );

  function hasSomethingToFind(search: LibrarySearch): boolean {
    return search.text !== "" || filtersOn(search.filter) > 0;
  }

  function type(typed: string): void {
    query.type(typed);
  }

  function toggle(condition: FilterCondition): void {
    query.toggle(condition);
  }

  function close(): void {
    void goto(resolve(SECTION_ROUTE_IDS.library));
  }

  function rememberSearch(): void {
    const words = filterWords();
    recent.remember(
      [...query.conditions.map((condition) => words[condition]), query.text]
        .join(" ")
        .trim(),
      Date.now(),
    );
  }

  function open(series: LibrarySeries): void {
    if (marksNotConnected && !series.isConnected) {
      noticeNotConnected(notices, lookOf(series).title, () => {
        findSeriesFolder(series);
      });
      return;
    }
    rememberSearch();
    void goto(resolve("/(app)/series/[id]", { id: series.id }));
  }

  function findSeriesFolder(
    series: LibrarySeries,
    opener?: HTMLButtonElement,
  ): void {
    findFolder(commands.seriesMissingFolder(series.id), opener);
  }

  function findFolder(
    lookup: MissingFolderLookup,
    opener: HTMLButtonElement | undefined,
  ): void {
    void folderFinder.findFrom(lookup, () => {
      folderOpener = opener;
    });
  }

  async function refreshAfterFindingFolder(): Promise<void> {
    if (!shownLook.focusesResults) {
      await lookAgain(searchKey);
      return;
    }
    await Promise.all([
      readSeries(),
      countSeries(),
      listsChapterTitles ? readChapters(searchKey) : undefined,
    ]);
  }

  function returnFocusFromFolderSheet(event: Event): void {
    if (folderFinder.shareToChoose !== undefined) {
      event.preventDefault();
      return;
    }
    const opener = folderOpener;
    folderOpener = undefined;
    if (opener === undefined) {
      return;
    }
    event.preventDefault();
    void tick().then(() => {
      if (opener.isConnected) {
        opener.focus({ preventScroll: true });
      } else {
        focusField();
      }
    });
  }

  function findChapterFolder(
    hit: ChapterHit,
    opener?: HTMLButtonElement,
  ): void {
    findFolder(commands.bookMissingFolder(hit.book), opener);
  }

  function focusField(): void {
    searchInput?.focus();
  }

  function select(series: LibrarySeries): void {
    activeKey = series.id;
    searchInput?.focus({ preventScroll: true });
  }

  function choose(series: LibrarySeries): void {
    activeKey = series.id;
    open(series);
  }

  async function focusResult(
    series: LibrarySeries,
    index: number,
  ): Promise<void> {
    const from = document.activeElement;
    const drawn = await revealResult?.(index);
    const target = drawn?.firstElementChild;
    if (
      activeKey === series.id &&
      (document.activeElement === from ||
        document.activeElement === document.body) &&
      target instanceof HTMLElement
    ) {
      target.focus({ preventScroll: true });
    }
  }

  function pickedRow(): Element | null | undefined {
    if (shownLook.keepsPick) {
      return document.getElementById(listId)?.querySelector("[data-picked]");
    }
    return activeOptionId === undefined
      ? null
      : document.getElementById(activeOptionId);
  }

  /** Opens the result the keys picked if it is on screen, and tells whether there is one. */
  function openPicked(): boolean {
    if (activeSeries === undefined || !picksResults) {
      return false;
    }
    const row = pickedRow();
    if (row != null) {
      const bounds = row.getBoundingClientRect();
      const viewport = scrollerOf(row).getBoundingClientRect();
      if (bounds.bottom > viewport.top && bounds.top < viewport.bottom) {
        open(activeSeries);
      }
    }
    return true;
  }

  function navigate(event: KeyboardEvent, from?: LibrarySeries): boolean {
    if (
      (!shownLook.isListbox && !shownLook.focusesResults) ||
      event.shiftKey ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey
    ) {
      return false;
    }
    const { key } = event;
    if (!isAnswered) {
      return false;
    }
    if (key === "Enter") {
      return from === undefined && openPicked();
    }
    const list = document.getElementById(listId);
    const index =
      from !== undefined || !picksResults
        ? shown.findIndex((series) => series.id === from?.id)
        : activeIndex;
    const next = movedTo(key, index === -1 ? undefined : index, {
      count: shown.length,
      columns: list === null ? 1 : columnsOf(list),
    });
    if (next === undefined) {
      return false;
    }
    const series = shown[next];
    if (series === undefined) {
      return false;
    }
    activeKey = series.id;
    if (shownLook.focusesResults) {
      void focusResult(series, next);
    } else {
      void revealResult?.(next);
    }
    return true;
  }

  function navigateFromResult(
    event: KeyboardEvent,
    series: LibrarySeries,
  ): void {
    if (navigate(event, series)) {
      event.preventDefault();
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (shownLook.keepsPick) {
        close();
      } else {
        focusField();
      }
    } else if (shownLook.keepsPick && isForField(event)) {
      focusField();
    }
  }

  /** Scrolling a focused result out of the list leaves the keys with nothing, so they go on from the field. */
  function takeKeysBack(event: KeyboardEvent): void {
    if (
      !shownLook.keepsPick ||
      activeSeries === undefined ||
      event.defaultPrevented ||
      document.activeElement !== document.body
    ) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (isForField(event) || movesPick(event)) {
      searchInput?.focus({ preventScroll: true });
      if (navigate(event)) {
        event.preventDefault();
      }
    }
  }

  /** The count of a search already answered stays until the new one is in. */
  function countSeries(): Promise<void> {
    return isAnswered ? found.refresh() : found.load();
  }

  async function lookAgain(key: string): Promise<void> {
    void countSeries();
    if (listsChapterTitles) {
      void readChapters(key);
    }
    await readSeries();
  }

  async function readSeries(): Promise<void> {
    const key = searchKey;
    const read = ++latestSeriesRead;
    listedSearch = query.search;
    const replacesAnswer = answeredKey !== key;
    if (replacesAnswer) {
      answeredKey = undefined;
      await results.start();
    } else {
      await results.load();
    }
    if (read !== latestSeriesRead || key !== searchKey) {
      return;
    }
    answeredKey = key;
    if (!replacesAnswer || !picksResults) {
      return;
    }
    const selected = activeSeries;
    if (
      selected === undefined &&
      shownSeries.kind === "loaded" &&
      shownSeries.isComplete
    ) {
      activeKey = undefined;
      return;
    }
    if (selected !== undefined) {
      await tick();
      const index = activeIndex;
      if (
        read === latestSeriesRead &&
        key === searchKey &&
        activeKey === selected.id &&
        index !== undefined
      ) {
        await revealResult?.(index);
      }
    }
  }

  function keepResultFocus(): void {
    const focused = document.activeElement;
    if (
      !shownLook.focusesResults ||
      !(focused instanceof HTMLElement) ||
      answerPane?.contains(focused) !== true
    ) {
      return;
    }
    void tick().then(() => {
      if (document.activeElement !== document.body) {
        return;
      }
      if (focused.isConnected) {
        focused.focus({ preventScroll: true });
      } else {
        focusField();
      }
    });
  }

  $effect.pre(() => {
    const areSeriesAnswered = shownSeries.kind !== "loading";
    const hasChapters = shownChapters.hits.length > 0;
    if (areSeriesAnswered || hasChapters || answerPane != null) {
      untrack(keepResultFocus);
    }
  });

  function showAllChapters(): void {
    expandedKey = searchKey;
    if (chapters.list.kind === "loaded") {
      chaptersKeptOnFailure = { key: searchKey, hits: chapters.list.items };
      void chapters.loadAll();
    } else if (chapters.list.kind === "failed") {
      void readAllChaptersAgain();
    }
  }

  async function readAllChaptersAgain(): Promise<void> {
    if (await readChapters(searchKey)) {
      await chapters.loadAll();
    }
  }

  async function readChapters(key: string): Promise<boolean> {
    chaptersAskedKey = key;
    listedChapterSearch = query.search;
    const look = ++latestChapterLook;
    if (chaptersAnsweredKey === key) {
      await chapters.load();
    } else {
      chaptersAnsweredKey = undefined;
      await chapters.start();
    }
    if (look !== latestChapterLook || key !== searchKey) {
      return false;
    }
    chaptersAnsweredKey = key;
    return true;
  }

  let isReturnToStart = returnedTo !== undefined;

  /** Reads the whole address rather than its query, so arriving at the same one again still starts over. */
  function startOverOnArrival(): void {
    const arrival = page.url;
    untrack(() => {
      if (isReturnToStart) {
        isReturnToStart = false;
        return;
      }
      query.startOver(searchTextIn(arrival));
    });
  }

  $effect.pre(startOverOnArrival);

  /** The book just closed may not be saved yet, and a search would find it as it was before. */
  async function catchUp(key: string): Promise<void> {
    await readingReportsFor(document).settled;
    if (key !== searchKey) {
      return;
    }
    void countSeries();
    void readSeries();
    if (
      listsChapterTitles &&
      (await readChapters(key)) &&
      expandedKey === key
    ) {
      await chapters.loadAll();
    }
  }

  beforeNavigate(({ from, to }) => {
    if (from !== null && LEADS_BACK.has(to?.route.id) && isLookingFor) {
      searchReturn.keep(addressOf(from.url), asLeft());
    }
  });

  function addressOf({
    pathname,
    search,
  }: Pick<URL, "pathname" | "search">): string {
    return `${pathname}${search}`;
  }

  function asLeft(): KeptSearch {
    return {
      asked: query.asked,
      search: query.search,
      answer: answerNow(),
      showsEveryChapter: expandedKey === searchKey,
      activeKey,
      adultContent:
        adultContent.reading.kind === "read"
          ? adultContent.reading.value
          : undefined,
      view:
        libraryView.reading.kind === "read"
          ? libraryView.reading.value
          : undefined,
    };
  }

  function answerNow(): KeptSearch["answer"] {
    const { count } = seriesPart;
    const series =
      isLookingFor && isAnswered && results.list.kind === "loaded"
        ? results.pagesThroughShown(results.list.items.length)
        : undefined;
    const titles =
      listsChapterTitles &&
      chaptersAnsweredKey === searchKey &&
      chapters.list.kind === "loaded"
        ? chapters.pagesThroughShown(chapters.list.items.length)
        : undefined;
    if (
      series === undefined ||
      count === undefined ||
      (listsChapterTitles && titles === undefined)
    ) {
      return undefined;
    }
    return {
      series,
      count,
      chapters:
        titles === undefined
          ? undefined
          : {
              pages: titles,
              total:
                chapterTotal?.key === searchKey ? chapterTotal.count : null,
            },
    };
  }

  let isReturnToRead = returnedTo !== undefined;
  $effect(() => {
    const key = searchKey;
    untrack(() => {
      if (isReturnToRead) {
        isReturnToRead = false;
        void catchUp(key);
        return;
      }
      expandedKey = undefined;
      chaptersKeptOnFailure = undefined;
      if (isLookingFor) {
        void lookAgain(key);
      } else {
        answeredKey = undefined;
        chaptersAskedKey = undefined;
        chaptersAnsweredKey = undefined;
        activeKey = undefined;
        found.clear();
      }
    });
  });

  onDestroy(() => {
    latestChapterFirstPage += 1;
  });

  onMount(() => {
    void libraryView.load();
    void adultContent.load();
  });

  $effect(() => {
    const visual = window.visualViewport;
    if (isIPhone && visual !== null) {
      return restsOnKeyboard(visual, document.documentElement);
    }
    return undefined;
  });

  onMount(() =>
    listenForLibraryChanges(() => {
      if (isLookingFor) {
        void countSeries();
        void readSeries();
        if (listsChapterTitles) {
          void readChapters(searchKey);
        }
      }
    }, reportFailure),
  );
</script>

<svelte:document onkeydown={takeKeysBack} />

{#snippet searchField()}
  <SearchField
    bind:input={searchInput}
    text={query.text}
    conditions={query.conditions}
    {filterPlace}
    onType={(typed: string, caret: number) => query.type(typed, caret)}
    onCompose={(typed: string) => {
      query.compose(typed);
    }}
    onRemove={toggle}
    onClear={() => {
      if (filterPlace === "token") {
        query.startOver("");
      } else {
        query.type("");
      }
    }}
    onEscape={close}
    listId={shownLook.isListbox ? listId : undefined}
    activeId={activeOptionId}
    hasChoices={shown.length > 0}
    onKey={navigate}
  />
{/snippet}

{#snippet chapterTitles({ key, words, shown }: ChapterPart)}
  {const { hits, count, isComplete, hasFailed } = $derived(shown)}
  <ChapterTitleResults
    hits={screenshotMode.isOn ? hits.map(standInChapterHit) : hits}
    {count}
    {isComplete}
    {hasFailed}
    isCurrent={key === searchKey && chaptersAnsweredKey === searchKey}
    startsExpanded={expandedKey === key}
    onShowAll={() => {
      showAllChapters();
    }}
    onNotConnected={(hit: ChapterHit) => {
      noticeNotConnected(notices, hit.title, () => {
        findChapterFolder(hit);
      });
    }}
    onFind={findChapterFolder}
    {words}
    {coverUrl}
    usesStandIns={screenshotMode.isOn}
    {adultTreatment}
  />
{/snippet}

{#if isMacToolbar}
  <PageToolbar>
    <Tooltip label={m.search_back()} aria-label={m.search_back()}>
      {#snippet child({ props })}
        <a
          {...props}
          href={resolve(SECTION_ROUTE_IDS.library)}
          data-back-link
          class={variantClasses("plain", "regular", true, "macos")}
        >
          <Icon name={backIcon("macos")} />
        </a>
      {/snippet}
    </Tooltip>
    <span
      class="truncate ps-sm text-native-title-bar-title/native-title-bar-title font-native-title-bar-title tracking-native-title-bar-title text-foreground"
    >
      {m.search_title()}
    </span>
    {@render field()}
  </PageToolbar>
{:else if hasToolbar}
  <PageToolbar>
    <Breadcrumb
      aria-label={m.series_breadcrumb()}
      class="flex items-center text-small text-muted min-inline-none"
    >
      <BreadcrumbItem>
        <a
          href={resolve(SECTION_ROUTE_IDS.library)}
          data-back-link
          class="transition-control hover:text-foreground"
        >
          {m.library_title()}
        </a>
      </BreadcrumbItem>
      <BreadcrumbSeparator />
      <BreadcrumbItem>
        <BreadcrumbPage class="text-foreground">
          {m.search_title()}
        </BreadcrumbPage>
      </BreadcrumbItem>
    </Breadcrumb>
  </PageToolbar>
{/if}
<div
  {@attach isIos && marksGroupedGround}
  data-ground={isIos ? "grouped" : undefined}
  data-search-view={isAndroidPhone || undefined}
  class={[
    "flex flex-col android:shrink-0",
    !isIos && "min-block-full",
    isAndroid ? "gap-xs" : "gap-search-gap",
    isAndroidPhone && ANDROID_SEARCH_VIEW.ground,
    isAndroidPhone && isLookingFor && ANDROID_SEARCH_VIEW.results,
    hasToolbar && !(isMacToolbar && isLookingFor) && "pbs-xl",
    isIos && PAGE_GROUND,
  ]}
>
  {#if hasTabsAtTop}
    <header class="flex flex-col items-start">
      <div class="block-top-tab-bar-row flex items-center">
        <a
          href={resolve(SECTION_ROUTE_IDS.library)}
          aria-label={m.search_back()}
          data-back-link
          class={["flex items-center justify-center", NATIVE_TOP_BAR.barButton]}
        >
          <Icon name={backIcon("ios")} class="rtl:-scale-x-100" />
        </a>
      </div>
      <h1 class={["mbs-native-large-title-above", NATIVE_TOP_BAR.largeTitle]}>
        {m.search_title()}
      </h1>
    </header>
  {:else}
    <h1 class="sr-only">{m.search_title()}</h1>
  {/if}
  {#if isIPhone}
    <p
      aria-hidden="true"
      class={[
        "flex shrink-0 items-center justify-center min-block-native-target",
        NATIVE_TOP_BAR.barTitle,
      ]}
    >
      {m.library_title()}
    </p>
  {/if}
  <p role="status" class="sr-only">{announcement}</p>
  {#if isIPhone}
    <BottomEdge class="z-tab-bar" />
  {/if}
  {#if !isMacToolbar}
    <div
      data-search-bar={isAndroidPhone || undefined}
      class={[
        "flex items-center",
        isAndroidPhone
          ? ANDROID_SEARCH_VIEW.bar
          : ["gap-sm large:gap-md android:gap-md", IOS_SEARCH.bar],
      ]}
    >
      {#if !hasToolbar && !hasTabsAtTop}
        <Tooltip label={m.search_back()}>
          {#snippet child({ props })}
            <a
              {...props}
              href={resolve(SECTION_ROUTE_IDS.library)}
              aria-label={m.search_back()}
              data-back-link
              class={[
                "flex shrink-0 items-center justify-center rounded-full transition-control hover:tint-hover active:tint-pressed ios:max-medium:hidden",
                isAndroidPhone
                  ? ANDROID_SEARCH_VIEW.back
                  : [
                      "block-touch-target inline-touch-target android:m-xs",
                      ANDROID_BAR_BUTTON,
                    ],
              ]}
            >
              {#if data.appInfo.platform === "android"}
                <Icon name={backIcon("android")} class="rtl:-scale-x-100" />
              {:else}
                <ArrowLeft
                  size={BACK_ICON_SIZE}
                  aria-hidden="true"
                  class="rtl:-scale-x-100"
                />
              {/if}
            </a>
          {/snippet}
        </Tooltip>
      {/if}
      {@render field()}
    </div>
  {/if}
  {#if !isLookingFor}
    <SearchStart
      recent={screenshotMode.isOn ? [] : recent.entries}
      nowMs={Date.now()}
      isGrouped={isIos}
      onRun={type}
      onClear={() => {
        recent.clear();
      }}
    />
  {:else}
    {#if query.conditions.length > 0 && filterPlace === "row"}
      <ConditionChips
        conditions={query.conditions}
        onRemove={toggle}
        input={searchInput}
        look="row"
      />
    {/if}
    <ScopeChips
      scope={query.scope}
      onNarrow={(scope: SearchScope) => {
        query.narrowTo(scope);
      }}
    />
    {#if isAndroidPhone && narrowed !== undefined}
      <p class={ANDROID_SEARCH_VIEW.narrowed}>{narrowed}</p>
    {/if}
    {#if drawnAnswer !== undefined}
      {const { series, chapters } = $derived(drawnAnswer)}
      <div
        bind:this={answerPane}
        data-search-results-pane
        data-place-rows
        aria-busy={isBusy || undefined}
        class={[
          "flex flex-col",
          isAndroid ? "gap-xs" : "gap-search-gap",
          findsNothing && "flex-1",
        ]}
      >
        {#if series?.list.kind === "failed"}
          <p class="text-body text-muted">{m.search_failed()}</p>
        {:else if !drawsSeries && chapters !== undefined && chapters.shown.hits.length > 0}
          {#key chapters.key}
            {@render chapterTitles(chapters)}
          {/key}
        {:else if !drawsSeries}
          {#if chaptersFailAlone}
            <p class="text-body text-muted">{m.search_failed()}</p>
          {/if}
          {#if findsNothing}
            <NothingFound
              text={query.search.text}
              suggestion={shownSuggestion}
              onSuggest={(text: string) => {
                query.type(text);
              }}
            />
          {/if}
        {:else if series?.list.kind === "loaded"}
          <SearchResults
            onActiveOptionChange={(id: string | undefined) => {
              drawnOptionId = id;
            }}
            onRevealReady={(reveal: Reveal) => {
              revealResult = reveal;
            }}
            found={series.list.items}
            count={series.count}
            isComplete={series.list.isComplete}
            onNearEnd={() => {
              if (isAnswered) {
                void results.loadMore();
              }
            }}
            {coverUrl}
            usesStandIns={screenshotMode.isOn}
            {listId}
            {activeKey}
            onOpen={choose}
            onSelect={select}
            onFind={findSeriesFolder}
            onResultKey={shownLook.focusesResults
              ? navigateFromResult
              : undefined}
            words={series.words}
            {adultTreatment}
            view={libraryView.reading.kind === "read"
              ? libraryView.reading.value
              : undefined}
          />
          {#if chapters !== undefined && chapters.shown.hits.length > 0}
            {#key chapters.key}
              {@render chapterTitles(chapters)}
            {/key}
          {:else if chapters?.answer === "failed"}
            <p class="text-body text-muted">{m.search_failed()}</p>
          {/if}
        {/if}
      </div>
    {/if}
  {/if}
  <KeyHints platform={data.appInfo.platform} class="mbs-auto" />
</div>

<FindFolderSheet
  finder={folderFinder}
  platform={data.appInfo.platform}
  onCloseAutoFocus={returnFocusFromFolderSheet}
/>
