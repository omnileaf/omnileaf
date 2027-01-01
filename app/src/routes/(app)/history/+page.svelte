<script lang="ts">
  import BottomEdge from "#lib/page/BottomEdge.svelte";
  import {
    ArrowLeft,
    Eraser,
    LibraryBig,
    RotateCcwClock,
    Search,
  } from "@lucide/svelte";
  import { onMount, tick, untrack } from "svelte";
  import { MediaQuery, SvelteSet } from "svelte/reactivity";

  import { beforeNavigate, goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { navigating, page } from "$app/state";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { dateLocale } from "#lib/general/date-locale.ts";
  import { getTimeFormatSetting } from "#lib/general/time-format.svelte.ts";
  import type { HistoryEntryActions } from "#lib/history/history-entry-actions.ts";
  import HistorySeriesRow from "#lib/history/HistorySeriesRow.svelte";
  import { historySeries } from "#lib/history/history-series.ts";
  import HistorySearchField from "#lib/history/HistorySearchField.svelte";
  import {
    groupSeconds,
    type HistoryGroupName,
    historyGroups,
  } from "#lib/history/history-groups.ts";
  import { readingTime } from "#lib/history/reading-time.ts";
  import { whenFormats } from "#lib/history/history-line.ts";
  import {
    ENTRY_WORDS,
    historyEntryLook,
  } from "#lib/history/history-entry-look.ts";
  import { historyList } from "#lib/history/history-list.svelte.ts";
  import {
    heldInPlace,
    historyPlaces,
    type HistoryPlaces,
    historyReadTo,
  } from "#lib/history/held-history.ts";
  import {
    offerClearingUndo,
    offerRemovalUndo,
    readAgainAfterUndo,
  } from "#lib/history/history-undo.ts";
  import { getOpenGroupsMemory } from "#lib/history/open-groups.ts";
  import { RowsCloseUp } from "#lib/history/rows-close-up.ts";
  import {
    deviceLocale,
    firstDayOfWeek,
    localDayOf,
    weekStartOf,
  } from "#lib/history/local-date.ts";
  import { commands, type HistoryEntry } from "#lib/ipc/bindings.ts";
  import { CoversArrive } from "#lib/library/covers-arrive.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import {
    depth,
    followsHistoryForBack,
  } from "#lib/navigation/android-back.ts";
  import { bottomSearch } from "#lib/navigation/bottom-search.svelte.ts";
  import { pinRows } from "#lib/navigation/pinned-rows.ts";
  import { getReaderReturns } from "#lib/navigation/reader-returns.ts";
  import { MAY_LAPSE, noticeFailureOf } from "#lib/notices/notice-failure.ts";
  import { getNotices, type UndoOffer } from "#lib/notices/notices.ts";
  import { getUndoSetting } from "#lib/notices/undo-setting.svelte.ts";
  import { hasTopTabBar } from "#lib/page/platform.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { EMPTY_ACTION_GAP } from "#lib/page/empty-action.ts";
  import { endsOnBack } from "#lib/page/ends-on-back.svelte.ts";
  import { variantClasses } from "#lib/components/ui/button/looks.ts";
  import { keepsRound } from "#lib/components/ui/button/round-button.ts";
  import { TABLET_QUERY, WindowWidth } from "#lib/page/breakpoints.ts";
  import { restsOnKeyboard } from "#lib/page/keyboard-inset.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { NATIVE_TOP_BAR } from "#lib/page/top-bar.ts";
  import EmptyState from "#lib/page/EmptyState.svelte";
  import { holdPhoneForm } from "#lib/page/phone-form.svelte.ts";
  import { whenInView } from "#lib/paging/in-view.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { READER_ROUTE_ID } from "#lib/reader/reader-route.ts";
  import { readingReportsFor } from "#lib/reader/reading-report.ts";
  import CollectionHeading from "#lib/screenshot-mode/CollectionHeading.svelte";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { ANDROID_SEARCH_VIEW, IOS_SEARCH } from "#lib/search/search-look.ts";
  import { RowSwipe } from "#lib/series/row-swipe.svelte.ts";
  import { numberedNames } from "#lib/series-sections/book-number-words.ts";
  import { marksGroupedGround } from "#lib/page/page-marks.ts";
  import { PAGE_GROUND } from "#lib/page/plates.ts";
  import { shortcut } from "#lib/shortcut.ts";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const ANDROID_HISTORY_SEARCH_BAR =
    "-ms-page-start -me-page-end -mbs-title-gap gap-xs px-sm block-native-top-bar";
  const WIDE_ANDROID_BAR_BUTTON =
    "large:block-native-button large:inline-native-button";
  const ICON_SIZE = 18;
  const IOS_BAR_ICON_SIZE = 22;
  const FIELD_ICON_SIZE = 16;
  const ANDROID_ACTION_ICON_SIZE = 20;
  const IOS_ACTION_ICON_SIZE = 20;
  const SKELETON_ROWS = 6;
  const OUTLINED_GO_TO_LIBRARY =
    "flex items-center gap-sm rounded-full border border-border bg-card px-lg font-medium min-block-touch-target hover:tint-hover active:tint-pressed desktop:min-block-pointer-button";
  const DIMMED = "opacity-38";
  const GROUP_NAMES = {
    today: m.history_today,
    yesterday: m.history_yesterday,
    thisWeek: m.history_this_week,
    earlier: m.history_earlier,
  } satisfies Record<HistoryGroupName, () => string>;

  const screenshotMode = getScreenshotMode();
  const notices = getNotices();
  const undo = getUndoSetting();
  const timeFormat = getTimeFormatSetting();
  const formats = $derived(whenFormats(dateLocale(), timeFormat.hourCycle));
  const platform = $derived(data.appInfo.platform);
  const searchesInAField = $derived(platform !== "android");
  holdPhoneForm("uprightAndroidTablet");
  const width = new WindowWidth();
  const textScale = new TextScale();
  const isTextEnlarged = $derived(textScale.shown > 1);
  const isTablet = new MediaQuery(TABLET_QUERY);
  const entryLook = $derived(
    historyEntryLook(platform, width.current, isTablet.current),
  );
  const headingId = $props.id();
  const android = new AndroidPhone();
  const ios = new IosPhone();
  const swipe = new RowSwipe((side) => side === "towardStart");
  const goToLibraryLook = $derived.by(() => {
    if (platform === "ios") {
      return variantClasses("primary", "large", false, platform);
    }
    return platform === "android"
      ? `gap-sm ${variantClasses("primary", "regular", false, platform)}`
      : OUTLINED_GO_TO_LIBRARY;
  });
  const barIconSize = $derived(ios.isOn ? IOS_BAR_ICON_SIZE : ICON_SIZE);

  const openGroupsMemory = getOpenGroupsMemory();
  const shownAtDepth = depth.level;
  const openGroups = new SvelteSet(
    untrack(() =>
      openGroupsMemory.placeToRestore(
        navigating.type ?? "enter",
        shownAtDepth,
        page.url,
      ),
    ),
  );
  const historyReturn = getReaderReturns().history;
  const returned = untrack(() =>
    historyReturn.take(navigating.type, page.url.pathname),
  );
  const returnedTo = returned?.screen;
  beforeNavigate(({ from, to }) => {
    if (from === null) {
      return;
    }
    openGroupsMemory.leave(shownAtDepth, from.url, [...openGroups]);
    if (to?.route.id === READER_ROUTE_ID) {
      keepForTheWayBack(from.url.pathname);
    }
  });

  let matching = $state(returnedTo?.matching ?? "");
  let isSearching = $state(returnedTo?.isSearching ?? false);
  let wasCleared = $state(false);
  let wideField = $state<HTMLInputElement | null>(null);
  let narrowField = $state<HTMLInputElement | null>(null);
  let today = $state(localDayOf(new Date()));
  const calendar = $derived({
    today,
    weekStart: weekStartOf(today, firstDayOfWeek(deviceLocale())),
  });
  const history = historyList(
    () => ({
      kind: "books",
      matching,
      ...(screenshotMode.isOn ? {} : { names: numberedNames() }),
    }),
    returned === undefined
      ? undefined
      : {
          ...returned.screen.pages,
          items: historyReadTo(returned.screen.pages.items, returned.booksLeft),
        },
  );
  /** Where the books stay while this visit goes on, until another list is asked for. */
  let places: HistoryPlaces | undefined = $state.raw(returnedTo?.places);
  const listed = $derived(
    history.list.kind === "loaded"
      ? {
          items:
            places === undefined
              ? history.list.items
              : heldInPlace(history.list.items, places),
          isComplete: history.list.isComplete,
        }
      : undefined,
  );
  const groups = $derived(
    listed === undefined
      ? []
      : historyGroups(listed.items, calendar).map((group) => ({
          ...group,
          series: historySeries(group.entries),
        })),
  );

  const hasNothingToActOn = $derived(
    ios.isOn && (listed === undefined || listed.items.length === 0),
  );

  const actions: HistoryEntryActions = {
    continueReading: (entry) => {
      void goto(resolve("/read/[book]", { book: entry.book }));
    },
    openSeries: (entry) => {
      void goto(resolve("/(app)/series/[id]", { id: entry.series }));
    },
    remove: (entry) => {
      void remove(entry, focusAfter(entry.book));
    },
  };

  function whereUndoIsOff(): Pick<UndoOffer, "body"> {
    return (android.isOn || ios.isOn) && !undo.rules.isOffered
      ? { body: m.history_undo_off() }
      : {};
  }

  const removing = new SvelteSet<HistoryEntry["book"]>();

  /** Asks once while a removal is under way, as a second one would record the first one's mark, which Undo would then put back. */
  async function remove(
    entry: HistoryEntry,
    nextFocus?: HTMLElement,
  ): Promise<void> {
    if (removing.has(entry.book)) {
      return;
    }
    removing.add(entry.book);
    try {
      await removeOnce(entry, nextFocus);
    } finally {
      removing.delete(entry.book);
    }
  }

  async function removeOnce(
    entry: HistoryEntry,
    nextFocus: HTMLElement | undefined,
  ): Promise<void> {
    const origin = document.activeElement;
    const removed = await commands.removeFromHistory(entry.book);
    if (removed.status === "error") {
      noticeFailureOf(
        notices,
        removed.error,
        m.history_remove_failed(),
        MAY_LAPSE,
      );
      return;
    }
    await reloadClosingUp();
    if (nextFocus !== undefined) {
      await restoreRemovalFocus({ previous: nextFocus, origin });
    }
    offerRemovalUndo(
      notices,
      undo.rules,
      { book: entry.book, mark: removed.data },
      whereUndoIsOff(),
    );
  }

  const motion = new AndroidMotion("navigation");
  const rowsCloseUp = new RowsCloseUp();
  const rowsArrive = new CoversArrive(motion, {
    isDue: returned === undefined,
  });
  let closesUp = false;

  async function reloadClosingUp(): Promise<void> {
    closesUp = true;
    try {
      await history.load();
      await tick();
    } finally {
      closesUp = false;
    }
  }

  async function clear(): Promise<void> {
    const cleared = await commands.clearHistory();
    if (cleared.status === "error") {
      noticeFailureOf(
        notices,
        cleared.error,
        m.history_clear_failed(),
        MAY_LAPSE,
      );
      return;
    }
    wasCleared = true;
    await history.load();
    offerClearingUndo(notices, cleared.data, whereUndoIsOff());
  }

  function find(text: string): void {
    matching = text;
    void startAfresh();
  }

  async function startAfresh(): Promise<void> {
    await history.start();
    places = undefined;
  }

  /** Where Back closes the search first, a search still open would make it take a step more, so it is read afresh without one. */
  function keepForTheWayBack(path: string): void {
    const pages =
      history.list.kind === "loaded"
        ? history.pagesThroughShown(history.list.items.length)
        : undefined;
    if (
      pages !== undefined &&
      !(isSearching && followsHistoryForBack(platform))
    ) {
      historyReturn.keep(path, {
        matching,
        isSearching,
        pages,
        places: historyPlaces(pages.items, places),
      });
    }
  }

  async function startSearching(): Promise<void> {
    isSearching = true;
    await tick();
    narrowField?.focus();
  }

  function stopSearching(): void {
    isSearching = false;
    find("");
  }

  let rowsArea = $state<HTMLElement | null>(null);
  $effect.pre(() => {
    if (listed === undefined || places === undefined) {
      return;
    }
    const area = untrack(() => rowsArea);
    if (area !== null) {
      void tick().then(
        pinRows(area, "[data-history-book], [data-history-series]"),
      );
    }
  });

  $effect.pre(() => {
    if (listed !== undefined && closesUp && rowsArea !== null) {
      const area = rowsArea;
      void tick().then(untrack(() => rowsCloseUp.from(area, motion.allowed)));
    }
  });

  $effect(() => {
    if (listed !== undefined) {
      const area = rowsArea;
      untrack(() => {
        rowsArrive.play(area, "[data-history-day], section > ul > li");
      });
    }
  });

  onMount(() => {
    const stopWatchingMask = screenshotMode.onMaskChanged(() => {
      rowsCloseUp.stop();
    });
    return () => {
      stopWatchingMask();
      rowsCloseUp.stop();
    };
  });

  const HISTORY_FOCUS_TARGETS =
    "[data-history-latest], [data-history-series], [data-history-book]";

  let focusBeforeRefresh: HTMLElement | undefined;
  $effect.pre(() => {
    const active = document.activeElement;
    focusBeforeRefresh =
      listed !== undefined &&
      active instanceof HTMLElement &&
      active.matches(HISTORY_FOCUS_TARGETS)
        ? active
        : undefined;
  });

  function visibleBooks(): HTMLAnchorElement[] {
    return [
      ...document.querySelectorAll<HTMLAnchorElement>("[data-history-book]"),
    ].filter((link) => link.closest("[inert]") === null);
  }

  function focusTargets(): HTMLElement[] {
    return [
      ...document.querySelectorAll<HTMLElement>(HISTORY_FOCUS_TARGETS),
    ].filter((link) => link.closest("[inert]") === null);
  }

  function besideTarget(
    links: readonly HTMLElement[],
    at: number,
  ): HTMLElement | undefined {
    return links[at + 1] ?? links[at - 1];
  }

  function focusAfter(book: HistoryEntry["book"]): HTMLElement | undefined {
    const links = focusTargets();
    const at = links.findIndex((link) => link.dataset.historyBook === book);
    return at === -1 ? undefined : besideTarget(links, at);
  }

  async function restoreRemovalFocus({
    previous,
    origin,
  }: {
    readonly previous: HTMLElement;
    readonly origin: Element | null;
  }): Promise<void> {
    await tick();
    const chosen = focusBeforeRefresh;
    const preferred =
      chosen?.isConnected && !chosen.closest("[inert]") ? chosen : previous;
    const book = preferred.dataset.historyBook;
    const target =
      book === undefined
        ? document.getElementById(preferred.id)
        : visibleBooks().find((link) => link.dataset.historyBook === book);
    const active = document.activeElement;
    if (
      target &&
      (active === document.body || active === origin || active === target)
    ) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  function moveThroughEntries(event: KeyboardEvent): void {
    const from = event.target;
    if (
      !(from instanceof HTMLElement) ||
      !from.matches(HISTORY_FOCUS_TARGETS)
    ) {
      return;
    }
    const links = focusTargets();
    const at = links.indexOf(from);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      links[at + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
      return;
    }
    if (event.key === "Delete" && from.dataset.historyBook !== undefined) {
      event.preventDefault();
      const entry = listed?.items.find(
        ({ book }) => book === from.dataset.historyBook,
      );
      if (entry !== undefined && !removing.has(entry.book)) {
        const next = besideTarget(links, at);
        next?.focus();
        void remove(entry, next);
      }
    }
  }

  function readAgain(): void {
    today = localDayOf(new Date());
    void history.load();
  }

  endsOnBack(() => isSearching, stopSearching);

  $effect.pre(() =>
    ios.isOn && isSearching
      ? bottomSearch.hold({ backLabel: m.history_back, close: stopSearching })
      : undefined,
  );

  $effect(() => {
    const visual = window.visualViewport;
    return ios.isOn && isSearching && visual !== null
      ? restsOnKeyboard(visual, document.documentElement)
      : undefined;
  });

  /** The books closed on the way back may not be saved yet, and would be listed as they were before. */
  async function catchUp(): Promise<void> {
    await readingReportsFor(document).settled;
    await history.load();
  }

  onMount(() => {
    void (returned === undefined ? history.start() : catchUp());
    const stopReadingAfterUndo = readAgainAfterUndo(reloadClosingUp);
    const stopListening = listenForLibraryChanges(readAgain, reportFailure);
    return () => {
      stopReadingAfterUndo();
      stopListening();
    };
  });
</script>

<svelte:window
  {@attach shortcut({
    key: "f",
    command: platform,
    shift: false,
    inTextFields: true,
    run: () => {
      if (wideField !== null && wideField.offsetParent !== null) {
        wideField.focus();
      } else {
        void startSearching();
      }
    },
  })}
/>

{#snippet headerActions()}
  <Tooltip label={m.history_search()}>
    {#snippet child({ props })}
      <Button
        {...props}
        look="icon"
        aria-label={m.history_search()}
        disabled={hasNothingToActOn}
        class={[
          "block-touch-target inline-touch-target hover:tint-hover active:tint-pressed",
          searchesInAField ? "search-field:hidden" : WIDE_ANDROID_BAR_BUTTON,
        ]}
        onclick={() => {
          void startSearching();
        }}
      >
        {#if platform === "android"}
          <Icon name="search" />
        {:else}
          <Search
            size={barIconSize}
            aria-hidden="true"
            class={[hasNothingToActOn && DIMMED]}
          />
        {/if}
      </Button>
    {/snippet}
  </Tooltip>
  {#if searchesInAField}
    <HistorySearchField
      bind:field={wideField}
      text={matching}
      {platform}
      look="field"
      class="hidden inline-library-search! search-field:flex"
      onFind={find}
    />
  {/if}
  <Tooltip label={m.history_clear()}>
    {#snippet child({ props })}
      <Button
        {...props}
        look="icon"
        aria-label={m.history_clear()}
        disabled={hasNothingToActOn}
        class={[
          "block-touch-target inline-touch-target hover:tint-hover active:tint-pressed",
          platform === "android"
            ? [WIDE_ANDROID_BAR_BUTTON, "large:me-xs"]
            : "large:block-pointer-button large:inline-pointer-button",
        ]}
        onclick={() => {
          void clear();
        }}
      >
        {#if platform === "android"}
          <Icon name="eraser" />
        {:else}
          <Eraser
            size={barIconSize}
            aria-hidden="true"
            class={[hasNothingToActOn && DIMMED]}
          />
        {/if}
      </Button>
    {/snippet}
  </Tooltip>
{/snippet}

{#snippet narrowSearch()}
  <HistorySearchField
    bind:field={narrowField}
    text={matching}
    {platform}
    look="bar"
    class="flex-1"
    onFind={find}
  />
{/snippet}

{#snippet content()}
  {#if isSearching}
    <h1 class="sr-only">{m.history_title()}</h1>
    {#if ios.isOn}
      <p
        aria-hidden="true"
        class={[
          "mbe-xl flex shrink-0 items-center justify-center min-block-native-target",
          NATIVE_TOP_BAR.barTitle,
        ]}
      >
        {m.history_title()}
      </p>
      <BottomEdge class="z-tab-bar" />
      <div class={["flex", IOS_SEARCH.bar]}>{@render narrowSearch()}</div>
    {:else}
      <div
        class={[
          "flex items-center",
          searchesInAField && "search-field:hidden",
          hasTopTabBar(platform, width.current) && "pbs-below-top-tab-bar",
          android.isOn ? ANDROID_HISTORY_SEARCH_BAR : "gap-sm",
        ]}
      >
        <Tooltip label={m.history_back()}>
          {#snippet child({ props })}
            <Button
              {...props}
              look="icon"
              aria-label={m.history_back()}
              class={[
                "shrink-0 hover:tint-hover active:tint-pressed",
                android.isOn
                  ? ANDROID_SEARCH_VIEW.back
                  : "block-touch-target inline-touch-target android:block-native-button android:inline-native-button",
              ]}
              onclick={stopSearching}
            >
              {#if platform === "android"}
                <Icon name="arrow-left" class="rtl:-scale-x-100" />
              {:else}
                <ArrowLeft
                  size={ICON_SIZE}
                  aria-hidden="true"
                  class="rtl:-scale-x-100"
                />
              {/if}
            </Button>
          {/snippet}
        </Tooltip>
        {@render narrowSearch()}
      </div>
    {/if}
  {:else}
    <div class="android:-me-md">
      <CollectionHeading
        {platform}
        title={m.history_title()}
        showsLabel={screenshotMode.showsLabel}
        actions={headerActions}
        largeTitle={platform === "android" ? false : undefined}
      />
    </div>
  {/if}

  {#if history.list.kind === "failed"}
    <p class="mbs-sm text-muted">{m.history_failed()}</p>
  {:else if history.list.kind === "loading"}
    <div
      role="status"
      aria-label={m.history_loading()}
      class={platform === "ios"
        ? ["mbs-lg", entryLook.day.list]
        : "mbs-lg flex flex-col gap-md android:gap-none android:max-medium:mbs-none android:max-medium:pbs-sm"}
    >
      {#each { length: SKELETON_ROWS }, row (row)}
        <div
          class={[
            "flex items-center",
            platform === "ios"
              ? "px-native-row-start py-native-row-block"
              : "ps-xs android:py-sm android:ps-none android:pe-sm",
            entryLook.coverGap,
          ]}
        >
          <Skeleton class={["shrink-0", entryLook.coverSkeleton]} />
          <div class={[ENTRY_WORDS, "gap-xs android:gap-sm"]}>
            <Skeleton
              class="block-sm inline-3/5 android:block-skeleton-book-line-android android:inline-7/10"
            />
            <Skeleton
              class="block-sm inline-4/5 android:block-md android:inline-9/20"
            />
          </div>
        </div>
      {/each}
    </div>
  {:else if listed === undefined || listed.items.length === 0}
    {#if matching.trim() !== ""}
      <EmptyState
        icon={Search}
        iosIcon="search"
        class="android:max-medium:-mbe-xl android:max-medium:px-sm"
        title={m.history_no_match({ text: matching.trim() })}
        body={m.history_no_match_body()}
      />
    {:else}
      <EmptyState
        icon={RotateCcwClock}
        iosIcon="history"
        class="android:max-medium:-mbe-xl"
        title={wasCleared ? m.history_cleared_title() : m.history_empty_title()}
        body={wasCleared ? m.history_cleared_body() : m.history_empty_body()}
      >
        <a
          {@attach keepsRound}
          href={resolve("/(app)")}
          class={[EMPTY_ACTION_GAP, goToLibraryLook]}
        >
          {#if platform === "android"}
            <Icon name="library" size={ANDROID_ACTION_ICON_SIZE} />
          {:else if platform === "ios"}
            <Icon name="library" size={IOS_ACTION_ICON_SIZE} />
          {:else}
            <LibraryBig size={FIELD_ICON_SIZE} aria-hidden="true" />
          {/if}
          {m.history_go_to_library()}
        </a>
      </EmptyState>
    {/if}
  {:else}
    <div
      bind:this={rowsArea}
      role="presentation"
      data-place-rows
      style:overflow-anchor={places === undefined ? undefined : "none"}
      class={[android.isOn && "relative", entryLook.day.days]}
      onkeydown={moveThroughEntries}
    >
      {#each groups as group, index (group.name)}
        <section aria-labelledby={`${headingId}-${String(index)}`}>
          <div data-history-day class={entryLook.day.head}>
            <h2
              id={`${headingId}-${String(index)}`}
              class={entryLook.day.heading}
            >
              {GROUP_NAMES[group.name]()}
            </h2>
            {#if entryLook.day.showsTotal}
              <span data-testid="group-total" class="text-detail text-muted">
                {readingTime(groupSeconds(group))}
              </span>
            {/if}
          </div>
          <ul
            aria-labelledby={`${headingId}-${String(index)}`}
            class={entryLook.day.list}
          >
            {#each group.series as series (series.key)}
              <HistorySeriesRow
                {series}
                bind:expanded={
                  () => openGroups.has(series.key),
                  (isOpen: boolean) => {
                    if (isOpen) {
                      openGroups.add(series.key);
                    } else {
                      openGroups.delete(series.key);
                    }
                  }
                }
                group={group.name}
                {formats}
                usesStandIns={screenshotMode.isOn}
                {isTextEnlarged}
                {actions}
                look={entryLook}
                swipe={ios.isOn ? swipe : undefined}
              />
            {/each}
          </ul>
        </section>
      {/each}
      {#if !listed.isComplete}
        {#key listed.items.length}
          <div
            aria-hidden="true"
            class="block-2xs"
            {@attach whenInView(() => {
              void history.loadMore();
            })}
          ></div>
        {/key}
      {/if}
    </div>
  {/if}
{/snippet}

{#if platform === "ios"}
  <div {@attach marksGroupedGround} data-ground="grouped" class={PAGE_GROUND}>
    {@render content()}
  </div>
{:else}
  {@render content()}
{/if}
