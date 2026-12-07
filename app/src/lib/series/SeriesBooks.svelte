<script lang="ts">
  import {
    BookmarkMinus,
    BookmarkPlus,
    Eye,
    EyeOff,
    Trash,
    X,
  } from "@lucide/svelte";
  import { tick, untrack } from "svelte";
  import { MediaQuery, SvelteMap } from "svelte/reactivity";

  import { beforeNavigate } from "$app/navigation";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Card } from "#lib/components/ui/card/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type {
    BookSection,
    Platform,
    ReadMark,
    RemovalTarget,
    SeriesBook,
    SeriesBookListing,
  } from "#lib/ipc/bindings.ts";
  import RemoveFromLibraryDialog from "#lib/library/RemoveFromLibraryDialog.svelte";
  import { dateLocale } from "#lib/general/date-locale.ts";
  import { noteRemoval } from "#lib/library/removal-notice.ts";
  import { takeBackWithinScreen } from "#lib/navigation/back-within-screen.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { EXPANDED_QUERY, WindowWidth } from "#lib/page/breakpoints.ts";
  import { marksPicking, marksPickingBar } from "#lib/page/page-marks.ts";
  import { type PhonePlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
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
  import { standInBook } from "./series-stand-ins.ts";
  import type { BooksHeading } from "./books-heading";
  import type {
    BookmarkOutcome,
    SeriesBookCommands,
  } from "./series-book-commands";
  import BookTable from "./BookTable.svelte";
  import { Selection } from "#lib/page/selection.svelte.ts";
  import { endsOnBack } from "#lib/page/ends-on-back.svelte.ts";
  import BarControls from "./BarControls.svelte";
  import { type BarControl, PHONE_PICKING } from "./phone-picking";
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
    "text-small text-muted android:max-medium:tracking-native-row-subtitle";
  const ACTION_ICON_SIZE = 20;
  const MARKS = [
    { mark: "read", icon: Eye, label: m.series_mark_read },
    { mark: "unread", icon: EyeOff, label: m.series_mark_unread },
  ] as const;

  let {
    books,
    justRead,
    sections,
    seriesTitle,
    heading: shownHeading,
    listing,
    onListing,
    isComplete,
    onNearEnd,
    onLoadAll,
    onMark,
    onMarkWithUndo,
    onBookmark,
    onUndoBookmark,
    onRemoveBookmarks,
    onRestoreBookmarks,
    onRemove,
    onShowInFolder,
    onNotConnected,
    onFindFolder,
    platform,
    usesStandIns,
    onPickedCount,
    controls = OWN_CONTROLS,
    hasShownChoices = true,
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
    onUndoBookmark: SeriesBookCommands["undoBookmark"];
    onRemoveBookmarks: SeriesBookCommands["removeBookmarks"];
    onRestoreBookmarks: SeriesBookCommands["restoreBookmarks"];
    onRemove: SeriesBookCommands["remove"];
    onShowInFolder: SeriesBookCommands["showFile"];
    onNotConnected: (book: SeriesBook) => void;
    onFindFolder: (book: SeriesBook) => void;
    platform: Platform;
    usesStandIns: boolean;
    onPickedCount?: ((count: number | undefined) => void) | undefined;
    controls?: BooksControls;
    hasShownChoices?: boolean;
  } = $props();

  type Outcome =
    | { readonly kind: "none" }
    | {
        readonly kind: "marked";
        readonly mark: ReadMark;
        readonly count: number;
      }
    | { readonly kind: "bookmarked"; readonly count: number }
    | { readonly kind: "unbookmarked"; readonly count: number }
    | { readonly kind: "failed"; readonly action: "mark" | "bookmark" }
    | { readonly kind: "pickedAll"; readonly count: number };

  const selection = new Selection<BookId>();
  const lastSeenPicks = new SvelteMap<BookId, SeriesBook>();
  const isWide = new MediaQuery(EXPANDED_QUERY);
  const width = new WindowWidth();
  const phonePlatform = $derived(phoneOf(platform, width.current));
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
  const phone = $derived(
    phonePlatform === undefined ? undefined : PHONE_PICKING[phonePlatform],
  );
  const isPhonePicking = $derived(phone !== undefined && selection.isSelecting);
  const overTopBar = $derived(isPhonePicking ? phone?.overTopBar : undefined);
  const isPickingInFlow = $derived(
    selection.isSelecting && overTopBar === undefined,
  );
  const isPhonePickingInFlow = $derived(
    isPhonePicking && overTopBar === undefined,
  );
  const notices = getNotices();
  const headingId = $props.id();
  const headsListingChoices = $derived(
    phonePlatform === "android" && controls.kind === "own",
  );
  const showsOwnHeading = $derived(
    (controls.kind === "own" && !headsListingChoices) || isPickingInFlow,
  );
  const topBarCountId = `${headingId}-picked`;
  const labelledBy = $derived.by(() => {
    if (overTopBar !== undefined) {
      return topBarCountId;
    }
    return controls.kind === "above" && !isPickingInFlow
      ? controls.headingId
      : headingId;
  });
  const dates = $derived(
    new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" }),
  );
  let ownSearch = $state("");
  const search = $derived(
    controls.kind === "above" ? controls.search : ownSearch,
  );
  let isSearching = $state(false);
  let isShownCrowded = $state(false);
  const shownBooks = $derived(booksMatching(books, search, getLocale()));
  const ids = $derived(shownBooks.map((book) => book.id));

  let outcome: Outcome = $state({ kind: "none" });
  let section: HTMLElement | undefined = $state();
  let toolbar: HTMLElement | undefined = $state();
  let heading: HTMLElement | null = $state(null);
  let topBar: HTMLElement | undefined = $state();
  let topBarCount: HTMLElement | null = $state(null);
  let selectAllBox: HTMLElement | null = $state(null);

  const isPicking = $derived(selection.isSelecting || selection.count > 0);

  $effect(() => {
    const report = onPickedCount;
    report?.(selection.count > 0 ? selection.count : undefined);
    return () => {
      report?.(undefined);
    };
  });
  const isAllPicked = $derived(
    phone?.hasDeselectAll === true && isComplete && selection.hasAll(ids),
  );

  async function startPickingFrom(book: SeriesBook): Promise<void> {
    outcome = { kind: "none" };
    selection.begin(book.id);
    await tick();
    (topBarCount ?? heading)?.focus();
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
    if (isWide.current) {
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

  let isPickingAll = $state(false);

  $effect(() => {
    if (
      isPhonePicking &&
      phone?.endsWhenNonePicked === true &&
      selection.count === 0 &&
      !isPickingAll
    ) {
      void end();
    }
  });

  async function pickAll(): Promise<void> {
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
    if (!isPhonePicking) {
      outcome = { kind: "pickedAll", count: selection.count };
    }
  }

  async function markBooks(picked: BookId[], read: ReadMark): Promise<boolean> {
    const isMarked = await onMark(picked, read);
    outcome = isMarked
      ? { kind: "marked", mark: read, count: picked.length }
      : { kind: "failed", action: "mark" };
    return isMarked;
  }

  async function bookmarkSelected(picked: BookId[]): Promise<BookmarkOutcome> {
    const result = await onBookmark(picked);
    for (const id of result.newlyBookmarked) {
      const book = lastSeenPicks.get(id);
      if (book !== undefined) {
        lastSeenPicks.set(id, { ...book, isBookmarked: true });
      }
    }
    if (result.failed) {
      outcome = { kind: "failed", action: "bookmark" };
    } else if (result.newlyBookmarked.length > 0) {
      outcome = { kind: "bookmarked", count: result.newlyBookmarked.length };
    }
    return result;
  }

  async function markSwiped(book: SeriesBook, read: ReadMark): Promise<void> {
    const marked = await onMarkWithUndo([book.id], read, () => {
      const title = usesStandIns ? standInBook(book).title : book.title;
      return read === "read"
        ? m.series_marked_book_read({ title })
        : m.series_marked_book_unread({ title });
    });
    outcome = marked ? { kind: "none" } : { kind: "failed", action: "mark" };
  }

  async function removeBookmarks(
    removed: readonly SeriesBook[],
  ): Promise<boolean> {
    const cleared = await onRemoveBookmarks(removed.map((book) => book.id));
    if (cleared === undefined) {
      outcome = { kind: "failed", action: "bookmark" };
      return false;
    }
    if (cleared.length === 0) {
      return true;
    }
    outcome = { kind: "unbookmarked", count: cleared.length };
    const [only] = removed;
    notices.offerUndo({
      title:
        removed.length === 1 && only !== undefined
          ? m.series_removed_book_bookmark({ title: only.title })
          : m.series_removed_books_bookmarks({ count: cleared.length }),
      undo: () => {
        void onRestoreBookmarks(cleared);
      },
    });
    return true;
  }

  async function toggleBookmarks(
    toggled: readonly SeriesBook[],
  ): Promise<boolean> {
    const toggle = bookmarkToggleOf(toggled);
    return toggle.isBookmarking
      ? !(await bookmarkSelected([...toggle.books])).failed
      : await removeBookmarks(toggled);
  }

  async function swipeBookmark(book: SeriesBook): Promise<void> {
    const toggle = bookmarkToggleOf([book]);
    if (!toggle.isBookmarking) {
      await removeBookmarks([book]);
      return;
    }
    const { newlyBookmarked } = await bookmarkSelected([...toggle.books]);
    if (newlyBookmarked.length === 0) {
      return;
    }
    notices.offerUndo({
      title: m.series_bookmarked_book({ title: book.title }),
      undo: () => {
        void onUndoBookmark(book.id);
      },
    });
  }

  async function mark(read: ReadMark): Promise<void> {
    const marked = await onMarkWithUndo(selection.picked, read);
    outcome = marked ? { kind: "none" } : { kind: "failed", action: "mark" };
    if (marked) {
      await end();
    }
  }

  let removing = $state<RemovalTarget[] | undefined>();
  let isRemoving = $state(false);

  function askToRemoveBooks(ids: readonly BookId[]): void {
    removing = ids.map((id) => ({ kind: "book", id }));
  }

  function askToRemove(): void {
    askToRemoveBooks(selection.picked);
  }

  async function remove(deleteFiles: boolean): Promise<void> {
    if (removing === undefined) {
      return;
    }
    const targets = removing;
    isRemoving = true;
    const report = await onRemove(targets, deleteFiles);
    isRemoving = false;
    removing = undefined;
    if (report !== undefined) {
      noteRemoval(notices, report, usesStandIns);
      await end();
    }
  }

  const booksById = $derived(new Map(books.map((book) => [book.id, book])));

  $effect(() => {
    const listed = booksById;
    const picked = new Set(selection.picked);
    untrack(() => {
      for (const id of lastSeenPicks.keys()) {
        if (!picked.has(id)) {
          lastSeenPicks.delete(id);
        }
      }
      for (const id of picked) {
        const book = listed.get(id);
        if (book !== undefined) {
          lastSeenPicks.set(id, book);
        }
      }
    });
  });

  const pickedBooks = $derived(
    selection.picked
      .map((id) => booksById.get(id) ?? lastSeenPicks.get(id))
      .filter((book) => book !== undefined),
  );
  const pickedBookmarking = $derived(
    bookmarkToggleOf(pickedBooks).isBookmarking,
  );

  async function toggleBookmarksPicked(): Promise<void> {
    if (await toggleBookmarks(pickedBooks)) {
      await end();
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
    if (navigation.type === "popstate" && navigation.delta < 0 && isPicking) {
      navigation.cancel();
      void end();
    }
  });

  function announced(shown: Outcome): string {
    switch (shown.kind) {
      case "none":
        return "";
      case "marked":
        return shown.mark === "read"
          ? m.series_marked_read({ count: shown.count })
          : m.series_marked_unread({ count: shown.count });
      case "bookmarked":
        return m.series_bookmarked_books({ count: shown.count });
      case "unbookmarked":
        return m.series_removed_books_bookmarks({ count: shown.count });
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
    ownSearch = "";
    if (searchPlace === "inPlaceOfShown") {
      isSearching = false;
    }
  }

  function endPicking(): void {
    void end();
  }

  function pickAllShown(): void {
    void pickAll();
  }

  function pickNone(): void {
    selection.pickOnly([]);
  }
</script>

<svelte:window
  {@attach shortcut(
    ...(isPicking ? [{ key: "Escape", run: endUnlessFromDialog }] : []),
    ...(isWide.current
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

{#snippet barControls(controls: readonly BarControl[])}
  <BarControls
    {controls}
    {isPickingAll}
    {isAllPicked}
    onEnd={endPicking}
    onPickAll={pickAllShown}
    onPickNone={pickNone}
  />
{/snippet}

<section
  bind:this={section}
  {@attach selection.isSelecting && marksPicking}
  aria-labelledby={labelledBy}
  class="flex flex-col gap-sm"
>
  {#if showsOwnHeading}
    <div
      {@attach isPhonePickingInFlow && marksPickingBar}
      class={[
        "flex items-center gap-sm min-block-series-back",
        isPickingInFlow &&
          "sticky -inset-bs-page-top z-series-bar -mx-page-start px-page-start pbs-series-bar-top pbe-xs",
        isPhonePickingInFlow
          ? "flex-wrap bg-native-grouped-ground"
          : isPickingInFlow && "bg-background",
      ]}
    >
      {#if isPhonePickingInFlow}
        {@render barControls(phone?.leading ?? [])}
      {:else if isPickingInFlow}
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
        aria-live={isPhonePickingInFlow ? "polite" : undefined}
        class={[
          BOOKS_HEADING,
          isPickingInFlow && "flex-1",
          isPhonePickingInFlow && [
            "wrap-break-word max-inline-full",
            phone?.title,
          ],
          isWide.current && "sr-only",
        ]}
      >
        {isPickingInFlow
          ? m.series_selected_count({ count: selection.count })
          : shownHeading.title}
      </h2>
      {#if isPhonePickingInFlow}
        {@render barControls(phone?.trailing ?? [])}
      {:else if !isPickingInFlow && !isWide.current}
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
  {#if overTopBar !== undefined && phone !== undefined}
    <PickingTopBar
      bind:element={topBar}
      bind:countElement={topBarCount}
      picking={phone}
      look={overTopBar}
      count={selection.count}
      countId={topBarCountId}
      {isPickingAll}
      {isAllPicked}
      onEnd={endPicking}
      onPickAll={pickAllShown}
      onPickNone={pickNone}
    />
  {/if}
  {#if platform === "windows" && selection.count > 0}
    <WindowsSelectionBar
      bind:element={toolbar}
      count={selection.count}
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
        ownSearch = typed;
        if (!isComplete) {
          void onLoadAll();
        }
      }}
      onShownCrowded={(isCrowded: boolean) => {
        isShownCrowded = isCrowded;
      }}
      {searchPlace}
      bind:isSearching
      head={headsListingChoices ? listingHead : undefined}
      {hasShownChoices}
    />
  {/if}
  {#if isComplete && shownBooks.length === 0}
    <NoShownBooks
      phone={phonePlatform}
      {search}
      shown={listing.shown}
      tab={phonePlatform === "android" && sections.length > 1
        ? (listing.section ?? undefined)
        : undefined}
      onClearSearch={clearSearch}
      onShowAll={() => {
        onListing({ shown: "all" });
      }}
    />
  {/if}
  {#if isWide.current}
    <BookTable
      bind:selectAllBox
      hasContextMenu={platform === "linux"}
      books={shownBooks}
      {dates}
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
            void bookmarkSelected(picked);
          }
        : undefined}
      onShowInFolder={hasFileCommands ? onShowInFolder : undefined}
      onDelete={isRowDeletable
        ? (picked: BookId[]) => {
            askToRemoveBooks(picked);
          }
        : undefined}
      {onNotConnected}
    />
    {#if selection.count > 0 && platform !== "windows"}
      <SelectionBar
        bind:element={toolbar}
        count={selection.count}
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
      {seriesTitle}
      hasTwoLineTitles={isShownCrowded}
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
            void toggleBookmarks([book]);
          }
        : undefined}
      onSwipeBookmark={isBookmarkedFromSheet
        ? (book: SeriesBook) => {
            void swipeBookmark(book);
          }
        : undefined}
      onDelete={isRowDeletable
        ? (book: BookId) => {
            askToRemoveBooks([book]);
          }
        : undefined}
      onShowFile={platform === "android" ? onShowInFolder : undefined}
      onSwiped={(book: SeriesBook, read: ReadMark) => {
        void markSwiped(book, read);
      }}
      {onNotConnected}
      {onFindFolder}
    />
    {#if isPhonePicking && phone !== undefined}
      <PickingToolbar
        bind:element={toolbar}
        picking={phone}
        count={selection.count}
        onMark={(read: ReadMark) => {
          void mark(read);
        }}
        bookmark={pickedBookmark}
        onDelete={askToRemove}
      />
    {:else if selection.isSelecting && selection.count > 0}
      <Card
        role="group"
        aria-label={m.series_selection_toolbar()}
        class="sticky inset-be-lg grid grid-cols-4 gap-2xs p-xs shadow-popover"
      >
        {#each MARKS as { mark: read, icon: MarkIcon, label } (read)}
          <Button
            type="button"
            look="bar-icon"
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
          class="flex-col text-caption font-semibold wrap-anywhere min-block-selection-action"
          onclick={askToRemove}
        >
          <Trash size={ACTION_ICON_SIZE} aria-hidden="true" />
          {m.library_delete()}
        </Button>
      </Card>
    {/if}
  {/if}
  <RemoveFromLibraryDialog
    targets={removing}
    isBusy={isRemoving}
    onConfirm={(deleteFiles: boolean) => {
      void remove(deleteFiles);
    }}
    onCancel={() => {
      removing = undefined;
    }}
  />
  <p
    role="status"
    class={outcome.kind === "failed" ? "text-body text-danger" : "sr-only"}
  >
    {announced(outcome)}
  </p>
</section>
