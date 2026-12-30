<script lang="ts">
  import {
    Bookmark,
    Ellipsis,
    Eye,
    FolderOpen,
    FolderSearch,
    EyeOff,
    ListChecks,
    Play,
    Trash,
  } from "@lucide/svelte";

  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type { Platform, ReadMark, SeriesBook } from "#lib/ipc/bindings.ts";
  import { marksBooksNotConnected } from "#lib/library/not-connected.ts";
  import { watchIphoneTurn } from "#lib/page/phone-turn.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { showFileLabel } from "#lib/page/show-file.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { bookWords } from "#lib/series-sections/book-number-words.ts";
  import { moreHeading } from "#lib/reader/more-heading.ts";

  import { bookActions } from "./book-actions";
  import { bookSummary } from "./book-reading";
  import { bookmarkToggleOf } from "./bookmark-toggle";

  const ICON_SIZE = 16;

  const DELETE_TONES = {
    ios: "plain",
    android: "plain",
    linux: "danger",
    macos: "plain",
    windows: "plain",
  } as const satisfies Record<Platform, "plain" | "danger">;

  let {
    book,
    phone,
    open = $bindable(false),
    isContext = false,
    onMark,
    onBookmark,
    onDelete,
    onShowInFolder,
    onSelect,
    onFind,
  }: {
    book: SeriesBook;
    phone?: { readonly seriesTitle: string };
    open?: boolean;
    isContext?: boolean;
    onMark: (mark: ReadMark) => void;
    onBookmark?: (() => void) | undefined;
    onDelete?: (() => void) | undefined;
    onShowInFolder?: (() => void) | undefined;
    onSelect?: () => void;
    onFind?: (() => void) | undefined;
  } = $props();

  const hasAccelerators = currentPlatform() === "windows";
  const headingId = $props.id();
  const naming = $derived(
    isContext
      ? {
          "aria-label": m.series_book_context_menu({
            book: bookWords(book),
            reading: bookSummary(book),
          }),
        }
      : phone !== undefined
        ? { "aria-labelledby": headingId }
        : {},
  );
  const actions = $derived(bookActions(book.reading));
  const find = $derived(
    marksBooksNotConnected(currentPlatform()) &&
      book.file.kind === "notConnected"
      ? onFind
      : undefined,
  );
  let isPickingNext = false;

  function close(): void {
    open = false;
  }

  $effect(() => close);
  $effect(() => (open ? watchIphoneTurn(close) : undefined));

  function startPickingOnceClosed(event: Event): void {
    if (isPickingNext) {
      isPickingNext = false;
      event.preventDefault();
      onSelect?.();
    }
  }
</script>

<DropdownMenu bind:open>
  {#if phone !== undefined}
    <DropdownMenuTrigger>
      {#snippet child({ props })}
        <Button
          {...props}
          variant="plain"
          iconOnly
          label={m.series_book_more({ title: bookWords(book) })}
          class="me-xs shrink-0"
        >
          <Icon name="ellipsis" />
        </Button>
      {/snippet}
    </DropdownMenuTrigger>
  {:else}
    <Tooltip label={m.series_book_more_short()}>
      {#snippet child({ props: tip })}
        <DropdownMenuTrigger {...tip}>
          {#snippet child({ props })}
            <Button
              {...props}
              look="row-action"
              aria-label={m.series_book_more({ title: bookWords(book) })}
              class="block-pointer-target inline-pointer-target before:block-pointer-target before:inline-pointer-target macos:block-book-menu-macos macos:inline-book-menu-macos macos:before:block-book-menu-macos macos:before:inline-book-menu-macos"
            >
              <Ellipsis size={ICON_SIZE} aria-hidden="true" />
            </Button>
          {/snippet}
        </DropdownMenuTrigger>
      {/snippet}
    </Tooltip>
  {/if}
  <DropdownMenuContent
    to="main"
    align="end"
    {...naming}
    onCloseAutoFocus={startPickingOnceClosed}
    class="min-inline-book-menu"
  >
    {#if phone !== undefined && !isContext}
      {const heading = $derived(
        moreHeading(bookWords(book), phone.seriesTitle),
      )}
      <p
        id={headingId}
        class="flex flex-col px-native-menu-item-inline pbs-xs pbe-2xs text-footnote text-muted contain-inline-size"
      >
        <span class="text-foreground tabular-nums">{bookSummary(book)}</span>
        <span class="flex gap-2xs min-inline-none">
          <span class="truncate">{heading.lead}</span>
          {#if heading.tail !== ""}
            <span class="shrink-0 whitespace-nowrap">{heading.tail}</span>
          {/if}
        </span>
      </p>
    {/if}
    {#if find !== undefined}
      <DropdownMenuItem onSelect={find}>
        <FolderSearch size={ICON_SIZE} aria-hidden="true" />
        {m.missing_find_folder()}
      </DropdownMenuItem>
    {/if}
    <DropdownMenuItem
      disabled={find !== undefined}
      onSelect={() => {
        void goto(resolve("/read/[book]", { book: book.id }));
      }}
    >
      <Play size={ICON_SIZE} aria-hidden="true" />
      <span class="flex-1">
        {actions.read === "continue"
          ? m.series_continue_reading()
          : m.series_start_reading()}
      </span>
      {#if hasAccelerators}
        <Kbd aria-hidden="true">{m.series_enter_key()}</Kbd>
      {/if}
    </DropdownMenuItem>
    <DropdownMenuItem
      onSelect={() => {
        onMark(actions.mark);
      }}
    >
      {#if actions.mark === "read"}
        <Eye size={ICON_SIZE} aria-hidden="true" />
        {m.series_mark_read()}
      {:else}
        <EyeOff size={ICON_SIZE} aria-hidden="true" />
        {m.series_mark_unread()}
      {/if}
    </DropdownMenuItem>
    {#if onBookmark !== undefined && bookmarkToggleOf([book]).isBookmarking}
      <DropdownMenuItem onSelect={onBookmark}>
        <Bookmark size={ICON_SIZE} aria-hidden="true" />
        {m.series_bookmark()}
      </DropdownMenuItem>
    {/if}
    {#if onSelect !== undefined}
      <DropdownMenuItem
        onSelect={() => {
          isPickingNext = true;
        }}
      >
        <ListChecks size={ICON_SIZE} aria-hidden="true" />
        {m.series_select()}
      </DropdownMenuItem>
    {/if}
    {#if onShowInFolder !== undefined}
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={find !== undefined} onSelect={onShowInFolder}>
        <FolderOpen size={ICON_SIZE} aria-hidden="true" />
        {showFileLabel(currentPlatform())}
      </DropdownMenuItem>
    {/if}
    {#if onDelete !== undefined}
      {#if onShowInFolder === undefined}
        <DropdownMenuSeparator />
      {/if}
      <DropdownMenuItem
        tone={DELETE_TONES[currentPlatform()]}
        disabled={find !== undefined}
        onSelect={onDelete}
      >
        <Trash size={ICON_SIZE} aria-hidden="true" />
        <span class="flex-1">{m.library_delete()}</span>
        {#if hasAccelerators}
          <Kbd aria-hidden="true">{m.series_delete_key()}</Kbd>
        {/if}
      </DropdownMenuItem>
    {/if}
  </DropdownMenuContent>
</DropdownMenu>
