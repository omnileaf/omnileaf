<script lang="ts">
  import {
    BookImage,
    Columns2,
    Ellipsis,
    Eye,
    FolderOpen,
    Images,
    Keyboard,
    Library,
    LibraryBig,
    List,
    Maximize,
    type LucideProps,
    RotateCcw,
    Scan,
  } from "@lucide/svelte";
  import { Dialog, DropdownMenu as DropdownMenuPrimitive } from "bits-ui";
  import type { Component } from "svelte";

  import { resolve } from "$app/paths";
  import type { ResolvedPathname } from "$app/types";
  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { DrawerContent } from "#lib/components/ui/drawer/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { Item, ItemTitle } from "#lib/components/ui/item/index.ts";
  import { ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import { takeBackWithinScreen } from "#lib/navigation/back-within-screen.ts";
  import { paneArrowKeys } from "#lib/navigation/pane-arrow-keys.ts";
  import { rovingTabStop } from "#lib/navigation/roving-tab-stop.ts";
  import { showFileLabel } from "#lib/page/show-file.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { moreHeading } from "./more-heading.ts";
  import {
    READER_ICON_SIZE,
    readerButton,
    readerIconSize,
  } from "./reader-bar.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import { onPlainClick } from "./reader-origin.ts";
  import ReaderIcon from "./ReaderIcon.svelte";
  import { marksActionRow } from "#lib/notices/toast-room.ts";

  interface MoreAction {
    readonly icon: IconName;
    readonly fallback: Component<LucideProps>;
    readonly label: string;
    readonly act: () => void;
  }

  const ITEM_ICON_SIZE = 16;
  const SHEET = {
    header: "flex flex-col px-sheet-inline pbs-sheet-gap",
    heading: "text-title font-bold",
    list: "flex flex-col px-sm pbs-sm pbe-sheet-bottom",
    iconSize: undefined,
    icon: "",
    row: "reader-sheet-action",
    title: "font-medium",
    rule: "my-xs border-border",
    shape: "",
    focus: "",
    isMenu: false,
  } as const;
  const PHONE_SHEET = {
    header: "flex flex-col px-lg",
    heading:
      "text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title",
    list: "flex flex-col pbs-sm pbe-native-reader-bar-end",
    iconSize: 20,
    icon: "text-muted",
    row: "row",
    title: "",
    rule: "mx-lg my-sm border-native-menu-rule",
    shape: "rounded-native-menu-item",
    focus: `focus-visible:bg-native-row-pressed ${ROW_FOCUS_RING}`,
    isMenu: true,
  } as const;

  let {
    title,
    seriesTitle,
    pageNumber,
    pageCount,
    showsPageCount = true,
    platform,
    onPageJump,
    onMarkRead,
    onStartOver,
    onShowFile,
    onGuidedPanels,
    onSplitSpread,
    onFullPage,
    onSavePanel,
    onUseAsCover,
    onShortcuts,
    series,
    onOpenChange,
  }: {
    title: string;
    seriesTitle: string;
    pageNumber: number;
    pageCount: number;
    showsPageCount?: boolean;
    platform: Platform;
    onPageJump?: () => void;
    onMarkRead: () => void;
    onStartOver: () => void;
    onShowFile: (() => void) | undefined;
    onGuidedPanels?: (() => void) | undefined;
    onSplitSpread?: (() => void) | undefined;
    onSavePanel?: (() => void) | undefined;
    onUseAsCover?: (() => void) | undefined;
    onFullPage?: (() => void) | undefined;
    onShortcuts?: (() => void) | undefined;
    series?:
      | {
          readonly href: ResolvedPathname;
          readonly goBack: (() => void) | undefined;
        }
      | undefined;
    onOpenChange: (isOpen: boolean) => void;
  } = $props();

  const chrome = getReaderChrome();
  const floats = $derived(chrome.floats);
  const isOnPhone = $derived(chrome.isOnPhone);
  const isKit = $derived(chrome.hasKitIcons);
  const button = $derived(readerButton(platform, chrome.width));
  const sheet = $derived(isOnPhone ? PHONE_SHEET : SHEET);
  const heading = $derived(moreHeading(title, seriesTitle));
  const headingId = $props.id();
  const itemRole = $derived(sheet.isMenu ? "menuitem" : undefined);
  let trigger: HTMLButtonElement | null = $state(null);

  export function focusTrigger(): void {
    trigger?.focus({ preventScroll: true });
  }

  let isSheetOpen = $state(false);
  let actionsHeight = $state(0);
  let actionsViewportHeight = $state(0);
  const scrollsActions = $derived(actionsHeight > actionsViewportHeight);
  let isMenuOpen = $state(false);
  const showFile = $derived(showFileLabel(platform));
  const moreActions: readonly MoreAction[] = $derived([
    ...(onPageJump === undefined
      ? []
      : [
          {
            icon: "list",
            fallback: List,
            label: m.reader_jump_to_page(),
            act: onPageJump,
          } satisfies MoreAction,
        ]),
    {
      icon: "eye",
      fallback: Eye,
      label: m.reader_mark_read(),
      act: onMarkRead,
    },
    {
      icon: "rotate-ccw",
      fallback: RotateCcw,
      label: m.reader_start_over(),
      act: onStartOver,
    },
    ...(onFullPage === undefined
      ? []
      : [
          {
            icon: "maximize",
            fallback: Maximize,
            label: m.reader_full_page(),
            act: onFullPage,
          } satisfies MoreAction,
        ]),
    ...(onGuidedPanels === undefined
      ? []
      : [
          {
            icon: "scan",
            fallback: Scan,
            label: m.reader_guided_panels(),
            act: onGuidedPanels,
          } satisfies MoreAction,
        ]),
    ...(onSplitSpread === undefined
      ? []
      : [
          {
            icon: "columns-2",
            fallback: Columns2,
            label: m.reader_split_spread(),
            act: onSplitSpread,
          } satisfies MoreAction,
        ]),
    ...(onSavePanel === undefined
      ? []
      : [
          {
            icon: "images",
            fallback: Images,
            label: m.reader_save_panel(),
            act: onSavePanel,
          } satisfies MoreAction,
        ]),
    ...(onUseAsCover === undefined
      ? []
      : [
          {
            icon: "book",
            fallback: BookImage,
            label: m.reader_use_as_cover(),
            act: onUseAsCover,
          } satisfies MoreAction,
        ]),
    ...(onShowFile === undefined
      ? []
      : [
          {
            icon: "folder-open",
            fallback: FolderOpen,
            label: showFile,
            act: onShowFile,
          } satisfies MoreAction,
        ]),
    ...(onShortcuts === undefined
      ? []
      : [
          {
            icon: "keyboard",
            fallback: Keyboard,
            label: m.reader_keyboard_shortcuts(),
            act: onShortcuts,
          } satisfies MoreAction,
        ]),
  ]);

  function closeSheet(): void {
    isSheetOpen = false;
    onOpenChange(false);
  }

  function closeMenu(): void {
    isMenuOpen = false;
    onOpenChange(false);
  }

  function closesWhenGone(): () => void {
    return () => {
      if (isMenuOpen) {
        closeMenu();
      }
      if (isSheetOpen) {
        closeSheet();
      }
    };
  }

  $effect(() => {
    if (isSheetOpen) {
      return takeBackWithinScreen(closeSheet);
    }
    if (isMenuOpen) {
      return takeBackWithinScreen(closeMenu);
    }
    return undefined;
  });
</script>

{#if chrome.windowWidth === "expanded" || floats || chrome.isCommandBar || chrome.isOnAndroidTablet}
  <DropdownMenu bind:open={isMenuOpen} {onOpenChange}>
    <DropdownMenuTrigger>
      {#snippet child({ props })}
        <Button
          {...props}
          bind:ref={trigger}
          {@attach closesWhenGone}
          look="icon"
          aria-label={m.series_book_more({ title })}
          class={button}
        >
          <ReaderIcon
            name="ellipsis"
            fallback={Ellipsis}
            {isKit}
            size={readerIconSize(platform)}
          />
        </Button>
      {/snippet}
    </DropdownMenuTrigger>
    <DropdownMenuContent
      to="main"
      align="end"
      class={cn("min-inline-book-menu", floats && "max-inline-book-menu-max")}
    >
      {#if floats}
        <div
          id={headingId}
          aria-hidden="true"
          class="flex flex-col px-native-menu-item-inline py-xs text-footnote text-muted min-inline-none"
        >
          {#if showsPageCount}
            <span class="text-native-on-menu tabular-nums">
              {m.reader_page_of({ page: pageNumber, count: pageCount })}
            </span>
          {/if}
          <span class="flex gap-2xs min-inline-none">
            <span class="truncate">{heading.lead}</span>
            {#if heading.tail !== ""}
              <span class="shrink-0 whitespace-nowrap">{heading.tail}</span>
            {/if}
          </span>
        </div>
      {/if}
      <DropdownMenuPrimitive.Group
        aria-labelledby={floats ? headingId : undefined}
        class="flex flex-col"
      >
        {#each moreActions as action (action.icon)}
          <DropdownMenuItem onSelect={action.act}>
            <action.fallback size={ITEM_ICON_SIZE} aria-hidden="true" />
            {action.label}
          </DropdownMenuItem>
        {/each}
        {#if chrome.isOnPhone || chrome.platform === "android"}
          <DropdownMenuSeparator />
        {:else}
          <hr
            class="-mx-xs my-xs border-border linux:-mx-menu-pad linux:my-menu-rule"
          />
        {/if}
        {#if series !== undefined}
          {const { href, goBack } = $derived(series)}
          <DropdownMenuItem>
            {#snippet child({ props })}
              <a
                {...props}
                {href}
                onclick={goBack === undefined
                  ? undefined
                  : onPlainClick(goBack)}
              >
                <LibraryBig size={ITEM_ICON_SIZE} aria-hidden="true" />
                {m.library_open_series()}
              </a>
            {/snippet}
          </DropdownMenuItem>
        {/if}
        <DropdownMenuItem>
          {#snippet child({ props })}
            <a {...props} href={resolve("/(app)")}>
              <Library size={ITEM_ICON_SIZE} aria-hidden="true" />
              {m.reader_back_label()}
            </a>
          {/snippet}
        </DropdownMenuItem>
      </DropdownMenuPrimitive.Group>
    </DropdownMenuContent>
  </DropdownMenu>
{:else}
  <Button
    bind:ref={trigger}
    {@attach closesWhenGone}
    type="button"
    look="icon"
    aria-label={m.series_book_more({ title })}
    aria-haspopup="dialog"
    aria-expanded={isSheetOpen}
    class={button}
    onclick={() => {
      isSheetOpen = true;
      onOpenChange(true);
    }}
  >
    <ReaderIcon
      name="ellipsis"
      fallback={Ellipsis}
      isKit={isOnPhone}
      size={READER_ICON_SIZE}
    />
  </Button>
  <Dialog.Root
    open={isSheetOpen}
    onOpenChange={(isNowOpen: boolean) => {
      if (!isNowOpen) {
        closeSheet();
      }
    }}
  >
    <DrawerContent onDismiss={closeSheet} to="main">
      <div class={sheet.header}>
        <DialogTitle id={headingId} class={sheet.heading}>{title}</DialogTitle>
        {#if isOnPhone}
          <p class="text-small text-muted">
            {showsPageCount
              ? m.reader_book_at_page({
                  title: seriesTitle,
                  page: pageNumber,
                  count: pageCount,
                })
              : seriesTitle}
          </p>
        {/if}
      </div>
      <div
        {@attach marksActionRow}
        role="presentation"
        class={[
          "overflow-y-auto overscroll-contain min-block-none",
          scrollsActions ? "touch-pan-y" : "touch-none",
        ]}
        bind:clientHeight={actionsViewportHeight}
        onpointerdown={(event) => {
          if (scrollsActions) {
            event.stopPropagation();
          }
        }}
      >
        <div
          {@attach sheet.isMenu && paneArrowKeys}
          {@attach sheet.isMenu && rovingTabStop}
          role={sheet.isMenu ? "menu" : undefined}
          aria-labelledby={sheet.isMenu ? headingId : undefined}
          class={sheet.list}
          bind:clientHeight={actionsHeight}
        >
          {#each moreActions as action (action.icon)}
            <Item
              look={sheet.row}
              role={itemRole}
              class={[sheet.shape, sheet.focus]}
            >
              {#snippet child({ props })}
                <Button
                  {...props}
                  type="button"
                  look="row"
                  onclick={() => {
                    closeSheet();
                    action.act();
                  }}
                >
                  <ReaderIcon
                    name={action.icon}
                    fallback={action.fallback}
                    isKit={isOnPhone}
                    size={READER_ICON_SIZE}
                    kitSize={sheet.iconSize}
                    class={sheet.icon}
                  />
                  <ItemTitle class={sheet.title}>{action.label}</ItemTitle>
                </Button>
              {/snippet}
            </Item>
          {/each}
          <hr class={sheet.rule} />
          <Item
            look={sheet.row}
            role={itemRole}
            class={[sheet.shape, sheet.focus]}
          >
            {#snippet child({ props })}
              <a {...props} href={resolve("/(app)")}>
                <ReaderIcon
                  name="library"
                  fallback={Library}
                  isKit={isOnPhone}
                  size={READER_ICON_SIZE}
                  kitSize={sheet.iconSize}
                  class={sheet.icon}
                />
                <ItemTitle class={sheet.title}>
                  {m.reader_back_label()}
                </ItemTitle>
              </a>
            {/snippet}
          </Item>
        </div>
      </div>
    </DrawerContent>
  </Dialog.Root>
{/if}
