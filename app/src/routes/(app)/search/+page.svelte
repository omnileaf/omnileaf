<script lang="ts">
  import { ArrowLeft } from "@lucide/svelte";
  import { onDestroy, onMount, type Snippet, tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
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
    type ChapterHitPage,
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
  import { CountFailures } from "#lib/library/count-failures.svelte.ts";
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
  import { SECTION_ROUTE_IDS } from "#lib/navigation/sections.ts";
  import {
    EXPANDED_QUERY,
    NARROW_POINTER_QUERY,
    WindowWidth,
  } from "#lib/page/breakpoints.ts";
  import { followKeyboard } from "#lib/page/keyboard-inset.ts";
  import PageToolbar from "#lib/page/PageToolbar.svelte";
  import { variantClasses } from "#lib/components/ui/button/looks.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { backIcon } from "#lib/page/top-bar.ts";
  import { hasTopTabBar, phoneOf } from "#lib/page/platform.ts";
  import { GROUPED_GROUND } from "#lib/page/plates.ts";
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
    type FilterPlace,
    searchLook,
  } from "#lib/search/search-look.ts";
  import { searchTextIn } from "#lib/search/search-route.ts";
  import SearchField from "#lib/search/SearchField.svelte";
  import {
    SearchQuery,
    type SearchScope,
  } from "#lib/search/search-query.svelte.ts";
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

  interface Answer {
    readonly series: ListState<FoundSeries>;
    readonly count: number | undefined;
    readonly words: string;
    readonly chapters: ShownChapters;
    readonly chapterAnswer: ChapterAnswer;
    readonly chapterWords: string;
    readonly chapterKey: string;
  }

  let { data }: PageProps = $props();

  const screenshotMode = getScreenshotMode();
  const animations = getAnimationsSetting();
  const lookOf = $derived(screenshotMode.isOn ? standInLook : realLook);
  const recent = new RecentSearches(browserPreferenceStore());
  const adultContent = new StoredChoice<AdultContent>(
    {
      read: () => commands.libraryAdultContent(),
      store: (chosen: AdultContent) => commands.setLibraryAdultContent(chosen),
      fallback: { ...NEW_ADULT_CONTENT, treatment: "blur" },
    },
    choiceFailures(getNotices()),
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
  );
  const BACK_ICON_SIZE = 22;
  const DESKTOPS: readonly Platform[] = ["linux", "macos", "windows"];
  const isWide = new MediaQuery(EXPANDED_QUERY);
  const isNarrowPointer = new MediaQuery(NARROW_POINTER_QUERY);
  const hasToolbar = $derived(
    DESKTOPS.includes(data.appInfo.platform) &&
      (isWide.current || isNarrowPointer.current),
  );

  const query = new SearchQuery(filterWords(), getLocale());

  let listedSearch = query.search;
  const results = new PagedList<FoundSeries, SeriesCursor>(async (after) => {
    const page = await commands.librarySearch(after, listedSearch, "reasons");
    return page.status === "ok"
      ? {
          status: "ok",
          data: { items: page.data.series, next: page.data.next },
        }
      : page;
  });
  let listedChapterSearch = query.search;
  let latestChapterFirstPage = 0;
  let chapterTotal = $state<{
    readonly key: string;
    readonly count: number | null;
  }>();
  const chapters = new PagedList<
    ChapterHit,
    NonNullable<ChapterHitPage["next"]>
  >(async (after) => {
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
  });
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
  );

  const isLookingFor = $derived(hasSomethingToFind(query.search));
  const width = new WindowWidth();
  const field: Snippet = searchField;
  const isMacToolbar = $derived(
    hasToolbar && data.appInfo.platform === "macos",
  );
  const isIPhone = $derived(
    phoneOf(data.appInfo.platform, width.current) === "ios",
  );
  const hasTabsAtTop = $derived(
    hasTopTabBar(data.appInfo.platform, width.current),
  );
  const isGroupedStart = $derived(isIPhone && !isLookingFor);
  const isAndroidPhone = $derived(
    phoneOf(data.appInfo.platform, width.current) === "android",
  );
  const isAndroidTablet = $derived(
    data.appInfo.platform === "android" && !isAndroidPhone,
  );
  const narrowed = $derived(narrowedLine(query.conditions, query.search.text));
  const shownLook = $derived(
    searchLook(
      data.appInfo.platform,
      phoneOf(data.appInfo.platform, width.current),
    ),
  );
  const marksNotConnected = $derived(shownLook.notConnected !== undefined);
  const notices = getNotices();
  const folderFinder = noticingFolderFinder(
    notices,
    refreshAfterFindingFolder,
    () => screenshotMode.isOn,
  );
  const listsChapterTitles = $derived(
    data.appInfo.platform === "macos" || isAndroidPhone,
  );
  const filterPlace: FilterPlace = $derived.by(() => {
    if (isIPhone) {
      return "token";
    }
    return width.current === "compact" && !isAndroidPhone ? "row" : "field";
  });
  /** The search as typed with its edges trimmed, so a space after the words changes nothing. */
  const searchKey = $derived(JSON.stringify(query.search));
  let answeredKey: string | undefined = $state();
  let latestSeriesRead = 0;
  const isAnswered = $derived(answeredKey === searchKey);
  const shownSeries = $derived(
    isAnswered ? results.list : { kind: "loading" as const },
  );
  let chaptersAnsweredKey: string | undefined = $state();
  let chaptersAskedKey: string | undefined;
  let latestChapterLook = 0;
  let chaptersKeptOnFailure = $state<{
    readonly key: string;
    readonly hits: readonly ChapterHit[];
  }>();
  const shownChapters: ShownChapters = $derived.by(() => {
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
  const answer: Answer = $derived({
    series: shownSeries,
    count:
      found.reading.kind === "counting" &&
      shownSeries.kind === "loaded" &&
      shownSeries.isComplete
        ? shownSeries.items.length
        : found.count,
    words: query.search.text,
    chapters: shownChapters,
    chapterAnswer,
    chapterWords: query.search.text,
    chapterKey: searchKey,
  });
  let lastFound: Answer | undefined;
  /** Keeps what the search before found on screen until the new one has its answer, so the list never empties between two letters. */
  const drawnAnswer: Answer | undefined = $derived.by(() => {
    if (!isLookingFor) {
      lastFound = undefined;
      return undefined;
    }
    if (!isAnswerReady) {
      return lastFound;
    }
    const drawn = withChaptersKept(answer, lastFound);
    lastFound = findsAny(drawn) ? drawn : undefined;
    return drawn;
  });
  const drawnSeries: readonly FoundSeries[] = $derived(
    drawnAnswer?.series.kind === "loaded" ? drawnAnswer.series.items : [],
  );
  const drawsSeries = $derived(drawnSeries.length > 0);
  let answerPane: HTMLDivElement | null | undefined = $state();
  let revealedPane: HTMLDivElement | undefined;

  function findsAny({ series, chapters }: Answer): boolean {
    return (
      (series.kind === "loaded" && series.items.length > 0) ||
      chapters.hits.length > 0
    );
  }

  function withChaptersKept(now: Answer, before: Answer | undefined): Answer {
    return now.chapterAnswer === "waiting" &&
      before !== undefined &&
      before.chapters.hits.length > 0
      ? {
          ...now,
          chapters: before.chapters,
          chapterAnswer: before.chapterAnswer,
          chapterWords: before.chapterWords,
          chapterKey: before.chapterKey,
        }
      : now;
  }

  $effect(() => {
    const pane = answerPane;
    const canMove = animations.moves("loading") && !screenshotMode.isOn;
    if (pane == null || revealedPane === pane) {
      return;
    }
    revealedPane = pane;
    if (!canMove || typeof pane.animate !== "function") {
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
  let activeKey: string | undefined = $state();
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
    if (!isAndroidTablet) {
      await lookAgain(searchKey);
      return;
    }
    await Promise.all([readSeries(), found.load()]);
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
    focusField();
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

  function navigate(event: KeyboardEvent, from?: LibrarySeries): boolean {
    if (
      (!shownLook.isListbox && !isAndroidTablet) ||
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
      if (!shownLook.isListbox) {
        return false;
      }
      if (activeSeries === undefined) {
        return false;
      }
      const option =
        activeOptionId === undefined
          ? null
          : document.getElementById(activeOptionId);
      if (option !== null) {
        const bounds = option.getBoundingClientRect();
        const viewport = scrollerOf(option).getBoundingClientRect();
        if (bounds.bottom > viewport.top && bounds.top < viewport.bottom) {
          open(activeSeries);
        }
      }
      return true;
    }
    const list = document.getElementById(listId);
    const index = isAndroidTablet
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
    if (isAndroidTablet) {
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
      focusField();
    }
  }

  async function lookAgain(key: string): Promise<void> {
    void found.load();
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
    const replacesList = replacesAnswer && drawsSeries;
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
    if (replacesList) {
      await showListFromItsStart();
      if (read !== latestSeriesRead || key !== searchKey) {
        return;
      }
    }
    if (!replacesAnswer || !shownLook.isListbox) {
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

  async function showListFromItsStart(): Promise<void> {
    await tick();
    if (answerPane != null) {
      scrollerOf(answerPane).scrollTop = 0;
    }
  }

  function keepSeriesResultFocus(): void {
    const focused = document.activeElement;
    if (
      !isAndroidTablet ||
      !(focused instanceof HTMLElement) ||
      document.getElementById(listId)?.contains(focused) !== true
    ) {
      return;
    }
    void tick().then(() => {
      if (!focused.isConnected && document.activeElement === document.body) {
        focusField();
      }
    });
  }

  $effect.pre(() => {
    if (shownSeries.kind !== "loading" || answerPane != null) {
      untrack(keepSeriesResultFocus);
    }
  });

  function showAllChapters(): void {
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

  /** Reads the whole address rather than its query, so arriving at the same one again still starts over. */
  function startOverOnArrival(): void {
    const arrival = page.url;
    untrack(() => {
      query.startOver(searchTextIn(arrival));
    });
  }

  $effect.pre(startOverOnArrival);

  $effect(() => {
    const key = searchKey;
    untrack(() => {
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

  /** Asks for the chapter titles a search left unasked while its window listed none, once the window comes to list them. */
  $effect(() => {
    if (listsChapterTitles) {
      untrack(() => {
        if (isLookingFor && chaptersAskedKey !== searchKey) {
          void readChapters(searchKey);
        }
      });
    }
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
      return followKeyboard(visual, document.documentElement);
    }
    return undefined;
  });

  onMount(() =>
    listenForLibraryChanges(() => {
      if (isLookingFor) {
        void readSeries();
        void found.load();
        if (listsChapterTitles) {
          void readChapters(searchKey);
        }
      }
    }, reportFailure),
  );
</script>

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

{#snippet chapterTitles({ chapters, chapterWords, chapterKey }: Answer)}
  {@const { hits, count, isComplete, hasFailed } = chapters}
  <ChapterTitleResults
    hits={screenshotMode.isOn ? hits.map(standInChapterHit) : hits}
    {count}
    {isComplete}
    {hasFailed}
    isCurrent={chapterKey === searchKey && chaptersAnsweredKey === searchKey}
    onShowAll={() => {
      showAllChapters();
    }}
    onNotConnected={(hit: ChapterHit) => {
      noticeNotConnected(notices, hit.title, () => {
        findChapterFolder(hit);
      });
    }}
    onFind={findChapterFolder}
    words={chapterWords}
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
  data-ground={isGroupedStart ? "grouped" : undefined}
  data-search-view={isAndroidPhone || undefined}
  class={[
    "flex flex-col min-block-full ios:max-medium:flex-none",
    isAndroidPhone ? "gap-xs" : "gap-search-gap",
    isAndroidPhone && ANDROID_SEARCH_VIEW.ground,
    isAndroidPhone && isLookingFor && ANDROID_SEARCH_VIEW.results,
    hasToolbar && !(isMacToolbar && isLookingFor) && "pbs-xl",
    hasTabsAtTop && "pbs-below-top-tab-bar",
    isGroupedStart && GROUPED_GROUND,
  ]}
>
  <h1 class="sr-only">{m.search_title()}</h1>
  <p role="status" class="sr-only">{announcement}</p>
  {#if !isMacToolbar}
    <div
      data-search-bar={isAndroidPhone || undefined}
      class={[
        "flex items-center",
        isAndroidPhone
          ? ANDROID_SEARCH_VIEW.bar
          : "gap-sm large:gap-md ios:max-medium:fixed ios:max-medium:inset-s-native-search-bar-start ios:max-medium:inset-e-native-bottom-bar-end ios:max-medium:inset-be-floating-lift ios:max-medium:z-tab-bar",
      ]}
    >
      {#if !hasToolbar}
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
                  : "block-touch-target inline-touch-target",
              ]}
            >
              {#if isAndroidPhone}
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
      isGrouped={isIPhone}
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
      {@const { series, chapters } = drawnAnswer}
      <div
        bind:this={answerPane}
        data-search-results-pane
        class={[
          "flex flex-col",
          isAndroidPhone ? "gap-xs" : "gap-search-gap",
          findsNothing && "flex-1",
        ]}
      >
        {#if series.kind === "failed"}
          <p class="text-body text-muted">{m.search_failed()}</p>
        {:else if !drawsSeries && chapters.hits.length > 0}
          {#key drawnAnswer.chapterKey}
            {@render chapterTitles(drawnAnswer)}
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
        {:else if series.kind === "loaded"}
          <SearchResults
            onActiveOptionChange={(id: string | undefined) => {
              drawnOptionId = id;
            }}
            onRevealReady={(reveal: Reveal) => {
              revealResult = reveal;
            }}
            found={series.items}
            count={drawnAnswer.count}
            isComplete={series.isComplete}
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
            onResultKey={isAndroidTablet ? navigateFromResult : undefined}
            words={drawnAnswer.words}
            {adultTreatment}
            view={libraryView.reading.kind === "read"
              ? libraryView.reading.value
              : undefined}
          />
          {#if listsChapterTitles && chapters.hits.length > 0}
            {#key drawnAnswer.chapterKey}
              {@render chapterTitles(drawnAnswer)}
            {/key}
          {:else if drawnAnswer.chapterAnswer === "failed"}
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
