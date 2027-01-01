<script lang="ts">
  import { ArrowDownUp, Bookmark, Check, FileX, Search } from "@lucide/svelte";
  import { tick, untrack } from "svelte";

  import { resolve } from "$app/paths";
  import { cn } from "#lib/components/cn.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Spinner } from "#lib/components/ui/spinner/index.ts";
  import { InputGroup } from "#lib/components/ui/input-group/index.ts";
  import {
    Item,
    ItemDescription,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import {
    ToggleGroup,
    ToggleGroupItem,
  } from "#lib/components/ui/toggle-group/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type {
    BooksShown,
    OpenedBook,
    SeriesBook,
    SortDirection,
  } from "#lib/ipc/bindings.ts";
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { drawForWidth } from "#lib/page/look-width.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    bookListWords,
    searchedBookNames,
  } from "#lib/series-sections/book-number-words.ts";
  import {
    isBooksShown,
    ORDER_LABELS,
    SHOWN_LABELS,
    SHOWN_OPTIONS,
  } from "#lib/series/book-listing.ts";
  import {
    ANDROID_PANEL_SEGMENTS,
    ANDROID_PANEL_TIGHT_SEGMENTS,
  } from "#lib/library/filter-sheet-look.ts";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { booksMatching } from "#lib/series/book-search.ts";
  import BookProgress from "#lib/series/BookProgress.svelte";
  import { bookSummary, progressOf } from "#lib/series/book-reading.ts";
  import { leaveOverlaysThen } from "#lib/navigation/overlay-back.ts";
  import { isShownBy } from "#lib/series/books-shown.ts";

  import {
    JUMP_LIST_LOOK,
    jumpListPhoneLook,
    jumpListPhoneTools,
  } from "./jump-list-look.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import { moveWithinReader } from "./reader-origin.ts";
  import ReaderIcon from "./ReaderIcon.svelte";

  const SEARCHABLE_FROM = 20;
  const SPINNER_SIZE = 20;
  const ICON_SIZE = 16;
  const DETAIL_ICON_SIZE = 12;

  let {
    books,
    current,
    currentPage,
    showsPageCount = true,
    onClose,
  }: {
    books: readonly SeriesBook[] | undefined;
    current: OpenedBook["id"];
    currentPage: number;
    showsPageCount?: boolean;
    onClose: () => void;
  } = $props();

  const chrome = getReaderChrome();
  const showLabelId = $props.id();
  drawForWidth(chrome.settingsLookWidth);
  const phoneLook = $derived(
    jumpListPhoneLook(chrome.platform, chrome.settingsWidth),
  );
  const look = $derived(phoneLook ?? JUMP_LIST_LOOK);
  const phoneTools = $derived(
    jumpListPhoneTools(chrome.platform, chrome.isOnIpad),
  );

  let shown = $state<BooksShown>("all");
  let isWrapped = $state(false);
  let direction = $state<SortDirection>("ascending");
  let search = $state("");
  let list: HTMLUListElement | undefined = $state();

  const textScale = new TextScale();
  const isCrowded = $derived(
    isWrapped ||
      (phoneLook !== undefined &&
        phoneTools.isCrowdedAtLargeText &&
        textScale.isLarge),
  );
  const isSearchable = $derived((books?.length ?? 0) >= SEARCHABLE_FROM);
  const listed = $derived.by(() => {
    const kept = booksMatching(
      (books ?? []).filter((book) => isShownBy(shown, book)),
      searchedBookNames,
      search,
      getLocale(),
    );
    return direction === "descending" ? kept.toReversed() : kept;
  });
  const order = $derived(ORDER_LABELS[direction]());
  const sortLabel = $derived(m.series_sort({ order }));

  function toggleDirection(): void {
    direction = direction === "ascending" ? "descending" : "ascending";
  }

  /** Scrolls a row of large words back to the button just pressed, since its new word may be longer. */
  async function keepInRow(button: HTMLElement): Promise<void> {
    await tick();
    button.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function asRead(book: SeriesBook): SeriesBook {
    return book.id === current
      ? { ...book, reading: { state: "started", page: currentPage } }
      : book;
  }

  let filterShown: string | undefined;
  $effect(() => {
    const filter = [search, shown, direction].join("\n");
    if (filterShown !== undefined && filterShown !== filter) {
      untrack(() => list)?.scrollTo({ top: 0 });
    }
    filterShown = filter;
  });

  $effect(() => {
    if (list === undefined || books === undefined) {
      return;
    }
    const shownList = list;
    void tick().then(() => {
      shownList
        .querySelector('[aria-current="true"]')
        ?.scrollIntoView({ block: "center" });
    });
  });
</script>

<div class={look.root}>
  {#if isSearchable}
    <InputGroup class={look.find}>
      <Search size={look.findIconSize} aria-hidden="true" class="shrink-0" />
      <Input
        type="search"
        aria-label={m.series_find_book()}
        placeholder={m.series_find_book()}
        value={search}
        oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
          search = event.currentTarget.value;
        }}
        class="text-body text-foreground expanded:text-small android:no-search-cancel"
        onkeydown={(event: KeyboardEvent) => {
          if (event.key !== "Escape") {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          if (search === "") {
            onClose();
          } else {
            search = "";
          }
        }}
      />
    </InputGroup>
  {/if}
  <div
    class={cn(
      look.tools,
      isCrowded && phoneLook !== undefined && phoneTools.crowded,
    )}
  >
    {#if phoneLook !== undefined}
      {#if isCrowded && phoneTools.crowdedShow === "menu"}
        <DropdownMenu>
          <DropdownMenuTrigger>
            {#snippet child({ props })}
              <Button
                {...props}
                type="button"
                variant={phoneTools.crowdedButton}
              >
                {m.series_show_choice({ shown: SHOWN_LABELS[shown]() })}
                <Icon name="chevrons-up-down" class="shrink-0" />
              </Button>
            {/snippet}
          </DropdownMenuTrigger>
          <DropdownMenuContent to="main" align="start">
            <DropdownMenuRadioGroup
              value={shown}
              onValueChange={(chosen: string) => {
                if (isBooksShown(chosen)) {
                  shown = chosen;
                }
              }}
            >
              {#each SHOWN_OPTIONS as option (option)}
                <DropdownMenuRadioItem value={option}>
                  {SHOWN_LABELS[option]()}
                </DropdownMenuRadioItem>
              {/each}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      {:else}
        <span id={showLabelId} class="sr-only">{m.series_show()}</span>
        <SegmentedControl
          options={SHOWN_OPTIONS}
          labels={SHOWN_LABELS}
          chosen={shown}
          labelledBy={showLabelId}
          isFullWidth
          onChoose={(chosen: BooksShown) => {
            shown = chosen;
          }}
          onFit={(isOneRow: boolean) => {
            isWrapped ||= !isOneRow;
          }}
          segmentClass={chrome.isOnAndroidTablet
            ? ANDROID_PANEL_SEGMENTS.regular
            : ""}
          tightSegmentClass={chrome.isOnAndroidTablet
            ? ANDROID_PANEL_TIGHT_SEGMENTS
            : undefined}
          class={cn(
            "flex-1 min-inline-none",
            isCrowded && "col-span-full basis-full",
          )}
        />
      {/if}
      {#if isCrowded}
        <Button
          type="button"
          variant={phoneTools.crowdedButton}
          class={phoneTools.crowdedSort}
          aria-label={sortLabel}
          onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
            toggleDirection();
            void keepInRow(event.currentTarget);
          }}
        >
          <Icon name="arrow-down-up" class="shrink-0" />
          {order}
        </Button>
      {:else}
        <Button
          type="button"
          variant={phoneTools.sort}
          class={phoneTools.sortTone}
          iconOnly
          label={sortLabel}
          onclick={toggleDirection}
        >
          <Icon name="arrow-down-up" />
        </Button>
      {/if}
    {:else}
      <ToggleGroup
        aria-label={m.series_show()}
        class="flex-1"
        bind:value={
          () => shown,
          (chosen: string) => {
            if (isBooksShown(chosen)) {
              shown = chosen;
            }
          }
        }
      >
        {#each SHOWN_OPTIONS as option (option)}
          <ToggleGroupItem
            value={option}
            data-label={SHOWN_LABELS[option]()}
            class="grow"
          >
            {SHOWN_LABELS[option]()}
          </ToggleGroupItem>
        {/each}
      </ToggleGroup>
      <Tooltip
        label={sortLabel}
        type="button"
        aria-label={sortLabel}
        onclick={toggleDirection}
      >
        {#snippet child({ props })}
          <button
            {...props}
            class="flex shrink-0 items-center justify-center rounded-shadcn-button border border-border bg-card transition-control block-touch-target inline-touch-target hover:bg-hover expanded:block-pointer-button expanded:inline-pointer-button"
          >
            <ArrowDownUp size={ICON_SIZE} aria-hidden="true" />
          </button>
        {/snippet}
      </Tooltip>
    {/if}
  </div>
  {#if books === undefined}
    <div class="flex justify-center py-xl text-muted">
      <Spinner size={SPINNER_SIZE} label={m.reader_jump_loading()} />
    </div>
  {/if}
  <ul bind:this={list} class={look.list}>
    {#each listed as listedBook (listedBook.id)}
      {const book = $derived(asRead(listedBook))}
      {const isCurrent = $derived(book.id === current)}
      <li>
        {#if book.file.kind === "missing"}
          <Item
            look={look.row}
            class={cn(look.rowLayout, "pointer-events-none", look.missingRow)}
          >
            <ItemTitle class={cn(look.title, look.missingTitle)}>
              {bookListWords(book)}
            </ItemTitle>
            <ItemDescription class={look.detail}>
              <ReaderIcon
                name="file-x"
                fallback={FileX}
                isKit={look.hasKitIcons}
                size={DETAIL_ICON_SIZE}
                class={look.detailIcon}
              />
              {m.reader_jump_file_missing()}
            </ItemDescription>
          </Item>
        {:else}
          <Item
            look={look.row}
            data-progress={progressOf(book) === undefined ? undefined : ""}
            class={cn(
              look.rowLayout,
              look.progressRow,
              isCurrent && look.current,
            )}
          >
            {#snippet child({ props })}
              <a
                {...props}
                href={resolve("/read/[book]", { book: book.id })}
                aria-current={isCurrent ? "true" : undefined}
                onclick={(event) => {
                  event.preventDefault();
                  leaveOverlaysThen(() =>
                    moveWithinReader(
                      resolve("/read/[book]", { book: book.id }),
                      {
                        readerJumped: true,
                      },
                    ),
                  );
                }}
              >
                <span
                  class={cn(
                    look.titleLine,
                    isCurrent &&
                      textScale.isLarge &&
                      look.currentLineInLargeText,
                  )}
                >
                  <ItemTitle
                    class={cn(
                      look.title,
                      book.reading.state === "read" && look.readTitle,
                      isCurrent && look.currentTitle,
                    )}
                  >
                    {bookListWords(book)}
                  </ItemTitle>
                  {#if book.isBookmarked}
                    <span
                      role="img"
                      aria-label={m.series_book_bookmarked()}
                      class={cn("flex shrink-0", look.bookmark)}
                    >
                      {#if look.hasKitIcons}
                        <Icon name="bookmark" filled class={look.detailIcon} />
                      {:else}
                        <Bookmark
                          size={DETAIL_ICON_SIZE}
                          aria-hidden="true"
                          fill="currentColor"
                          class={look.detailIcon}
                        />
                      {/if}
                    </span>
                  {/if}
                  {#if isCurrent}
                    <Badge look="secondary" class={look.readingBadge}>
                      {m.reader_jump_reading()}
                    </Badge>
                  {/if}
                </span>
                <ItemDescription
                  class={cn(look.detail, isCurrent && look.currentDetail)}
                >
                  {#if book.reading.state === "read"}
                    <ReaderIcon
                      name="check"
                      fallback={Check}
                      isKit={look.hasKitIcons}
                      size={DETAIL_ICON_SIZE}
                      class={look.detailIcon}
                    />
                  {/if}
                  {isCurrent && !showsPageCount
                    ? m.series_book_started()
                    : bookSummary(book)}
                </ItemDescription>
                <BookProgress {book} isSaidNearby class={look.progress} />
              </a>
            {/snippet}
          </Item>
        {/if}
      </li>
    {/each}
    <NoticeRoom />
  </ul>
</div>
