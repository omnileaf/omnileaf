<script lang="ts">
  import { ContextMenu } from "bits-ui";
  import type { Attachment } from "svelte/attachments";

  import { resolve } from "$app/paths";
  import { TallCard } from "#lib/components/ui/card/index.ts";
  import { WINDOWS_CARD_PLATE } from "#lib/page/plates.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { ContextMenuTrigger } from "#lib/components/ui/context-menu/index.ts";
  import {
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
  } from "#lib/components/ui/table/index.ts";
  import type {
    ReadMark,
    SeriesBook,
    SortDirection,
  } from "#lib/ipc/bindings.ts";
  import { marksBooksNotConnected } from "#lib/library/not-connected.ts";
  import NotConnectedTag from "#lib/library/NotConnectedTag.svelte";
  import { openMenuFromKeys } from "#lib/page/menu-keys.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    bookListWords,
    bookWords,
  } from "#lib/series-sections/book-number-words.ts";
  import type { GridRows } from "#lib/virtual-grid/grid-keys.ts";
  import VirtualTable from "#lib/virtual-grid/VirtualTable.svelte";

  import BookContextMenu from "./BookContextMenu.svelte";
  import BookMenu from "./BookMenu.svelte";
  import { foldedColumns } from "./table-columns.ts";
  import { foundBookReturn } from "./found-book.ts";
  import { progressWords } from "./book-reading";
  import BookMarks from "./BookMarks.svelte";
  import BookProgress from "./BookProgress.svelte";
  import JustReadBadge from "./JustReadBadge.svelte";
  import type { Selection } from "#lib/page/selection.svelte.ts";

  type BookId = SeriesBook["id"];

  const COLUMNS = 6;

  /** WebKitGTK scrolls a long table about 1.6 times as fast without a graphics card when three rows change at once; four gain more there, but make the longest frame with a card longer. */
  const LINUX_ROWS_TOGETHER = 3;

  let {
    books,
    dates,
    isComplete,
    onNearEnd,
    selection,
    isPickingAll,
    onPickAll,
    onClear,
    onMark,
    onBookmark,
    onDelete,
    onShowInFolder,
    onNotConnected,
    onFindFolder,
    justRead,
    hasContextMenu = false,
    selectAllBox = $bindable(null),
    orderedBy,
  }: {
    books: readonly SeriesBook[];
    dates: Intl.DateTimeFormat;
    isComplete: boolean;
    onNearEnd: () => void;
    selection: Selection<BookId>;
    isPickingAll: boolean;
    onPickAll: () => void;
    onClear: () => void;
    onMark: (books: BookId[], mark: ReadMark) => void;
    onBookmark?: ((books: BookId[]) => void) | undefined;
    onDelete?: ((books: BookId[]) => void) | undefined;
    onShowInFolder?: ((book: BookId) => void) | undefined;
    onNotConnected?: ((book: SeriesBook) => void) | undefined;
    onFindFolder?: ((book: SeriesBook) => void) | undefined;
    justRead?: BookId | undefined;
    hasContextMenu?: boolean;
    selectAllBox?: HTMLElement | null;
    orderedBy?: SortDirection | undefined;
  } = $props();

  const platform = currentPlatform();
  const marksNotConnected = marksBooksNotConnected(platform);
  const isAndroid = platform === "android";
  const textScale = new TextScale();
  let tableWidth: number | undefined = $state();
  const folded = $derived(
    isAndroid && tableWidth !== undefined
      ? foldedColumns(tableWidth, textScale.shown)
      : { dates: false, pages: false },
  );
  const shownColumns = $derived(
    COLUMNS - Number(folded.dates) - Number(folded.pages),
  );

  const followsWidth: Attachment<HTMLElement> = (table) => {
    const resizes = new ResizeObserver(() => {
      tableWidth = table.clientWidth;
    });
    tableWidth = table.clientWidth;
    resizes.observe(table);
    return () => {
      resizes.disconnect();
    };
  };

  /** Android zooms the words alone, so its columns widen with them. */
  function columnLook(fixed: string, withTheText: string): string {
    return isAndroid ? withTheText : fixed;
  }

  const isLinux = platform === "linux";
  /** On Linux large text drops two columns, and a spacing row across all six would keep room for them. */
  const spacedColumns = $derived(isLinux ? 1 : shownColumns);
  const marksJustRead = isLinux;
  const columnName = $derived(
    isLinux && books.length > 0 && books.every(({ kind }) => kind === "chapter")
      ? m.series_column_chapter()
      : m.series_column_book(),
  );
  const foundBook = foundBookReturn();

  let menuBook: SeriesBook | undefined = $state();

  function noteMenuBook(pressed: Element): boolean {
    const id = pressed.closest("[data-book-id]")?.getAttribute("data-book-id");
    menuBook = books.find((book) => book.id === id);
    return menuBook !== undefined;
  }

  function openMenuFromRowKeys(event: KeyboardEvent): void {
    if (
      event.target instanceof Element &&
      event.target.closest("[data-book-id]") !== null
    ) {
      openMenuFromKeys(event);
    }
  }

  const ids = $derived(books.map((book) => book.id));
  const isAllPicked = $derived(isComplete && selection.hasAll(ids));
  const isAnyPicked = $derived(ids.some((id) => selection.has(id)));

  function keepTextUnselectedOnShift(event: MouseEvent): void {
    if (event.shiftKey) {
      event.preventDefault();
    }
  }

  function pickRunOnShift(event: MouseEvent, book: SeriesBook): void {
    if (event.shiftKey) {
      event.preventDefault();
      selection.extendTo(book.id, ids);
    }
  }
</script>

{#snippet addedOn(added: string)}
  <span class="sr-only">{m.series_book_added({ date: added })}</span>
  <span aria-hidden="true">{added}</span>
{/snippet}

<ContextMenu.Root>
  <ContextMenuTrigger
    disabled={!hasContextMenu}
    class="contents"
    opensOnHold
    noteItem={noteMenuBook}
    onkeydown={openMenuFromRowKeys}
  >
    <TallCard
      rows={books.length}
      {@attach isAndroid ? followsWidth : undefined}
      class={[
        "relative overflow-hidden px-sm shadow-card-rest macos:rounded-none macos:border-0 macos:bg-transparent macos:px-none macos:shadow-none linux:@container linux:text-small",
        WINDOWS_CARD_PLATE,
      ]}
    >
      <VirtualTable
        items={books}
        key={(book: SeriesBook) => book.id}
        label={m.series_books_list()}
        columns={spacedColumns}
        {isComplete}
        {onNearEnd}
        {orderedBy}
        rowsTogether={isLinux ? LINUX_ROWS_TOGETHER : 1}
        onRowsReady={(rows: GridRows) => {
          foundBook?.rowsReady(rows);
        }}
        class="table-fixed select-none macos:macos-books-table"
      >
        {#snippet head()}
          <TableHeader class="linux:text-small">
            <tr aria-rowindex={1}>
              <TableHead
                scope="col"
                class="inline-series-row-check macos:inline-series-row-check-macos linux:first:ps-sm"
              >
                <Checkbox
                  bind:ref={selectAllBox}
                  checked={isAllPicked}
                  indeterminate={isAnyPicked && !isAllPicked}
                  aria-label={m.series_select_all()}
                  aria-busy={isPickingAll}
                  onCheckedChange={() => {
                    if (isAllPicked) {
                      onClear();
                    } else {
                      onPickAll();
                    }
                  }}
                />
              </TableHead>
              <TableHead scope="col">{columnName}</TableHead>
              {#if !folded.dates}
                <TableHead
                  scope="col"
                  class={columnLook(
                    "inline-series-column-added macos:inline-series-column-added-macos linux:book-columns-dropped:hidden",
                    "inline-[calc(var(--spacing-series-column-added)*var(--shown-text-scale))]",
                  )}
                >
                  {m.series_column_added()}
                </TableHead>
              {/if}
              {#if !folded.pages}
                <TableHead
                  scope="col"
                  class={columnLook(
                    "inline-series-column-pages linux:book-columns-dropped:hidden",
                    "inline-[max(var(--spacing-series-column-pages),3.25rem*var(--shown-text-scale))]",
                  )}
                >
                  {m.series_column_pages()}
                </TableHead>
              {/if}
              <TableHead
                scope="col"
                class={columnLook(
                  "inline-series-column-progress macos:inline-series-column-progress-macos",
                  "inline-[max(var(--spacing-series-column-progress),6.5rem*var(--shown-text-scale))]",
                )}
              >
                {m.series_column_progress()}
              </TableHead>
              <TableHead
                scope="col"
                class="inline-series-row-actions macos:inline-series-row-actions-macos linux:last:pe-sm"
              >
                <span class="sr-only">{m.series_column_actions()}</span>
              </TableHead>
            </tr>
          </TableHeader>
        {/snippet}
        {#snippet row(book: SeriesBook, rowIndex: number)}
          {const isPicked = $derived(selection.has(book.id))}
          {const isJustRead = $derived(marksJustRead && book.id === justRead)}
          {const isNameMuted = $derived(
            book.reading.state === "read" && !isPicked && !isJustRead,
          )}
          {const detailTone = $derived(
            isPicked || isJustRead ? "text-foreground" : "text-muted",
          )}
          {const added = $derived(dates.format(book.addedAtMs))}
          {const whyAway = $derived(
            marksNotConnected && book.file.kind === "notConnected"
              ? onNotConnected
              : undefined,
          )}
          <TableRow
            aria-rowindex={rowIndex}
            data-book-id={book.id}
            aria-selected={isPicked}
            data-stripe={rowIndex % 2 === 0}
            class={[
              "block-book-row-wide macos:border-0 macos:block-auto windows:border-native-row-rule",
              isJustRead && !isPicked && "bg-hover",
              isPicked &&
                "bg-selected-row hover:bg-selected-row macos:bg-transparent",
            ]}
            onmousedown={keepTextUnselectedOnShift}
          >
            <TableCell class="relative linux:first:ps-sm">
              {#if isPicked}
                <span
                  aria-hidden="true"
                  class="absolute inset-s-none inset-bs-none inset-be-none bg-accent inline-selected-edge macos:hidden"
                ></span>
              {/if}
              <Checkbox
                checked={isPicked}
                aria-label={m.series_select_book({ title: bookWords(book) })}
                onCheckedChange={() => {
                  selection.toggle(book.id);
                }}
                onclick={(event: MouseEvent) => {
                  pickRunOnShift(event, book);
                }}
              />
            </TableCell>
            <TableCell class={folded.dates ? "py-xs" : undefined}>
              <span class="flex items-center gap-icon-gap min-inline-none">
                {#if whyAway === undefined}
                  <a
                    href={resolve("/read/[book]", { book: book.id })}
                    draggable="false"
                    class={[
                      "truncate font-medium",
                      isNameMuted ? "text-muted" : "text-foreground",
                      isPicked && "macos:text-inherit",
                    ]}
                  >
                    {bookListWords(book)}
                  </a>
                {:else}
                  <button
                    type="button"
                    class="flex items-center gap-sm text-start font-medium text-muted min-inline-none"
                    onclick={() => {
                      whyAway(book);
                    }}
                  >
                    <span class="truncate">{bookListWords(book)}</span>
                    <NotConnectedTag />
                  </button>
                {/if}
                <BookMarks
                  {book}
                  class={isNameMuted ? "linux:text-muted" : undefined}
                />
                {#if isJustRead}
                  <JustReadBadge />
                {/if}
              </span>
              <span
                class="hidden truncate text-caption text-muted linux:book-columns-dropped:block"
              >
                {book.pageCount === null
                  ? m.series_book_added({ date: added })
                  : m.series_book_date_and_pages({
                      date: added,
                      pages: book.pageCount,
                    })}
              </span>
              {#if folded.dates}
                <span class={["block", detailTone]}>
                  {@render addedOn(added)}
                </span>
              {/if}
              {#if folded.pages && book.pageCount !== null}
                <span class={["block", detailTone]}>
                  {m.series_page_count({ count: book.pageCount })}
                </span>
              {/if}
            </TableCell>
            {#if !folded.dates}
              <TableCell
                class={[
                  "whitespace-nowrap linux:book-columns-dropped:hidden",
                  detailTone,
                ]}
              >
                {@render addedOn(added)}
              </TableCell>
            {/if}
            {#if !folded.pages}
              <TableCell
                class={[
                  "tabular-nums linux:book-columns-dropped:hidden",
                  detailTone,
                ]}
              >
                {book.pageCount ?? ""}
              </TableCell>
            {/if}
            <TableCell
              class={isPicked || isJustRead || book.reading.state === "started"
                ? "text-foreground"
                : "text-muted"}
            >
              <span
                class="flex flex-col gap-xs macos:flex-row macos:items-center macos:gap-sm"
              >
                <span
                  class={book.reading.state === "started"
                    ? "text-caption"
                    : "text-small"}
                >
                  {isJustRead && book.reading.state === "read"
                    ? m.series_book_read_just_now()
                    : progressWords(book)}
                </span>
                <BookProgress
                  {book}
                  class="inline-full macos:inline-book-progress-macos"
                />
              </span>
            </TableCell>
            <TableCell class="linux:last:pe-sm">
              <BookMenu
                {book}
                onMark={(mark: ReadMark) => {
                  onMark([book.id], mark);
                }}
                onBookmark={onBookmark === undefined
                  ? undefined
                  : () => {
                      onBookmark([book.id]);
                    }}
                onShowInFolder={onShowInFolder === undefined
                  ? undefined
                  : () => {
                      onShowInFolder(book.id);
                    }}
                onDelete={onDelete === undefined
                  ? undefined
                  : () => {
                      onDelete([book.id]);
                    }}
                onFind={onFindFolder === undefined
                  ? undefined
                  : () => {
                      onFindFolder(book);
                    }}
              />
            </TableCell>
          </TableRow>
        {/snippet}
      </VirtualTable>
    </TallCard>
  </ContextMenuTrigger>
  {#if hasContextMenu && menuBook !== undefined}
    {const target = $derived(menuBook)}
    <BookContextMenu
      book={target}
      onMark={(mark: ReadMark) => {
        onMark([target.id], mark);
      }}
      onBookmark={onBookmark === undefined
        ? undefined
        : () => {
            onBookmark([target.id]);
          }}
      onShowInFolder={onShowInFolder === undefined
        ? undefined
        : () => {
            onShowInFolder(target.id);
          }}
      onDelete={onDelete === undefined
        ? undefined
        : () => {
            onDelete([target.id]);
          }}
    />
  {/if}
</ContextMenu.Root>
