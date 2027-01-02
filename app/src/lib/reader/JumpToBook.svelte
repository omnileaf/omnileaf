<script lang="ts">
  import { List, X } from "@lucide/svelte";
  import { Dialog } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import {
    DrawerContent,
    SheetHeader,
  } from "#lib/components/ui/drawer/index.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import type { OpenedBook, SeriesBook } from "#lib/ipc/bindings.ts";
  import { endsOnBack } from "#lib/page/ends-on-back.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { standInBook } from "#lib/series/series-stand-ins.ts";

  import { everyBookIn } from "./every-book.ts";
  import { jumpListPhoneLook } from "./jump-list-look.ts";
  import JumpToBookList from "./JumpToBookList.svelte";
  import {
    IPAD_SIDE_PANEL,
    READER_GLASS,
    READER_ICON_SIZE,
    READER_SIDE_PANEL,
    readerButton,
    readerIconSize,
  } from "./reader-bar.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import { holdsFocusFor, returnsFocusFrom } from "./pane-focus.ts";
  import { WINDOWS_FLYOUT } from "./windows-reader-bar.ts";

  let {
    isOpen,
    takesFocus = false,
    focusWithoutTrigger = () => undefined,
    book,
    seriesTitle,
    currentPage,
    showsPageCount,
    onClose,
  }: {
    isOpen: boolean;
    takesFocus?: boolean;
    focusWithoutTrigger?: () => void;
    book: OpenedBook;
    seriesTitle: string;
    currentPage: number;
    showsPageCount: boolean;
    onClose: () => void;
  } = $props();

  const chrome = getReaderChrome();
  const isAside = $derived(
    chrome.windowWidth === "expanded" ||
      chrome.isCommandBar ||
      chrome.isOnAndroidTablet,
  );
  const isOnPhone = $derived(chrome.isOnPhone || chrome.isOnIpad);
  const phoneLook = $derived(
    jumpListPhoneLook(chrome.platform, chrome.settingsWidth),
  );
  const titleId = $props.id();
  let books: SeriesBook[] | undefined = $state();
  const screenshotMode = getScreenshotMode();
  const shownBooks = $derived(
    books !== undefined && screenshotMode.isOn ? books.map(standInBook) : books,
  );

  const subtitle = $derived(
    books === undefined ? seriesTitle : countedSubtitle(books),
  );

  function countedSubtitle(rows: readonly SeriesBook[]): string {
    const counted = { series: seriesTitle, count: rows.length };
    return rows.length > 0 && rows.every(({ kind }) => kind === "chapter")
      ? m.reader_jump_subtitle_chapters(counted)
      : m.reader_jump_subtitle(counted);
  }

  endsOnBack(
    () => isOpen && isAside,
    () => {
      onClose();
    },
  );

  $effect(() => {
    if (!isOpen) {
      return;
    }
    const series = book.series;
    let currentRead = 0;
    let isOpenForThisSeries = true;
    books = undefined;
    function loadBooks(): void {
      const read = currentRead + 1;
      currentRead = read;
      void everyBookIn(series).then((found) => {
        if (isOpenForThisSeries && read === currentRead) {
          books = found ?? [];
        }
      }, reportFailure);
    }
    const stopWatching = listenForLibraryChanges(loadBooks, reportFailure);
    loadBooks();
    return () => {
      isOpenForThisSeries = false;
      stopWatching();
    };
  });
</script>

{#snippet list()}
  <JumpToBookList
    books={shownBooks}
    current={book.id}
    {currentPage}
    {showsPageCount}
    {onClose}
  />
{/snippet}

{#if isAside && phoneLook !== undefined}
  {#if isOpen}
    <aside
      aria-labelledby={titleId}
      {@attach returnsFocusFrom("jump", () => ({
        takesFocus,
        focusWithoutTrigger,
      }))}
      data-ground={chrome.isOnIpad ? "grouped" : undefined}
      class={chrome.isOnIpad ? IPAD_SIDE_PANEL : READER_SIDE_PANEL}
    >
      {#if chrome.isOnIpad}
        <div
          class="grid grid-cols-reader-sheet-header items-center gap-x-xs px-lg pbs-lg"
        >
          <div class="col-start-2 flex flex-col text-center min-inline-none">
            <h2
              id={titleId}
              class="text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title wrap-anywhere"
            >
              {m.reader_jump_to_book()}
            </h2>
            <p class="line-clamp-2 text-caption text-muted">{subtitle}</p>
          </div>
          <Button
            type="button"
            look="quiet"
            class="touch-auto justify-self-end rounded-full px-sm text-body min-block-native-target min-inline-native-target"
            onclick={onClose}
          >
            {m.reader_settings_done()}
          </Button>
        </div>
      {:else}
        <div class="flex items-center gap-sm ps-lg pe-sm pbs-md pbe-sm">
          <div class="flex flex-1 flex-col min-inline-none">
            <h2 id={titleId} class="text-title font-semibold">
              {m.reader_jump_to_book()}
            </h2>
            <p class="truncate text-small text-muted">{subtitle}</p>
          </div>
          <Button
            type="button"
            look="icon"
            iconOnly
            label={m.reader_jump_close()}
            class="shrink-0 touch-auto min-block-native-target min-inline-native-target"
            onclick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </Button>
        </div>
      {/if}
      <div class={phoneLook.sheetList}>
        {@render list()}
      </div>
    </aside>
  {/if}
{:else if isAside}
  {#if isOpen}
    <aside
      {@attach chrome.isCommandBar ? holdsFocusFor("jump") : undefined}
      aria-labelledby={titleId}
      class={cn(
        chrome.isCommandBar ? WINDOWS_FLYOUT : READER_GLASS,
        "absolute inset-e-reader-edge inset-bs-reader-settings-top inset-be-reader-edge me-safe-end flex flex-col inline-reader-settings ios:inset-bs-reader-settings-top-wide android:inset-bs-reader-settings-top-wide",
      )}
    >
      <div class="flex items-center gap-sm px-lg pbs-md pbe-sm">
        <span
          class="flex shrink-0 items-center justify-center rounded-shadcn-control bg-chip block-reader-dense inline-reader-dense"
        >
          <List size={readerIconSize(chrome.platform)} aria-hidden="true" />
        </span>
        <div class="flex flex-1 flex-col min-inline-none">
          <h2 id={titleId} class="text-body font-semibold">
            {m.reader_jump_to_book()}
          </h2>
          <p class="truncate text-small text-muted expanded:text-caption">
            {subtitle}
          </p>
        </div>
        <Button
          type="button"
          look="icon"
          iconOnly
          label={m.reader_jump_close()}
          class={readerButton(chrome.platform, chrome.width)}
          onclick={onClose}
        >
          <X size={readerIconSize(chrome.platform)} aria-hidden="true" />
        </Button>
      </div>
      <div class="flex-1 overflow-y-auto px-lg pbe-lg">
        {@render list()}
      </div>
    </aside>
  {/if}
{:else}
  <Dialog.Root
    open={isOpen}
    onOpenChange={(open: boolean) => {
      if (!open) {
        onClose();
      }
    }}
  >
    <DrawerContent
      to="main"
      movesWith="reader"
      onDismiss={onClose}
      height={isOnPhone ? "large" : "fit"}
      ground={isOnPhone ? "grouped" : "plain"}
      class={[
        !isOnPhone && "max-block-reader-sheet",
        chrome.isOnIpad && "mx-auto max-inline-reader-dock",
      ]}
    >
      {#if isOnPhone}
        <SheetHeader
          title={m.reader_jump_to_book()}
          {subtitle}
          doneLabel={m.reader_settings_done()}
          onDone={onClose}
        />
      {:else}
        <div class="flex items-center gap-sm px-sheet-inline pbs-sheet-gap">
          <span
            class="flex shrink-0 items-center justify-center rounded-shadcn-control bg-chip block-reader-dense inline-reader-dense"
          >
            <List size={READER_ICON_SIZE} aria-hidden="true" />
          </span>
          <div class="flex flex-1 flex-col min-inline-none">
            <DialogTitle class="text-body font-semibold">
              {m.reader_jump_to_book()}
            </DialogTitle>
            <p class="truncate text-small text-muted expanded:text-caption">
              {subtitle}
            </p>
          </div>
          <Button
            type="button"
            look="bar-icon"
            class="px-md font-medium min-block-touch-target"
            onclick={onClose}
          >
            {m.reader_settings_done()}
          </Button>
        </div>
      {/if}
      <div
        class={phoneLook === undefined
          ? "overflow-y-auto px-sheet-inline pbs-md pbe-sheet-bottom"
          : phoneLook.sheetList}
      >
        {@render list()}
      </div>
    </DrawerContent>
  </Dialog.Root>
{/if}
