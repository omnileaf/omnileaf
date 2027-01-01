<script lang="ts">
  import { ContextMenu } from "bits-ui";
  import { onDestroy, tick, untrack } from "svelte";
  import { on } from "svelte/events";

  import { beforeNavigate } from "$app/navigation";
  import type { ResolvedPathname } from "$app/types";
  import { ContextMenuTrigger } from "#lib/components/ui/context-menu/index.ts";
  import type {
    ReadMark,
    SeriesBook,
    SortDirection,
  } from "#lib/ipc/bindings.ts";
  import DragBox from "#lib/library/DragBox.svelte";
  import RemoveFromLibraryDialog from "#lib/library/RemoveFromLibraryDialog.svelte";
  import { DragSelect } from "#lib/library/drag-select.svelte.ts";
  import { MAY_LAPSE, noticeFailure } from "#lib/notices/notice-failure.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { openMenuFromKeys } from "#lib/page/menu-keys.ts";
  import { marksPicking } from "#lib/page/page-marks.ts";
  import { PickingWidth } from "#lib/page/picking-width.ts";
  import { currentPlatform, isPointer, phoneOf } from "#lib/page/platform.ts";
  import { Selection } from "#lib/page/selection.svelte.ts";
  import { isPersonsBack } from "#lib/navigation/back-goes-up.ts";
  import { focusPageHeading } from "#lib/navigation/page-heading.ts";
  import { endsOnBack } from "#lib/page/ends-on-back.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import BookContextMenu from "#lib/series/BookContextMenu.svelte";
  import { sayBookmarkFailed } from "#lib/series/bookmark-failed-notice.ts";
  import {
    type BookmarkAction,
    bookmarkToggleOf,
  } from "#lib/series/bookmark-toggle.ts";
  import { sayMarkFailed } from "#lib/series/mark-failed-notice.ts";
  import { phonePickingLook } from "#lib/series/phone-picking.ts";
  import PickingToolbar from "#lib/series/PickingToolbar.svelte";
  import PickingTopBar from "#lib/series/PickingTopBar.svelte";
  import {
    type BookmarksShown,
    bookmarksAnnounced,
    type CoverBookCommands,
    PickedBooks,
  } from "#lib/series/picked-books.svelte.ts";
  import SelectionBar from "#lib/series/SelectionBar.svelte";
  import { shortcut } from "#lib/shortcut.ts";

  import SectionCovers from "./SectionCovers.svelte";
  import {
    booksUnder,
    keyAfterRemoval,
    type PickKey,
    type PickedCover,
    pickedCoversIn,
    pickKeysOf,
    pickedVolumeStillComing,
    type SectionTile,
    volumeKey,
  } from "./section-tiles";

  type BookId = SeriesBook["id"];

  type Outcome =
    | { readonly kind: "none" }
    | { readonly kind: "failed"; readonly action: "mark" | "bookmark" }
    | { readonly kind: "pickedAll"; readonly count: number }
    | BookmarksShown;

  let {
    onMark,
    bookCommands,
    onLoadAll,
    onPickedCount,
    onPicking,
    tiles,
    volumeBooks,
    ...covers
  }: {
    tiles: readonly SectionTile[];
    justRead?: BookId | undefined;
    label: string;
    isComplete: boolean;
    onNearEnd: () => void;
    usesStandIns: boolean;
    volumePage: (volume: number) => ResolvedPathname;
    volumeBooks: (volume: number) => Promise<readonly SeriesBook[] | undefined>;
    orderedBy: SortDirection;
    onMark: (books: BookId[], mark: ReadMark) => Promise<boolean>;
    bookCommands: CoverBookCommands;
    onLoadAll: () => Promise<void>;
    onNotConnected?: ((book: SeriesBook) => void) | undefined;
    onPickedCount?: ((count: number | undefined) => void) | undefined;
    onPicking?: ((isPicking: boolean) => void) | undefined;
  } = $props();

  const selection = new Selection<PickKey>();
  const dragSelect = new DragSelect(selection, {
    cells: "[data-pick-key]",
    idOf: (cell) =>
      pickKeysOf(tiles).find((key) => key === cell.dataset.pickKey),
  });
  const pickedBookList = $derived(
    booksUnder(pickedCoversIn(tiles, (key) => selection.has(key))),
  );
  const pickedBooks = $derived(pickedBookList.map(({ id }) => id));
  const pickedCoverCount = $derived(
    pickKeysOf(tiles).filter((key) => selection.has(key)).length,
  );
  const platform = currentPlatform();
  const actsAsTheRows = platform === "android" || isPointer(platform);
  const width = new PickingWidth();
  const countId = $props.id();
  const phoneLook = phonePickingLook(platform);
  const hasPickingBars = $derived(
    phoneOf(platform, width.current) !== undefined,
  );
  const picksWithBars = $derived(hasPickingBars && selection.isSelecting);
  const isAllPicked = $derived(
    picksWithBars &&
      phoneLook.hasDeselectAll &&
      covers.isComplete &&
      selection.hasAll(pickKeysOf(tiles)),
  );
  let outcome: Outcome = $state({ kind: "none" });
  let area: HTMLElement | undefined = $state();
  let section: HTMLElement | undefined = $state();
  let bar: HTMLElement | undefined = $state();
  let topBar: HTMLElement | undefined = $state();
  let pickedCount = $state<HTMLElement | null>(null);
  let isPickingAll = $state(false);
  const notices = getNotices();
  const picks = new PickedBooks({
    commands: () => bookCommands,
    notices,
    usesStandIns: () => covers.usesStandIns,
    onShown: (shown) => {
      outcome =
        shown.kind === "failed" && hasPickingBars ? { kind: "none" } : shown;
    },
  });
  const pickedBookmark: BookmarkAction = $derived({
    isBookmarking: bookmarkToggleOf(pickedBookList).isBookmarking,
    onBookmark: () => {
      void toggleBookmarks();
    },
  });

  $effect(() => {
    if (
      picksWithBars &&
      phoneLook.endsWhenNonePicked &&
      selection.count === 0 &&
      !isPickingAll
    ) {
      void end();
    }
  });

  $effect(() => {
    if (!covers.isComplete && selection.count > pickedCoverCount) {
      untrack(() => void onLoadAll());
    }
  });

  $effect(() => {
    pickedCount?.focus();
  });

  $effect(() => {
    const report = onPickedCount;
    report?.(selection.count > 0 ? pickedBooks.length : undefined);
    return () => {
      report?.(undefined);
    };
  });

  $effect(() => {
    if (!selection.isSelecting) {
      return undefined;
    }
    const report = untrack(() => onPicking);
    untrack(() => report?.(true));
    return () => {
      report?.(false);
    };
  });

  let focusedTile: string | undefined;
  let focusOnceClosed: PickKey | "none" | undefined;
  let hasRemovedEveryCover = false;
  let isGone = false;
  let deletePresses = 0;

  function noteTile({ target }: Event): void {
    const cover =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-pick-key]")
        : null;
    focusedTile = cover?.dataset.pickKey ?? focusedTile;
  }

  function notesTouchedTile(element: HTMLElement): () => void {
    return on(element, "pointerdown", noteTile);
  }

  function isFocusHereOrLost(): boolean {
    const focused = document.activeElement;
    return (
      focused === null ||
      focused === document.body ||
      [area, bar, topBar].some((part) => part?.contains(focused) === true)
    );
  }

  function coverLinkToFocus(): HTMLElement | null | undefined {
    const focused =
      focusedTile === undefined
        ? null
        : area?.querySelector<HTMLElement>(
            `[data-pick-key="${CSS.escape(focusedTile)}"] [data-pickable-link]`,
          );
    return focused ?? area?.querySelector<HTMLElement>("[data-pickable-link]");
  }

  async function end(): Promise<void> {
    const isFocusToKeep = isFocusHereOrLost();
    selection.end();
    if (isFocusToKeep) {
      await tick();
      coverLinkToFocus()?.focus();
    }
  }

  function coverStayingNearby(): PickKey | undefined {
    const removing = new Set(
      picks.removing?.flatMap((target) =>
        target.kind === "book" ? [target.id] : [],
      ),
    );
    const keys = pickKeysOf(tiles);
    const leaving = new Set(
      pickedCoversIn(tiles, () => true)
        .filter(({ books }) => books.every(({ id }) => removing.has(id)))
        .map(({ key }) => key),
    );
    const isGoing = (key: PickKey) => leaving.has(key);
    const going = keys.filter(isGoing);
    const from = going.find((key) => key === focusedTile) ?? going.at(-1);
    return from === undefined
      ? undefined
      : keyAfterRemoval(keys, from, isGoing);
  }

  async function removePicked(deleteFiles: boolean): Promise<void> {
    const ownPicks = picks.isAboutPicks ? selection.picked : [];
    const staying = coverStayingNearby() ?? "none";
    await picks.remove(deleteFiles, ({ books, closedTheQuestion }) => {
      focusOnceClosed = closedTheQuestion ? staying : undefined;
      if (selection.dropGone([...books, ...ownPicks])) {
        void end();
      }
    });
  }

  function sectionToFocus(): HTMLElement | null | undefined {
    return area?.closest<HTMLElement>('[role="tabpanel"]') ?? section;
  }

  async function focusAfterRemoval(event: Event): Promise<void> {
    const staying = focusOnceClosed;
    if (staying === undefined) {
      return;
    }
    focusOnceClosed = undefined;
    event.preventDefault();
    await tick();
    if (staying === "none") {
      hasRemovedEveryCover = true;
      sectionToFocus()?.focus();
      return;
    }
    focusedTile = staying;
    (coverLinkToFocus() ?? sectionToFocus())?.focus();
  }

  onDestroy(() => {
    isGone = true;
    if (hasRemovedEveryCover) {
      void tick().then(() => {
        if (document.activeElement === document.body) {
          focusPageHeading({ preventScroll: true });
        }
      });
    }
  });

  async function pickAll(): Promise<void> {
    if (picks.removing !== undefined) {
      return;
    }
    selection.begin();
    const { round } = selection;
    isPickingAll = true;
    try {
      await onLoadAll();
      await tick();
      if (round !== selection.round) {
        return;
      }
      selection.pickAll(pickKeysOf(tiles));
    } finally {
      isPickingAll = false;
    }
    await tick();
    if (!picksWithBars) {
      outcome = { kind: "pickedAll", count: pickedBooks.length };
    }
  }

  endsOnBack(
    () => selection.isSelecting,
    () => {
      void end();
    },
  );

  beforeNavigate((navigation) => {
    if (isPersonsBack(navigation) && selection.isSelecting) {
      navigation.cancel();
      void end();
    }
  });

  /** The covers picked as an action is pressed, with the rest of a volume still loading, or nothing when that can't be read or leaves no book under any of them. */
  async function coversPickedNow(): Promise<
    readonly PickedCover[] | undefined
  > {
    const picked = pickedCoversIn(tiles, (key) => selection.has(key));
    const coming = pickedVolumeStillComing(
      tiles,
      (key) => selection.has(key),
      covers.isComplete,
    );
    if (coming === undefined) {
      return picked;
    }
    const books = await volumeBooks(coming);
    if (books === undefined) {
      return undefined;
    }
    const read = picked.map((cover) =>
      cover.key === volumeKey(coming) ? { ...cover, books } : cover,
    );
    return booksUnder(read).length > 0 ? read : undefined;
  }

  async function booksPickedNow(): Promise<readonly SeriesBook[] | undefined> {
    const picked = await coversPickedNow();
    return picked && booksUnder(picked);
  }

  function stillPickedAndShown(picked: readonly PickedCover[]): PickedCover[] {
    const shown = new Set(pickKeysOf(tiles));
    return picked.filter(({ key }) => selection.has(key) && shown.has(key));
  }

  function isStillPicking(round: number): boolean {
    return !isGone && selection.round === round;
  }

  let menuBook: SeriesBook | undefined = $state();

  /** A gap, a folder of chapters and the space between covers have no menu. */
  function noteMenuBook(pressed: Element): boolean {
    const key =
      pressed.closest<HTMLElement>("[data-pick-key]")?.dataset.pickKey;
    const tile = tiles.find(
      (one) => one.kind === "book" && one.book.id === key,
    );
    menuBook = tile?.kind === "book" ? tile.book : undefined;
    return menuBook !== undefined;
  }

  function openMenuFromCoverKeys(event: KeyboardEvent): void {
    if (
      event.target instanceof Element &&
      event.target.closest("[data-pick-key]") !== null
    ) {
      openMenuFromKeys(event);
    }
  }

  async function markOnly(book: BookId, read: ReadMark): Promise<void> {
    const { round } = selection;
    if (await onMark([book], read)) {
      outcome = { kind: "none" };
    } else {
      failMarking(round);
    }
  }

  async function endUnlessEnded(round: number): Promise<void> {
    if (isStillPicking(round)) {
      await end();
    }
  }

  async function toggleBookmarks(): Promise<void> {
    const { round } = selection;
    const { isBookmarking } = pickedBookmark;
    const picked = await booksPickedNow();
    if (picked === undefined) {
      sayBookmarkFailed(notices);
      return;
    }
    if (await picks.toggleBookmarks(picked, isBookmarking)) {
      await endUnlessEnded(round);
    }
  }

  /** Counts as a press of Delete, so an answer still awaited can't change this question. */
  function askToRemoveOnly(book: BookId): void {
    deletePresses += 1;
    picks.askToRemove([book]);
  }

  async function askToRemove(): Promise<void> {
    deletePresses += 1;
    const press = deletePresses;
    const { round } = selection;
    const count = pickedBooks.length;
    const picked = await coversPickedNow();
    if (press !== deletePresses || selection.round !== round) {
      return;
    }
    if (picked === undefined) {
      if (selection.count > 0) {
        noticeFailure(notices, m.remove_failed({ count }), MAY_LAPSE);
      }
    } else if (!isGone) {
      const books = booksUnder(stillPickedAndShown(picked));
      picks.askToRemovePicked(books.map(({ id }) => id));
    }
  }

  async function mark(read: ReadMark): Promise<void> {
    const { round } = selection;
    const picked = await booksPickedNow();
    const isMarked =
      picked !== undefined &&
      (await onMark(
        picked.map(({ id }) => id),
        read,
      ));
    if (!isMarked) {
      failMarking(round);
      return;
    }
    outcome = { kind: "none" };
    await endUnlessEnded(round);
  }

  function failMarking(round: number): void {
    if (!hasPickingBars && isStillPicking(round)) {
      outcome = { kind: "failed", action: "mark" };
      return;
    }
    outcome = { kind: "none" };
    sayMarkFailed(notices);
  }

  function announced(shown: Outcome): string {
    switch (shown.kind) {
      case "none":
        return "";
      case "failed":
        return shown.action === "mark"
          ? m.series_mark_failed()
          : m.series_bookmark_failed();
      case "pickedAll":
        return m.series_selected_count({ count: shown.count });
      case "bookmarked":
      case "unbookmarked":
        return bookmarksAnnounced(shown);
    }
  }
</script>

{#snippet coversWithDragBox()}
  <div
    bind:this={section}
    tabindex="-1"
    class="relative"
    {@attach dragSelect.attach}
  >
    <SectionCovers {...covers} {tiles} {selection} />
    {#if dragSelect.box !== undefined}
      <DragBox box={dragSelect.box} />
    {/if}
  </div>
{/snippet}

<svelte:window
  {@attach shortcut(
    ...(selection.isSelecting
      ? [
          {
            key: "Escape",
            run: () => {
              void end();
            },
          },
        ]
      : []),
    {
      key: "a",
      command: platform,
      run: () => {
        void pickAll();
      },
    },
  )}
/>

<div
  bind:this={area}
  {@attach picksWithBars && marksPicking}
  class="contents"
  onfocusin={noteTile}
  {@attach notesTouchedTile}
>
  {#if platform === "linux"}
    <ContextMenu.Root>
      <ContextMenuTrigger
        class="contents"
        noteItem={noteMenuBook}
        onkeydown={openMenuFromCoverKeys}
      >
        {@render coversWithDragBox()}
      </ContextMenuTrigger>
      {#if menuBook !== undefined}
        {const target = $derived(menuBook)}
        <BookContextMenu
          book={target}
          onMark={(read: ReadMark) => {
            void markOnly(target.id, read);
          }}
          onBookmark={() => {
            void picks.bookmark([target.id]);
          }}
          onShowInFolder={() => {
            bookCommands.showFile(target.id);
          }}
          onDelete={() => {
            askToRemoveOnly(target.id);
          }}
        />
      {/if}
    </ContextMenu.Root>
  {:else}
    {@render coversWithDragBox()}
  {/if}
  {#if picksWithBars}
    <PickingTopBar
      bind:element={topBar}
      bind:countElement={pickedCount}
      picking={phoneLook}
      count={pickedCoverCount}
      {countId}
      {isPickingAll}
      {isAllPicked}
      onEnd={() => {
        void end();
      }}
      onPickAll={() => {
        void pickAll();
      }}
      onPickNone={() => {
        selection.unpickAll(pickKeysOf(tiles));
      }}
    />
    <PickingToolbar
      bind:element={bar}
      picking={phoneLook}
      count={pickedCoverCount}
      onMark={(read: ReadMark) => {
        void mark(read);
      }}
      bookmark={pickedBookmark}
      onDelete={() => {
        void askToRemove();
      }}
    />
  {:else if selection.count > 0}
    <SelectionBar
      bind:element={bar}
      count={pickedBooks.length}
      onMark={(read: ReadMark) => {
        void mark(read);
      }}
      bookmark={actsAsTheRows ? pickedBookmark : undefined}
      onDelete={actsAsTheRows
        ? () => {
            void askToRemove();
          }
        : undefined}
      onClear={() => {
        void end();
      }}
    />
  {/if}
  <RemoveFromLibraryDialog
    targets={picks.removing}
    isBusy={picks.isRemoving}
    onConfirm={(deleteFiles: boolean) => {
      void removePicked(deleteFiles);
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
</div>
