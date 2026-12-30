<script lang="ts">
  import {
    BookOpen,
    Bookmark,
    BookmarkMinus,
    Ellipsis,
    Eye,
    EyeOff,
    FolderOpen,
    FolderSearch,
    ListChecks,
    Play,
    Trash,
  } from "@lucide/svelte";
  import { Dialog } from "bits-ui";

  import { resolve } from "$app/paths";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { DrawerContent } from "#lib/components/ui/drawer/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    IOS_ROW_SUBTITLE_TYPE,
    ITEM_LOOKS,
    ROW_FOCUS_RING,
  } from "#lib/components/ui/item/looks.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type { ReadMark, SeriesBook } from "#lib/ipc/bindings.ts";
  import { marksBooksNotConnected } from "#lib/library/not-connected.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { showFileLabel } from "#lib/page/show-file.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { bookWords } from "#lib/series-sections/book-number-words.ts";

  import { bookActions } from "./book-actions";
  import { bookmarkToggleOf } from "./bookmark-toggle";
  import { bookSummary, readingWords } from "./book-reading";
  import { marksActionRow } from "#lib/notices/toast-room.ts";

  const ICON_SIZE = 18;
  const PHONE_ICON_SIZE = 20;
  const PHONE_SHEET = {
    head: "flex flex-col ps-lg pe-md pbe-sm",
    words: "flex flex-col",
    title:
      "text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title",
    line: "text-native-row-subtitle tracking-native-row-subtitle text-muted",
    rows: "flex flex-col pbe-sm mbe-safe-bottom",
    rule: "mx-lg my-sm border-border",
    icon: "text-muted",
  } as const;
  const SHEET = {
    head: "flex items-center gap-md px-sheet-inline pbs-sheet-gap",
    words: "flex flex-col gap-2xs",
    title: "text-title font-bold ios:text-body ios:font-semibold",
    line: `text-detail text-muted ${IOS_ROW_SUBTITLE_TYPE}`,
    rows: "flex flex-col px-sm pbs-sm pbe-sheet-bottom ios:mx-sheet-inline ios:mbs-md ios:mbe-sheet-bottom ios:divide-y ios:divide-ios-separator ios:overflow-hidden ios:rounded-ios-cell ios:bg-ios-cell ios:p-none",
    rule: "my-xs border-border",
    icon: "",
  } as const;
  const OFF =
    "aria-disabled:cursor-default aria-disabled:text-foreground/38 aria-disabled:hover:bg-transparent aria-disabled:[&>:is(svg,[data-icon])]:text-current";
  const ACTION =
    "gap-md rounded-control px-sm text-body font-medium min-block-touch-target ios:font-regular ios:flex-row-reverse ios:justify-between ios:rounded-none ios:px-lg";

  let {
    book,
    isOnPhone,
    onMark,
    onSelect,
    onToggleBookmark,
    onShowFile,
    onDelete,
    onFind,
  }: {
    book: SeriesBook;
    isOnPhone: boolean;
    onMark: (mark: ReadMark) => void;
    onSelect: () => void;
    onToggleBookmark?: (() => void) | undefined;
    onShowFile?: (() => void) | undefined;
    onDelete?: (() => void) | undefined;
    onFind?: (() => void) | undefined;
  } = $props();

  const deleteTone = $derived(
    isOnPhone ? "text-native-on-button-destructive" : "text-danger",
  );
  const action = $derived(
    isOnPhone ? `${ITEM_LOOKS.row} ${ROW_FOCUS_RING}` : ACTION,
  );
  const look = $derived(isOnPhone ? PHONE_SHEET : SHEET);
  const iconSize = $derived(isOnPhone ? PHONE_ICON_SIZE : ICON_SIZE);
  const subtitle = $derived(
    isOnPhone
      ? bookSummary(book)
      : readingWords(book.reading, m.series_book_unread),
  );
  const actions = $derived(bookActions(book.reading));
  const isBookmarking = $derived(bookmarkToggleOf([book]).isBookmarking);
  const readLabel = $derived(
    actions.read === "continue"
      ? m.series_continue_reading()
      : m.series_start_reading(),
  );
  const isAndroid = currentPlatform() === "android";
  const marks = $derived(isAndroid ? actions.marks : [actions.mark]);
  const isFileThere = $derived(book.file.kind === "present");
  const find = $derived(
    marksBooksNotConnected(currentPlatform()) &&
      book.file.kind === "notConnected"
      ? onFind
      : undefined,
  );
  let isOpen = $state(false);

  function close(): void {
    isOpen = false;
  }
</script>

{#if isOnPhone}
  <Button
    type="button"
    variant="plain"
    iconOnly
    label={m.series_book_more({ title: bookWords(book) })}
    aria-haspopup="dialog"
    aria-expanded={isOpen}
    class="me-md shrink-0 text-muted"
    onclick={() => {
      isOpen = true;
    }}
  >
    <Icon name="ellipsis" />
  </Button>
{:else}
  <Tooltip
    label={m.series_book_more_short()}
    type="button"
    aria-haspopup="dialog"
    aria-expanded={isOpen}
    aria-label={m.series_book_more({ title: bookWords(book) })}
    onclick={() => {
      isOpen = true;
    }}
  >
    {#snippet child({ props })}
      <Button
        {...props}
        look="row-action"
        class="shrink-0 block-touch-target inline-touch-target before:block-pointer-target before:inline-pointer-target"
      >
        <Ellipsis size={ICON_SIZE} aria-hidden="true" />
      </Button>
    {/snippet}
  </Tooltip>
{/if}

<Dialog.Root bind:open={isOpen}>
  <DrawerContent onDismiss={close} class="ios:bg-ios-grouped">
    <div class={look.head}>
      <span
        aria-hidden="true"
        class="hidden shrink-0 items-center justify-center rounded-shadcn-control bg-ios-fill block-reader-dense inline-reader-dense ios:flex"
      >
        <BookOpen size={ICON_SIZE} />
      </span>
      <div class={look.words}>
        <DialogTitle class={look.title}>
          {bookWords(book)}
        </DialogTitle>
        <p class={look.line}>
          {subtitle}
        </p>
      </div>
    </div>
    <div {@attach marksActionRow} class={look.rows}>
      {#if find !== undefined}
        <Button
          type="button"
          look="row"
          class={action}
          onclick={() => {
            close();
            find();
          }}
        >
          <FolderSearch size={iconSize} aria-hidden="true" class={look.icon} />
          <span data-slot="item-title">{m.missing_find_folder()}</span>
        </Button>
        <Button
          type="button"
          look="row"
          aria-disabled="true"
          class={[action, OFF]}
        >
          <Play size={iconSize} aria-hidden="true" class={look.icon} />
          <span data-slot="item-title">{readLabel}</span>
        </Button>
      {:else}
        <a
          href={resolve("/read/[book]", { book: book.id })}
          class={["flex items-center hover:bg-hover", action]}
        >
          <Play size={iconSize} aria-hidden="true" class={look.icon} />
          <span data-slot="item-title">{readLabel}</span>
        </a>
      {/if}
      {#each marks as mark (mark)}
        <Button
          type="button"
          look="row"
          class={action}
          onclick={() => {
            close();
            onMark(mark);
          }}
        >
          {#if mark === "read"}
            <Eye size={iconSize} aria-hidden="true" class={look.icon} />
            <span data-slot="item-title">{m.series_mark_read()}</span>
          {:else}
            <EyeOff size={iconSize} aria-hidden="true" class={look.icon} />
            <span data-slot="item-title">{m.series_mark_unread()}</span>
          {/if}
        </Button>
      {/each}
      {#if onToggleBookmark !== undefined}
        <Button
          type="button"
          look="row"
          class={action}
          onclick={() => {
            close();
            onToggleBookmark();
          }}
        >
          {#if isBookmarking}
            <Bookmark size={iconSize} aria-hidden="true" class={look.icon} />
            <span data-slot="item-title">{m.series_bookmark()}</span>
          {:else}
            <BookmarkMinus
              size={iconSize}
              aria-hidden="true"
              class={look.icon}
            />
            <span data-slot="item-title">{m.series_remove_bookmark()}</span>
          {/if}
        </Button>
      {/if}
      <Button
        type="button"
        look="row"
        class={action}
        onclick={() => {
          close();
          onSelect();
        }}
      >
        <ListChecks size={iconSize} aria-hidden="true" class={look.icon} />
        <span data-slot="item-title">{m.series_select()}</span>
      </Button>
      {#if onShowFile !== undefined || onDelete !== undefined}
        <hr class={look.rule} />
      {/if}
      {#if onShowFile !== undefined}
        <Button
          type="button"
          look="row"
          aria-disabled={!isFileThere}
          class={[action, OFF]}
          onclick={() => {
            if (isFileThere) {
              close();
              onShowFile();
            }
          }}
        >
          <FolderOpen size={iconSize} aria-hidden="true" class={look.icon} />
          <span data-slot="item-title">{showFileLabel(currentPlatform())}</span>
        </Button>
      {/if}
      {#if onDelete !== undefined}
        <Button
          type="button"
          look="row"
          aria-disabled={find !== undefined}
          class={[action, deleteTone, OFF]}
          onclick={() => {
            if (find === undefined) {
              close();
              onDelete();
            }
          }}
        >
          <Trash size={iconSize} aria-hidden="true" />
          <span data-slot="item-title">{m.library_delete()}</span>
        </Button>
      {/if}
    </div>
  </DrawerContent>
</Dialog.Root>
