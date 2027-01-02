<script lang="ts">
  import {
    BookmarkMinus,
    BookmarkPlus,
    Eye,
    EyeOff,
    Trash,
    X,
  } from "@lucide/svelte";
  import { onDestroy, tick, untrack } from "svelte";

  import { beforeNavigate } from "$app/navigation";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Card } from "#lib/components/ui/card/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type {
    BookSection,
    Platform,
    ReadMark,
    SeriesBook,
    SeriesBookListing,
    SortDirection,
  } from "#lib/ipc/bindings.ts";
  import RemoveFromLibraryDialog from "#lib/library/RemoveFromLibraryDialog.svelte";
  import { dateLocale } from "#lib/general/date-locale.ts";
  import { isPersonsBack } from "#lib/navigation/back-goes-up.ts";
  import { takeBackWithinScreen } from "#lib/navigation/back-within-screen.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { takePhoneForm, WindowWidth } from "#lib/page/breakpoints.ts";
  import { marksPicking } from "#lib/page/page-marks.ts";
  import { PickingWidth } from "#lib/page/picking-width.ts";
  import { type PhonePlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { searchedBookNames } from "#lib/series-sections/book-number-words.ts";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    isChaptersOnly,
    type ListingChange,
  } from "#lib/series-sections/section-listing.ts";
  import { shortcut } from "#lib/shortcut.ts";

  import BookList from "./BookList.svelte";
  import BookListingChoices from "./BookListingChoices.svelte";
  import NoShownBooks from "./NoShownBooks.svelte";
  import { hasRowDelete } from "./book-actions";
  import type { BookRows, SearchPlace } from "./book-listing";
  import { booksMatching } from "./book-search";
  import { type BookmarkAction, bookmarkToggleOf } from "./bookmark-toggle";
  import { type BooksControls, OWN_CONTROLS } from "./books-controls";
  import { SeriesView } from "./series-view.svelte.ts";
  import { shownBookName } from "./series-stand-ins.ts";
  import type { BooksHeading } from "./books-heading";
  import { sayMarkFailed } from "./mark-failed-notice.ts";
  import { bookmarksAnnounced, PickedBooks } from "./picked-books.svelte.ts";
  import type { SeriesBookCommands } from "./series-book-commands";
  import BookTable from "./BookTable.svelte";
  import { Selection } from "#lib/page/selection.svelte.ts";
  import { endsOnBack } from "#lib/page/ends-on-back.svelte.ts";
  import { PHONE_PICKING, phonePickingLook } from "./phone-picking";
  import PickingToolbar from "./PickingToolbar.svelte";
  import PickingTopBar from "./PickingTopBar.svelte";
  import SelectionBar from "./SelectionBar.svelte";
  import WindowsSelectionBar from "./WindowsSelectionBar.svelte";

  type BookId = SeriesBook["id"];

  const PHONE_SEARCH_PLACES: Readonly<Record<PhonePlatform, SearchPlace>> = {
    ios: "besideShown",
    android: "inPlaceOfShown",
  };

  const ICON_SIZE = 18;
  const BOOKS_HEADING =
    "text-group-title font-semibold max-medium:text-native-books-heading/native-books-heading max-medium:font-native-books-heading max-medium:tracking-native-books-heading";
  const READ_SUMMARY =
    "text-small text-muted android:tracking-native-row-subtitle";
  const ACTION_ICON_SIZE = 20;
  const STUCK_BAR =
    "sticky -inset-bs-page-top z-series-bar -mx-page-start bg-background px-page-start pbs-series-bar-top pbe-xs";
  const MARKS = [
    { mark: "read", icon: Eye, label: m.series_mark_read },
    { mark: "unread", icon: EyeOff, label: m.series_mark_unread },
  ] as const;

  let {
    books,
    justRead,
    sections,
    seriesTitle,
    heading: seriesHeading,
    listing,
    onListing,
    isComplete,
    onNearEnd,
    onLoadAll,
    onMark,
    onMarkWithUndo,
    onBookmark,
    onRemoveBookmarks,
    onRemove,
    onShowInFolder,
    onNotConnected,
    onFindFolder,
    platform,
    usesStandIns,
    onPickedCount,
    controls = OWN_CONTROLS,
    hasShownChoices = true,
    orderedBy,
    view = new SeriesView(),
  }: {
    books: readonly SeriesBook[];
    justRead?: SeriesBook["id"] | undefined;
    sections: readonly BookSection[];
    seriesTitle: string;
    heading: BooksHeading;
    listing: SeriesBookListing;
    onListing: (change: ListingChange) => void;
    isComplete: boolean;
    onNearEnd: () => void;
    onLoadAll: () => Promise<void>;
    onMark: SeriesBookCommands["mark"];
    onMarkWithUndo: SeriesBookCommands["markWithUndo"];
    onBookmark: SeriesBookCommands["bookmark"];
    onRemoveBookmarks: SeriesBookCommands["removeBookmarks"];
    onRemove: SeriesBookCommands["remove"];
    onShowInFolder: SeriesBookCommands["showFile"];
    onNotConnected: (book: SeriesBook) => void;
    onFindFolder: (book: SeriesBook) => void;
    platform: Platform;
    usesStandIns: boolean;
    onPickedCount?: ((count: number | undefined) => void) | undefined;
    controls?: BooksControls | undefined;
    hasShownChoices?: boolean;
    orderedBy?: SortDirection | undefined;
    view?: SeriesView;
  } = $props();

  type Outcome =
    | { readonly kind: "none" }
    | { readonly kind: "marked"; readonly count: number }
    | { readonly kind: "bookmarked"; readonly count: number }
    | { readonly kind: "unbookmarked"; readonly count: number }
    | { readonly kind: "failed"; readonly action: "mark" | "bookmark" }
    | { readonly kind: "pickedAll"; readonly count: number };

  const shownHeading = $derived(
    (controls.kind === "above" ? undefined : controls.heading) ?? seriesHeading,
  );
  const selection = new Selection<BookId>();
  const phoneForm = takePhoneForm();
  const width = new WindowWidth();
  const isWide = $derived(width.current === "expanded" && platform !== "ios");
  const phonePlatform = $derived(phoneOf(platform, width.current));
  const emptyLook = $derived(
    controls.kind === "above" ? "android" : phonePlatform,
  );
  const hasFileCommands = $derived(
    platform === "windows" || platform === "macos" || platform === "linux",
  );
  const isRowDeletable = $derived(hasRowDelete(platform));
  const isBookmarkedFromSheet = $derived(phonePlatform === "android");
  const rows: BookRows = $derived(
    phonePlatform === "android" && isChaptersOnly(sections)
      ? "chapterRuns"
      : "books",
  );
  const searchPlace: SearchPlace = $derived(
    phonePlatform === undefined
      ? "besideShown"
      : PHONE_SEARCH_PLACES[phonePlatform],
  );
  const pickingWidth = new PickingWidth();
  const phone = $derived.by(() => {
    const picksAs = phoneOf(platform, pickingWidth.current);
    return picksAs === undefined ? undefined : PHONE_PICKING[picksAs];
  });
  const phoneLook = $derived(phonePickingLook(platform));
  const isPicking = $derived(selection.isSelecting || selection.count > 0);
  const picksWithBars = $derived(phone !== undefined && isPicking);
  const isPickingInFlow = $derived(
    selection.isSelecting && phone === undefined && platform !== "windows",
  );
  const notices = getNotices();
  const headingId = $props.id();
  const headsListingChoices = $derived(
    phonePlatform === "android" && controls.kind === "own",
  );
  const showsOwnHeading = $derived(
    (controls.kind !== "above" && !headsListingChoices) || isPickingInFlow,
  );
  const isHeadingUnseen = $derived(
    platform === "linux" && isWide && !isPickingInFlow,
  );
  const topBarCountId = `${headingId}-picked`;
  const labelledBy = $derived.by(() => {
    if (picksWithBars) {
      return topBarCountId;
    }
    return controls.kind === "above" && !isPickingInFlow
      ? controls.headingId
      : headingId;
  });
  const dates = $derived(
    new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" }),
  );
  const search = $derived(
    controls.kind === "own" ? view.bookSearch : controls.search,
  );
  let isShownCrowded = $state(false);
  const shownBooks = $derived(
    booksMatching(books, searchedBookNames, search, getLocale()),
  );
  const isNothingShown = $derived(isComplete && shownBooks.length === 0);
  const ids = $derived(shownBooks.map((book) => book.id));
  const pickedBooks = $derived(
    shownBooks.filter((book) => selection.has(book.id)),
  );
  const pickedIds = $derived(pickedBooks.map((book) => book.id));

  let outcome: Outcome = $state({ kind: "none" });
  let section: HTMLElement | undefined = $state();
  let toolbar: HTMLElement | undefined = $state();
  let heading: HTMLElement | null = $state(null);
  let topBar: HTMLElement | undefined = $state();
  let pickedCount: HTMLElement | null = $state(null);
  let selectAllBox: HTMLElement | null = $state(null);

  $effect(() => {
    const report = onPickedCount;
    report?.(selection.count > 0 ? pickedBooks.length : undefined);
    return () => {
      report?.(undefined);
    };
  });

  $effect(() => {
    if (!isComplete && selection.count > pickedBooks.length) {
      untrack(() => void onLoadAll());
    }
  });

  const isAllPicked = $derived(
    phone?.hasDeselectAll === true && isComplete && selection.hasAll(ids),
  );

  async function startPickingFrom(book: SeriesBook): Promise<void> {
    outcome = { kind: "none" };
    selection.begin(book.id);
    await tick();
    (pickedCount ?? heading)?.focus();
  }

  function isFocusHereOrLost(): boolean {
    const focused = document.activeElement;
    return (
      focused === null ||
      focused === document.body ||
      [section, toolbar, topBar].some(
        (part) => part?.contains(focused) === true,
      )
    );
  }

  let endings = 0;

  function focusAfterPicking(): HTMLElement | null {
    if (isWide) {
      return selectAllBox;
    }
    return controls.kind === "above"
      ? document.getElementById(controls.headingId)
      : heading;
  }

  async function end(): Promise<void> {
    const isFocusToKeep = isFocusHereOrLost();
    endings += 1;
    selection.end();
    if (isFocusToKeep) {
      await tick();
      focusAfterPicking()?.focus();
    }
  }

  let isGone = false;

  onDestroy(() => {
    isGone = true;
  });

  function failMarking(): void {
    if (isGone) {
      sayMarkFailed(notices);
      return;
    }
    outcome = { kind: "failed", action: "mark" };
  }

  async function endUnlessEnded(round: number): Promise<void> {
    if (selection.round === round) {
      await end();
    }
  }

  let isPickingAll = $state(false);

  $effect(() => {
    if (
      picksWithBars &&
      phone?.endsWhenNonePicked === true &&
      selection.count === 0 &&
      !isPickingAll
    ) {
      void end();
    }
  });

  let hasRemoved = false;

  async function focusAfterRemoval(event: Event): Promise<void> {
    if (!hasRemoved) {
      return;
    }
    hasRemoved = false;
    event.preventDefault();
    await tick();
    (focusAfterPicking() ?? heading)?.focus();
  }

  async function pickAll(): Promise<void> {
    if (picks.removing !== undefined) {
      return;
    }
    const endsBefore = endings;
    isPickingAll = true;
    try {
      await onLoadAll();
    } finally {
      isPickingAll = false;
    }
    if (endings !== endsBefore) {
      return;
    }
    selection.pickAll(ids);
    if (!picksWithBars) {
      outcome = { kind: "pickedAll", count: pickedBooks.length };
    }
  }

  async function markBooks(picked: BookId[], read: ReadMark): Promise<boolean> {
    const isMarked = await onMark(picked, read);
    if (!isMarked) {
      failMarking();
    } else if (read === "unread") {
      outcome = { kind: "none" };
    } else {
      outcome = { kind: "marked", count: picked.length };
    }
    return isMarked;
  }

  const picks = new PickedBooks({
    commands: () => ({
      bookmark: onBookmark,
      removeBookmarks: onRemoveBookmarks,
      remove: onRemove,
    }),
    notices,
    usesStandIns: () => usesStandIns,
    onShown: (shown) => {
      outcome = shown;
    },
  });

  async function remove(deleteFiles: boolean): Promise<void> {
    const ownPicks = picks.isAboutPicks ? selection.picked : [];
    await picks.remove(deleteFiles, ({ books: removed, closedTheQuestion }) => {
      hasRemoved = closedTheQuestion;
      if (selection.dropGone([...removed, ...ownPicks])) {
        void end();
      }
    });
  }

  async function markSwiped(book: SeriesBook, read: ReadMark): Promise<void> {
    const marked = await onMarkWithUndo([book.id], read, () => {
      const title = shownBookName(book, usesStandIns);
      return read === "read"
        ? m.series_marked_book_read({ title })
        : m.series_marked_book_unread({ title });
    });
    if (marked) {
      outcome = { kind: "none" };
    } else {
      failMarking();
    }
  }

  async function swipeBookmark(book: SeriesBook): Promise<void> {
    const toggle = bookmarkToggleOf([book]);
    if (!toggle.isBookmarking) {
      await picks.removeBookmarks([book]);
      return;
    }
    await picks.bookmark([...toggle.books], () =>
      m.series_bookmarked_book({
        title: shownBookName(book, usesStandIns),
      }),
    );
  }

  async function mark(read: ReadMark): Promise<void> {
    const { round } = selection;
    if (!(await onMarkWithUndo(pickedIds, read))) {
      failMarking();
      return;
    }
    outcome = { kind: "none" };
    await endUnlessEnded(round);
  }

  function askToRemove(): void {
    picks.askToRemovePicked(pickedIds);
  }

  const pickedBookmarking = $derived(
    bookmarkToggleOf(pickedBooks).isBookmarking,
  );

  async function toggleBookmarksPicked(): Promise<void> {
    const { round } = selection;
    if (await picks.toggleBookmarks(pickedBooks)) {
      await endUnlessEnded(round);
    }
  }

  const pickedBookmark: BookmarkAction = $derived({
    isBookmarking: pickedBookmarking,
    onBookmark: () => {
      void toggleBookmarksPicked();
    },
  });

  function isFromDialog(event: Event): boolean {
    return (
      event.target instanceof Element &&
      event.target.closest(`[aria-modal="true"]`) !== null
    );
  }

  function endUnlessFromDialog(event: KeyboardEvent): void {
    if (!isFromDialog(event)) {
      void end();
    }
  }

  $effect(() => {
    if (!isPicking) {
      return;
    }
    return takeBackWithinScreen(() => {
      void end();
    });
  });

  endsOnBack(
    () => isPicking,
    () => {
      void end();
    },
  );

  beforeNavigate((navigation) => {
    if (isPersonsBack(navigation) && isPicking) {
      navigation.cancel();
      void end();
    }
  });

  function announced(shown: Outcome): string {
    switch (shown.kind) {
      case "none":
        return "";
      case "marked":
        return m.series_marked_read({ count: shown.count });
      case "bookmarked":
      case "unbookmarked":
        return bookmarksAnnounced(shown);
      case "failed":
        return shown.action === "mark"
          ? m.series_mark_failed()
          : m.series_bookmark_failed();
      case "pickedAll":
        return m.series_selected_count({ count: shown.count });
    }
  }

  function clearSearch(): void {
    if (controls.kind === "above") {
      controls.onSearch("");
      return;
    }
    if (controls.kind === "beside") {
      controls.onClearSearch();
      return;
    }
    view.bookSearch = "";
    if (searchPlace === "inPlaceOfShown") {
      view.isFindingBooks = false;
    }
  }

  function endPicking(): void {
    void end();
  }

  function pickAllShown(): void {
    void pickAll();
  }

  function pickNone(): void {
    selection.unpickAll(ids);
  }
</script>

<svelte:window
  {@attach shortcut(
    ...(isPicking ? [{ key: "Escape", run: endUnlessFromDialog }] : []),
    ...(isWide
      ? [
          {
            key: "a",
            command: platform,
            run: () => {
              void pickAll();
            },
          },
        ]
      : []),
  )}
/>

{#snippet listingHead()}
  <div class="flex flex-1 flex-wrap items-baseline gap-x-sm min-inline-none">
    <h2 bind:this={heading} id={headingId} tabindex="-1" class={BOOKS_HEADING}>
      {shownHeading.title}
    </h2>
    <p class={READ_SUMMARY}>{shownHeading.line}</p>
  </div>
{/snippet}

<section
  {...phoneForm}
  bind:this={section}
  {@attach (selection.isSelecting || picksWithBars) && marksPicking}
  aria-labelledby={labelledBy}
  class={["flex flex-col", platform === "linux" ? "gap-lg pbe-lg" : "gap-sm"]}
>
  {#if showsOwnHeading}
    <div
      class={[
        "flex items-center gap-sm",
        isHeadingUnseen ? "sr-only" : "min-block-series-back",
        isPickingInFlow && STUCK_BAR,
      ]}
    >
      {#if isPickingInFlow}
        <Tooltip
          label={m.series_clear_selection()}
          type="button"
          aria-label={m.series_clear_selection()}
          onclick={() => {
            void end();
          }}
        >
          {#snippet child({ props })}
            <Button
              {...props}
              look="icon"
              class="shrink-0 border border-border bg-card block-series-back inline-series-back"
            >
              <X size={ICON_SIZE} aria-hidden="true" />
            </Button>
          {/snippet}
        </Tooltip>
      {/if}
      <h2
        bind:this={heading}
        id={headingId}
        tabindex="-1"
        class={[
          BOOKS_HEADING,
          isPickingInFlow && "flex-1",
          isWide && "sr-only",
        ]}
      >
        {isPickingInFlow
          ? m.series_selected_count({ count: pickedBooks.length })
          : shownHeading.title}
      </h2>
      {#if !isPickingInFlow && !isWide}
        <p class="flex-1 {READ_SUMMARY}">
          {shownHeading.line}
        </p>
      {:else if isPickingInFlow}
        <Button
          type="button"
          look="outline"
          aria-busy={isPickingAll}
          class="rounded-full px-md py-2xs text-detail min-block-series-back"
          onclick={() => {
            void pickAll();
          }}
        >
          {m.series_select_all()}
        </Button>
      {/if}
    </div>
  {/if}
  {#if picksWithBars}
    <PickingTopBar
      bind:element={topBar}
      bind:countElement={pickedCount}
      picking={phoneLook}
      count={pickedBooks.length}
      countId={topBarCountId}
      {isPickingAll}
      {isAllPicked}
      onEnd={endPicking}
      onPickAll={pickAllShown}
      onPickNone={pickNone}
    />
  {/if}
  {#if platform === "windows" && isPicking}
    <WindowsSelectionBar
      bind:element={toolbar}
      bind:countElement={pickedCount}
      class={isWide ? undefined : STUCK_BAR}
      count={pickedBooks.length}
      onPickAll={isWide ? undefined : pickAllShown}
      onMark={(read: ReadMark) => {
        void mark(read);
      }}
      bookmark={pickedBookmark}
      onDelete={askToRemove}
      onClear={() => {
        void end();
      }}
    />
  {:else if controls.kind === "own"}
    <BookListingChoices
      phone={phonePlatform}
      {listing}
      onChoose={onListing}
      {search}
      onSearch={(typed: string) => {
        view.bookSearch = typed;
        if (!isComplete) {
          void onLoadAll();
        }
      }}
      onShownCrowded={(isCrowded: boolean) => {
        isShownCrowded = isCrowded;
      }}
      {searchPlace}
      bind:isSearching={view.isFindingBooks}
      head={headsListingChoices ? listingHead : undefined}
      line={isWide ? (controls.countLine ?? shownHeading.title) : ""}
      findLabel={controls.findLabel}
      {hasShownChoices}
    />
    {#if controls.note !== undefined}
      <p class="text-small text-muted">{controls.note}</p>
    {/if}
  {/if}
  {#if isNothingShown}
    <NoShownBooks
      phone={emptyLook}
      {search}
      shown={listing.shown}
      tab={emptyLook === "android" && sections.length > 1
        ? (listing.section ?? undefined)
        : undefined}
      onClearSearch={clearSearch}
      onShowAll={() => {
        onListing({ shown: "all" });
      }}
    />
  {/if}
  {#if isWide}
    {#if !(isNothingShown && platform === "linux")}
      <BookTable
        bind:selectAllBox
        {justRead}
        hasContextMenu={platform === "linux"}
        books={shownBooks}
        {dates}
        {orderedBy}
        {isComplete}
        {onNearEnd}
        {selection}
        {isPickingAll}
        onPickAll={() => {
          void pickAll();
        }}
        onClear={() => {
          void end();
        }}
        onMark={(picked: BookId[], read: ReadMark) => {
          void markBooks(picked, read);
        }}
        onBookmark={hasFileCommands
          ? (picked: BookId[]) => {
              void picks.bookmark(picked);
            }
          : undefined}
        onShowInFolder={hasFileCommands ? onShowInFolder : undefined}
        onDelete={isRowDeletable
          ? (picked: BookId[]) => {
              picks.askToRemove(picked);
            }
          : undefined}
        {onNotConnected}
        {onFindFolder}
      />
    {/if}
    {#if selection.count > 0 && platform !== "windows" && !picksWithBars}
      <SelectionBar
        bind:element={toolbar}
        count={pickedBooks.length}
        onMark={(read: ReadMark) => {
          void mark(read);
        }}
        bookmark={pickedBookmark}
        onDelete={askToRemove}
        onClear={() => {
          void end();
        }}
      />
    {/if}
  {:else}
    <BookList
      phone={phonePlatform}
      books={shownBooks}
      {justRead}
      {rows}
      {orderedBy}
      {seriesTitle}
      hasTwoLineTitles={isShownCrowded}
      {usesStandIns}
      {isComplete}
      {onNearEnd}
      {selection}
      onStartPicking={(book: SeriesBook) => {
        void startPickingFrom(book);
      }}
      onPickedNone={() => {
        if (phone?.endsWhenNonePicked === true) {
          void end();
        }
      }}
      onMark={(picked: BookId[], read: ReadMark) => {
        void markBooks(picked, read);
      }}
      onToggleBookmark={isBookmarkedFromSheet
        ? (book: SeriesBook) => {
            void picks.toggleBookmarks([book]);
          }
        : undefined}
      onSwipeBookmark={isBookmarkedFromSheet
        ? (book: SeriesBook) => {
            void swipeBookmark(book);
          }
        : undefined}
      onDelete={isRowDeletable
        ? (book: BookId) => {
            picks.askToRemove([book]);
          }
        : undefined}
      onShowFile={platform === "android" ? onShowInFolder : undefined}
      onSwiped={(book: SeriesBook, read: ReadMark) => {
        void markSwiped(book, read);
      }}
      {onNotConnected}
      {onFindFolder}
      startsSection={controls.kind === "above" && !showsOwnHeading}
    />
    {#if isPickingInFlow && selection.count > 0}
      <Card
        role="group"
        aria-label={m.series_selection_toolbar()}
        class="sticky inset-be-lg grid grid-cols-4 gap-2xs p-xs shadow-popover"
      >
        {#each MARKS as { mark: read, icon: MarkIcon, label } (read)}
          <Button
            type="button"
            look="bar-icon"
            disabled={pickedBooks.length === 0}
            class="flex-col text-caption font-semibold wrap-anywhere min-block-selection-action"
            onclick={() => {
              void mark(read);
            }}
          >
            <MarkIcon size={ACTION_ICON_SIZE} aria-hidden="true" />
            {label()}
          </Button>
        {/each}
        <Button
          type="button"
          look="bar-icon"
          disabled={pickedBooks.length === 0}
          class="flex-col text-caption font-semibold wrap-anywhere min-block-selection-action"
          onclick={() => {
            void toggleBookmarksPicked();
          }}
        >
          {#if pickedBookmarking}
            <BookmarkPlus size={ACTION_ICON_SIZE} aria-hidden="true" />
            {m.series_bookmark()}
          {:else}
            <BookmarkMinus size={ACTION_ICON_SIZE} aria-hidden="true" />
            {m.series_remove_bookmark()}
          {/if}
        </Button>
        <Button
          type="button"
          look="bar-icon"
          disabled={pickedBooks.length === 0}
          class="flex-col text-caption font-semibold wrap-anywhere min-block-selection-action ios:text-danger"
          onclick={askToRemove}
        >
          <Trash size={ACTION_ICON_SIZE} aria-hidden="true" />
          {m.library_delete()}
        </Button>
      </Card>
    {/if}
  {/if}
  {#if picksWithBars}
    <PickingToolbar
      bind:element={toolbar}
      picking={phoneLook}
      count={pickedBooks.length}
      onMark={(read: ReadMark) => {
        void mark(read);
      }}
      bookmark={pickedBookmark}
      onDelete={askToRemove}
    />
  {/if}
  <RemoveFromLibraryDialog
    targets={picks.removing}
    isBusy={picks.isRemoving}
    onConfirm={(deleteFiles: boolean) => {
      void remove(deleteFiles);
    }}
    onCancel={() => {
      picks.keepBooks();
    }}
    onCloseAutoFocus={(event: Event) => {
      void focusAfterRemoval(event);
    }}
  />
  <p
    role="status"
    class={outcome.kind === "failed" ? "text-body text-danger" : "sr-only"}
  >
    {announced(outcome)}
  </p>
</section>
