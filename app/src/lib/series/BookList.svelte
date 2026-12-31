<script lang="ts">
  import {
    Bookmark,
    BookmarkMinus,
    Eye,
    EyeOff,
    type LucideIcon,
  } from "@lucide/svelte";
  import { tick } from "svelte";

  import { resolve } from "$app/paths";
  import { assertNever } from "#lib/assert-never.ts";
  import { LongPress } from "#lib/components/long-press.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Card } from "#lib/components/ui/card/index.ts";
  import { WINDOWS_CARD_PLATE } from "#lib/page/plates.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Item } from "#lib/components/ui/item/index.ts";
  import { ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
  import type {
    ReadMark,
    SeriesBook,
    SortDirection,
  } from "#lib/ipc/bindings.ts";
  import { ANDROID_SUBHEADING } from "#lib/library/filter-sheet-look.ts";
  import { marksBooksNotConnected } from "#lib/library/not-connected.ts";
  import { currentPlatform, type PhonePlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    bookWords,
    chapterRunWords,
  } from "#lib/series-sections/book-number-words.ts";
  import {
    type ChapterRow,
    chapterRuns,
  } from "#lib/series-sections/chapter-runs.ts";
  import type { GridRows } from "#lib/virtual-grid/grid-keys.ts";
  import VirtualGrid from "#lib/virtual-grid/VirtualGrid.svelte";

  import { bookAcknowledgement } from "./book-acknowledgement.svelte.ts";
  import { bookActions } from "./book-actions";
  import type { BookRows } from "./book-listing";
  import BookMenu from "./BookMenu.svelte";
  import { foundBookReturn } from "./found-book.ts";
  import BookRowText from "./BookRowText.svelte";
  import PhoneBookRowText from "./PhoneBookRowText.svelte";
  import type { Selection } from "#lib/page/selection.svelte.ts";
  import BookSheet from "./BookSheet.svelte";
  import { bookRunStandIn } from "./series-stand-ins.ts";
  import { bookmarkToggleOf } from "./bookmark-toggle";
  import { isPressOn, OUT_OF_REACH } from "./row-reach";
  import {
    ACT_PAST_OPEN_PX,
    fixedAction,
    REVEALED_PX,
    RowSwipe,
  } from "./row-swipe.svelte";
  import {
    crossesRowSwipeSlop,
    type SwipeOutcome,
    type SwipeSide,
  } from "./swipe";
  import {
    ANDROID_SWIPE_LOOKS,
    PLAIN_SWIPE_LOOKS,
    ROW_SWIPE_MOTION,
    type SwipeActionLook,
    type SwipeLooks,
    swipeStageOf,
  } from "./swipe-action-look";
  import {
    getSwipeActionsSetting,
    type SwipeAction,
    swipeChoicesOn,
  } from "./swipe-actions.svelte";

  type BookId = SeriesBook["id"];
  interface SwipeDeed {
    readonly icon: LucideIcon;
    readonly label: string;
    readonly act: () => void;
  }

  const CAPSULE_GAP_PX = 8;
  const CAPSULE_WIDEST_REVEAL_PX = 156;
  const FITTED_WIDEST_SHARE = 0.5;
  const RUN_HEADING = `ps-native-row-start pbs-lg pbe-sm ${ANDROID_SUBHEADING}`;

  const JUST_READ_ROW = "bg-native-row-current text-native-on-row-current";

  type SwipeOpening = "capsule" | "fitted" | "fixed";

  interface PhoneList {
    readonly plate: string;
    readonly roomAbove: string;
    readonly surface: string;
    readonly progress: "beside" | "below";
    readonly pickingProgress: "beside" | "none";
    readonly more: "menu" | "sheet";
    readonly longPress: "menu" | "pick";
    readonly swipeOpening: SwipeOpening;
    readonly pickedRow: string;
    readonly checkTarget: string;
    readonly swipeLooks: SwipeLooks;
  }

  const PHONE_LISTS: Readonly<Record<PhonePlatform, PhoneList>> = {
    ios: {
      plate: "overflow-hidden rounded-native-group bg-native-group",
      roomAbove: "",
      surface: "bg-native-group",
      progress: "beside",
      pickingProgress: "beside",
      more: "menu",
      longPress: "menu",
      swipeOpening: "capsule",
      pickedRow: "",
      checkTarget: "contents",
      swipeLooks: PLAIN_SWIPE_LOOKS,
    },
    android: {
      plate: "-ms-page-start -me-page-end",
      roomAbove: "mbs-xs",
      surface: "bg-native-grouped-ground",
      progress: "below",
      pickingProgress: "none",
      more: "sheet",
      longPress: "pick",
      swipeOpening: "fitted",
      pickedRow:
        "data-picked:bg-native-row-current data-picked:text-native-on-row-current data-picked:[--secondary-text:var(--native-color-on-row-current)]",
      checkTarget:
        "flex shrink-0 items-center justify-center block-native-button inline-native-button",
      swipeLooks: ANDROID_SWIPE_LOOKS,
    },
  };

  let {
    phone: phonePlatform,
    books,
    justRead,
    rows,
    seriesTitle,
    hasTwoLineTitles,
    usesStandIns,
    isComplete,
    onNearEnd,
    selection,
    onStartPicking,
    onPickedNone,
    onMark,
    onToggleBookmark,
    onSwipeBookmark,
    onDelete,
    onShowFile,
    onSwiped,
    onNotConnected,
    onFindFolder,
    startsSection = false,
    orderedBy,
  }: {
    phone: PhonePlatform | undefined;
    books: readonly SeriesBook[];
    justRead?: BookId | undefined;
    rows: BookRows;
    seriesTitle: string;
    hasTwoLineTitles: boolean;
    usesStandIns: boolean;
    isComplete: boolean;
    onNearEnd: () => void;
    selection: Selection<BookId>;
    onStartPicking: (book: SeriesBook) => void;
    onPickedNone: () => void;
    onMark: (books: BookId[], mark: ReadMark) => void;
    onToggleBookmark?: ((book: SeriesBook) => void) | undefined;
    onSwipeBookmark?: ((book: SeriesBook) => void) | undefined;
    onDelete?: ((book: BookId) => void) | undefined;
    onShowFile?: ((book: BookId) => void) | undefined;
    onSwiped: (book: SeriesBook, mark: ReadMark) => void;
    onNotConnected?: ((book: SeriesBook) => void) | undefined;
    onFindFolder?: ((book: SeriesBook) => void) | undefined;
    startsSection?: boolean;
    orderedBy?: SortDirection | undefined;
  } = $props();

  const marksNotConnected = marksBooksNotConnected(currentPlatform());
  const phone = $derived(
    phonePlatform === undefined ? undefined : PHONE_LISTS[phonePlatform],
  );
  const longPress = new LongPress();
  const swipeActionPress = new LongPress();
  let swipePress:
    { readonly pointerId: number; readonly row: HTMLElement } | undefined;
  let menuFor: BookId | undefined = $state();
  let isContextMenu = $state(false);
  let fittedIconOnlyFor: BookId | undefined = $state();
  const listedRows: readonly ChapterRow[] = $derived(
    rows === "chapterRuns"
      ? chapterRuns(books)
      : books.map((book) => ({ kind: "book", key: book.id, book })),
  );
  const acknowledgement = bookAcknowledgement();
  const foundBook = foundBookReturn();
  const grid = $derived({
    items: listedRows,
    key: (listed: ChapterRow) => listed.key,
    label: m.series_books_list(),
    isComplete,
    onNearEnd,
    orderedBy,
    cell: listedRow,
    itemRole: (listed: ChapterRow) =>
      listed.kind === "run" ? "presentation" : "listitem",
    isHeading: (listed: ChapterRow) => listed.kind === "run",
    onRowsReady: (rows: GridRows) => {
      foundBook?.rowsReady(rows);
    },
  });
  const ids = $derived(books.map((book) => book.id));
  const swipeActions = getSwipeActionsSetting();
  const swipeChoices = $derived(swipeChoicesOn(phonePlatform));
  const swipeOpening: SwipeOpening = $derived(phone?.swipeOpening ?? "fixed");
  const swipe = new RowSwipe(
    (side) => swipeActions.actionFor(side, swipeChoices) !== "nothing",
  );

  function markingDeed(book: SeriesBook): SwipeDeed {
    const mark = bookActions(book.reading).mark;
    return {
      icon: mark === "read" ? Eye : EyeOff,
      label: mark === "read" ? m.series_mark_read() : m.series_mark_unread(),
      act: () => {
        onSwiped(book, mark);
      },
    };
  }

  function bookmarkingDeed(book: SeriesBook): SwipeDeed {
    const act = () => onSwipeBookmark?.(book);
    return bookmarkToggleOf([book]).isBookmarking
      ? { icon: Bookmark, label: m.series_bookmark(), act }
      : { icon: BookmarkMinus, label: m.series_remove_bookmark(), act };
  }

  function swipeDeedOf(
    book: SeriesBook,
    action: SwipeAction,
  ): SwipeDeed | undefined {
    switch (action) {
      case "markRead":
        return markingDeed(book);
      case "bookmark":
        return bookmarkingDeed(book);
      case "nothing":
        return undefined;
      default:
        return assertNever(action);
    }
  }

  function swipeLookOf(book: SeriesBook): SwipeActionLook {
    const looks = phone?.swipeLooks ?? PLAIN_SWIPE_LOOKS;
    return looks[
      swipeStageOf(swipe.isRevealed(book.id), swipe.letGoOutcome(book.id))
    ];
  }

  function tapRevealed(deed: SwipeDeed): void {
    swipe.close();
    deed.act();
  }

  function pressSwipeAction(event: PointerEvent, book: BookId): void {
    swipeActionPress.pointerWentDown(event);
    if (
      phonePlatform === "android" &&
      event.pointerType === "touch" &&
      event.isPrimary &&
      swipe.isRevealed(book)
    ) {
      swipeActionPress.pressed(event);
    }
  }

  /** Chromium can deliver both touch pointer events on a revealed action without dispatching a click. */
  function releaseSwipeAction(
    event: PointerEvent,
    book: BookId,
    deed: SwipeDeed,
  ): void {
    swipeActionPress.moved(event, crossesRowSwipeSlop);
    const isTap =
      swipe.isRevealed(book) && swipeActionPress.cancelForGesture(event);
    swipeActionPress.released(event);
    if (isTap) {
      tapRevealed(deed);
    }
  }

  function swiped(book: SeriesBook, outcome: SwipeOutcome): void {
    if (outcome.kind === "act") {
      swipeDeedOf(
        book,
        swipeActions.actionFor(outcome.side, swipeChoices),
      )?.act();
    }
  }

  function held(book: SeriesBook): void {
    cancelSwipe();
    swipe.close();
    if (phone?.longPress === "menu") {
      menuFor = book.id;
      isContextMenu = true;
    } else {
      onStartPicking(book);
    }
  }

  function swipeActionOf(row: HTMLElement): HTMLElement | undefined {
    const action = row.querySelector("[data-swipe-action]");
    return action instanceof HTMLElement ? action : undefined;
  }

  function isOnSwipeAction(
    event: Event & { readonly currentTarget: HTMLElement },
  ): boolean {
    return isPressOn(event, swipeActionOf(event.currentTarget));
  }

  function unwrappedWidthOf(element: HTMLElement): number {
    const { inlineSize, flex } = element.style;
    element.style.inlineSize = "max-content";
    element.style.flex = "none";
    const width = Math.ceil(element.getBoundingClientRect().width);
    element.style.inlineSize = inlineSize;
    element.style.flex = flex;
    return width;
  }

  function inlinePaddingOf(element: HTMLElement): number {
    const style = getComputedStyle(element);
    return (
      Number.parseFloat(style.paddingInlineStart) +
      Number.parseFloat(style.paddingInlineEnd)
    );
  }

  function capsuleRevealPx(row: HTMLElement): number {
    const action = swipeActionOf(row);
    if (action === undefined) {
      return REVEALED_PX;
    }
    const measured = unwrappedWidthOf(action) + CAPSULE_GAP_PX;
    return Math.min(Math.max(measured, REVEALED_PX), CAPSULE_WIDEST_REVEAL_PX);
  }

  async function fitRevealToAction(
    book: SeriesBook,
    side: SwipeSide,
    row: HTMLElement,
  ): Promise<void> {
    fittedIconOnlyFor = undefined;
    await tick();
    const action = swipeActionOf(row);
    const panel = action?.parentElement;
    if (action === undefined || panel == null || !swipe.isRevealed(book.id)) {
      return;
    }

    const fitted = unwrappedWidthOf(action) + inlinePaddingOf(panel);
    const revealPx = Math.min(fitted, row.offsetWidth * FITTED_WIDEST_SHARE);
    const { inlineSize } = panel.style;
    panel.style.inlineSize = `${String(revealPx)}px`;
    if (
      action.offsetHeight > row.offsetHeight ||
      action.scrollWidth > action.clientWidth
    ) {
      fittedIconOnlyFor = book.id;
    }
    panel.style.inlineSize = inlineSize;
    swipe.reveal(book.id, side, row, fixedAction(revealPx));
  }

  function beginSwipe(
    event: PointerEvent,
    book: SeriesBook,
    row: HTMLElement,
  ): void {
    if (
      event.pointerType === "mouse" ||
      (event.isTrusted && !event.isPrimary) ||
      swipePress !== undefined
    ) {
      return;
    }
    swipePress = { pointerId: event.pointerId, row };
    swipe.pressed(event, book.id, row);
  }

  function ownsSwipe(event: PointerEvent): boolean {
    return swipePress?.pointerId === event.pointerId;
  }

  function cancelSwipe(): void {
    swipePress = undefined;
    swipe.cancelled();
  }

  function movePress(event: PointerEvent): void {
    if (phone !== undefined) {
      longPress.moved(event, crossesRowSwipeSlop);
    }
  }

  function beginSelectionPress(event: PointerEvent): void {
    longPress.pressed(event);
  }

  function preventCheckboxSpaceClick(event: KeyboardEvent): void {
    if (event.key === " ") {
      event.preventDefault();
    }
  }

  function cancelPress(event: PointerEvent): void {
    longPress.released(event);
    if (ownsSwipe(event)) {
      cancelSwipe();
    }
  }

  function watchRow(row: HTMLElement): () => void {
    const stop = longPress.watchTarget(row);
    return () => {
      stop();
      if (swipePress?.row === row) {
        cancelSwipe();
      }
    };
  }

  function pickRunOnShift(event: MouseEvent, book: SeriesBook): void {
    if (event.shiftKey) {
      event.preventDefault();
      selection.extendTo(book.id, ids);
    }
  }
</script>

{#snippet row(book: SeriesBook)}
  {const isPicked = $derived(selection.has(book.id))}
  {const isJustRead = $derived(
    phonePlatform === "android" &&
      book.id === justRead &&
      book.reading.state === "read",
  )}
  {#if selection.isSelecting && phone !== undefined}
    <Item
      look="row"
      data-picked={isPicked || undefined}
      class={["cursor-pointer", phone.pickedRow, isJustRead && JUST_READ_ROW]}
    >
      {#snippet child({ props })}
        <label
          {...props}
          {@attach longPress.watchTarget}
          onpointerdown={beginSelectionPress}
          onpointermove={movePress}
          onpointerup={cancelPress}
          onpointercancel={cancelPress}
          onpointerleave={cancelPress}
        >
          <span class={phone.checkTarget}>
            <Checkbox
              bind:checked={
                () => isPicked,
                () => {
                  selection.toggle(book.id);
                  if (selection.count === 0) {
                    onPickedNone();
                  }
                }
              }
              aria-label={m.series_select_book({ title: bookWords(book) })}
              onkeyup={preventCheckboxSpaceClick}
              class="rounded-native-select block-native-select inline-native-select aria-checked:border-native-button-primary aria-checked:bg-native-button-primary aria-checked:text-native-on-button-primary"
            />
          </span>
          <PhoneBookRowText
            {book}
            {isJustRead}
            progress={phone.pickingProgress}
            hasTwoLineTitle={hasTwoLineTitles}
          />
        </label>
      {/snippet}
    </Item>
  {:else if selection.isSelecting}
    <label
      data-picked={isPicked || undefined}
      class={[
        "relative flex cursor-pointer items-center gap-md py-sm ps-md pe-md min-block-book-row",
        isPicked && "bg-selected-row",
      ]}
    >
      {#if isPicked}
        <span
          aria-hidden="true"
          class="absolute inset-s-none inset-bs-none inset-be-none bg-accent inline-selected-edge"
        ></span>
      {/if}
      <Checkbox
        bind:checked={
          () => isPicked,
          () => {
            selection.toggle(book.id);
          }
        }
        aria-label={m.series_select_book({ title: bookWords(book) })}
        class="rounded-series-check border-check-off block-series-check inline-series-check"
        onclick={(event: MouseEvent) => {
          pickRunOnShift(event, book);
        }}
      />
      <BookRowText {book} />
    </label>
  {:else}
    {const side = $derived(swipe.sideOf(book.id))}
    {const action = $derived(
      side === undefined
        ? "nothing"
        : swipeActions.actionFor(side, swipeChoices),
    )}
    {const deed = $derived(swipeDeedOf(book, action))}
    {const isCapsule = $derived(
      swipeOpening === "capsule" && action === "markRead",
    )}
    {const restsFitted = $derived(
      swipeOpening === "fitted" && swipe.isRevealed(book.id),
    )}
    {const isFittedIconOnly = $derived(
      restsFitted && fittedIconOnlyFor === book.id,
    )}
    {const swipeLook = $derived(swipeLookOf(book))}
    {const whyAway = $derived(
      marksNotConnected && book.file.kind === "notConnected"
        ? onNotConnected
        : undefined,
    )}
    <div
      role="presentation"
      {@attach watchRow}
      class="relative touch-pan-y overflow-hidden"
      onpointerdown={(event) => {
        if (isOnSwipeAction(event)) {
          return;
        }
        beginSwipe(event, book, event.currentTarget);
        longPress.pressed(event, () => {
          held(book);
        });
      }}
      onpointermove={(event) => {
        if (isOnSwipeAction(event)) {
          return;
        }
        movePress(event);
        if (ownsSwipe(event) && swipe.moved(event)) {
          longPress.cancelForGesture(event);
        }
      }}
      onpointerupcapture={(event) => {
        if (isOnSwipeAction(event)) {
          return;
        }
        const isRevealed = swipe.isRevealed(book.id);
        const isSwipe = swipe.isDragging || isRevealed;
        if (
          isRevealed &&
          ownsSwipe(event) &&
          !longPress.isLongHold(event) &&
          longPress.cancelForGesture(event)
        ) {
          swipe.close();
        }
        movePress(event);
        longPress.released(event);
        if (isSwipe || (isContextMenu && menuFor === book.id)) {
          event.stopPropagation();
        }
        if (!ownsSwipe(event)) {
          return;
        }
        swipePress = undefined;
        if (!swipe.hasPressOn(book.id)) {
          swipe.cancelled();
          return;
        }
        const row = event.currentTarget;
        const outcome = swipe.released(
          swipeOpening === "capsule"
            ? {
                revealPx: () => capsuleRevealPx(row),
                actPastOpenPx: ACT_PAST_OPEN_PX,
              }
            : undefined,
          "handledByCaller",
        );
        swiped(book, outcome);
        if (outcome.kind === "reveal" && swipeOpening === "fitted") {
          void fitRevealToAction(book, outcome.side, row);
        }
      }}
      onpointercancel={cancelPress}
      onpointerleave={cancelPress}
      onclickcapture={(event) => {
        if (!isOnSwipeAction(event)) {
          swipe.clicked(event, book.id);
        }
      }}
      oncontextmenu={(event) => {
        event.preventDefault();
      }}
    >
      {#if side !== undefined && deed !== undefined}
        <div
          class={[
            "absolute flex items-center",
            restsFitted
              ? [
                  "inset-y-none",
                  side === "towardEnd" ? "inset-s-none" : "inset-e-none",
                ]
              : "inset-none",
            isCapsule ? "bg-native-grouped-ground p-2xs" : swipeLook.panel,
            side === "towardEnd" ? "justify-start" : "justify-end",
          ]}
          style:inline-size={restsFitted
            ? `${String(Math.abs(swipe.offsetOf(book.id)))}px`
            : undefined}
        >
          <Button
            {@attach swipeActionPress.watchTarget}
            type="button"
            look="icon"
            tabindex={swipe.isRevealed(book.id) ? 0 : -1}
            aria-hidden={!swipe.isRevealed(book.id)}
            aria-label={isFittedIconOnly ? deed.label : undefined}
            data-swipe-action
            style={isCapsule
              ? `inline-size: ${String(Math.max(Math.abs(swipe.offsetOf(book.id)) - CAPSULE_GAP_PX, 0))}px`
              : undefined}
            class={[
              isCapsule
                ? "gap-xs self-stretch overflow-hidden rounded-full bg-native-button-primary px-md text-caption font-bold whitespace-nowrap text-native-on-button-primary"
                : swipeLook.action,
              isFittedIconOnly && "flex-1",
            ]}
            onpointerdown={(event: PointerEvent) => {
              pressSwipeAction(event, book.id);
            }}
            onpointermove={(event: PointerEvent) => {
              swipeActionPress.moved(event, crossesRowSwipeSlop);
            }}
            onpointerup={(event: PointerEvent) => {
              releaseSwipeAction(event, book.id, deed);
            }}
            onpointercancel={(event: PointerEvent) => {
              swipeActionPress.released(event);
            }}
            onpointerleave={(event: PointerEvent) => {
              swipeActionPress.released(event);
            }}
            onclick={(event: MouseEvent) => {
              swipeActionPress.clicked(event);
              const isSecondaryAndroidTouch =
                phonePlatform === "android" &&
                event instanceof PointerEvent &&
                event.pointerType === "touch" &&
                !event.isPrimary;
              if (
                !event.defaultPrevented &&
                !isSecondaryAndroidTouch &&
                swipe.isRevealed(book.id)
              ) {
                tapRevealed(deed);
              }
            }}
          >
            <span
              class={[
                "flex items-center",
                isCapsule
                  ? [
                      "gap-xs",
                      swipe.isRevealed(book.id)
                        ? "text-center whitespace-normal min-inline-none"
                        : "shrink-0",
                    ]
                  : swipeLook.content,
              ]}
            >
              <deed.icon
                size={swipeLook.iconSize}
                aria-hidden="true"
                class={["shrink-0", swipeLook.icon]}
              />
              {#if swipeLook.showsLabel && !isFittedIconOnly}
                {deed.label}
              {/if}
            </span>
          </Button>
        </div>
      {/if}
      <div
        {@attach isJustRead ? acknowledgement?.ground(book.id) : undefined}
        data-swiped
        class={[
          "relative flex items-center select-none",
          swipe.isRevealed(book.id) && OUT_OF_REACH,
          phone === undefined
            ? "gap-xs bg-card py-sm ps-md pe-2xs min-block-book-row"
            : isJustRead
              ? JUST_READ_ROW
              : phone.surface,
          isCapsule && "rounded-full",
          !swipe.isDragging && ROW_SWIPE_MOTION.settle,
        ]}
        style:translate="{swipe.offsetOf(book.id)}px 0"
      >
        {#if phone === undefined && whyAway !== undefined}
          <button
            type="button"
            class="flex flex-1 items-center self-stretch text-start min-inline-none"
            onclick={() => {
              whyAway(book);
            }}
          >
            <BookRowText {book} isNotConnected />
          </button>
        {:else if phone === undefined}
          <a
            href={resolve("/read/[book]", { book: book.id })}
            draggable="false"
            class="flex flex-1 items-center self-stretch min-inline-none"
          >
            <BookRowText {book} />
          </a>
        {:else}
          <Item
            look="row"
            class={[
              "self-stretch min-inline-none",
              ROW_FOCUS_RING,
              whyAway !== undefined && "text-start",
            ]}
          >
            {#snippet child({ props })}
              {#if whyAway === undefined}
                <a
                  {...props}
                  href={resolve("/read/[book]", { book: book.id })}
                  draggable="false"
                >
                  <PhoneBookRowText
                    {book}
                    {isJustRead}
                    progress={phone.progress}
                    hasTwoLineTitle={hasTwoLineTitles}
                  />
                </a>
              {:else}
                <button
                  {...props}
                  type="button"
                  onclick={() => {
                    whyAway(book);
                  }}
                >
                  <PhoneBookRowText
                    {book}
                    {isJustRead}
                    progress={phone.progress}
                    hasTwoLineTitle={hasTwoLineTitles}
                    isNotConnected
                  />
                </button>
              {/if}
            {/snippet}
          </Item>
        {/if}
        {#if phone?.more === "menu"}
          <BookMenu
            {book}
            phone={{ seriesTitle }}
            bind:open={
              () => menuFor === book.id,
              (isOpen: boolean) => {
                if (isOpen) {
                  if (swipe.isRevealed(book.id)) {
                    swipe.close();
                    return;
                  }
                  menuFor = book.id;
                } else if (menuFor === book.id) {
                  menuFor = undefined;
                  isContextMenu = false;
                }
              }
            }
            isContext={isContextMenu && menuFor === book.id}
            onMark={(chosen: ReadMark) => {
              onMark([book.id], chosen);
            }}
            onSelect={() => {
              onStartPicking(book);
            }}
          />
        {:else}
          <BookSheet
            {book}
            isOnPhone={phone !== undefined}
            onMark={(chosen: ReadMark) => {
              onMark([book.id], chosen);
            }}
            onSelect={() => {
              onStartPicking(book);
            }}
            onToggleBookmark={onToggleBookmark === undefined
              ? undefined
              : () => {
                  onToggleBookmark(book);
                }}
            onShowFile={onShowFile === undefined
              ? undefined
              : () => {
                  onShowFile(book.id);
                }}
            onDelete={onDelete === undefined
              ? undefined
              : () => {
                  onDelete(book.id);
                }}
            onFind={onFindFolder === undefined
              ? undefined
              : () => {
                  onFindFolder(book);
                }}
          />
        {/if}
      </div>
    </div>
  {/if}
{/snippet}

{#snippet listedRow(listed: ChapterRow)}
  {#if listed.kind === "run"}
    <h3 class={RUN_HEADING}>
      {usesStandIns
        ? bookRunStandIn(listed.positions)
        : chapterRunWords(listed.chapters)}
    </h3>
  {:else}
    {@render row(listed.book)}
  {/if}
{/snippet}

<svelte:window
  onpointerdowncapture={(event: PointerEvent) => {
    longPress.pointerWentDown(event);
  }}
  onclickcapture={(event: MouseEvent) => {
    longPress.clicked(event);
  }}
/>

{#if phone === undefined}
  <Card class={["overflow-hidden shadow-card-rest", WINDOWS_CARD_PLATE]}>
    <VirtualGrid
      {...grid}
      class="grid-cols-1"
      itemClass="border-be border-border last:border-be-0 ios-grouped:border-ios-separator"
    />
  </Card>
{:else}
  <div data-book-plate class={[phone.plate, !startsSection && phone.roomAbove]}>
    <VirtualGrid {...grid} class="row-rules grid-cols-1" />
  </div>
{/if}
