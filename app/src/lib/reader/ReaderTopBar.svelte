<script lang="ts">
  import {
    Bookmark,
    ChevronDown,
    Keyboard,
    Maximize,
    SlidersHorizontal,
  } from "@lucide/svelte";
  import { mergeProps } from "bits-ui";
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";

  import type { ResolvedPathname } from "$app/types";
  import { cn } from "#lib/components/cn.ts";
  import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbPage,
    BreadcrumbSeparator,
  } from "#lib/components/ui/breadcrumb/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { ANDROID_HELD_HEADER_CONTROL } from "#lib/components/ui/button/looks.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import { isPointer, usesCommandKey } from "#lib/page/platform.ts";
  import { UNDER_ANDROID_READER_BAR } from "#lib/page/top-bar.ts";
  import { m } from "#lib/paraglide/messages.js";

  import ComingSoon from "#lib/reader/ComingSoon.svelte";

  import {
    edgeToEdgeBars,
    READER_CAPSULE,
    READER_GLASS,
    readerBackLook,
    readerButton,
    readerCommandButton,
    readerIconSize,
  } from "./reader-bar.ts";
  import { onPlainClick } from "./reader-origin.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import ReaderBackArrow from "./ReaderBackArrow.svelte";
  import ReaderCommandLabel from "./ReaderCommandLabel.svelte";
  import ReaderBookLine from "./ReaderBookLine.svelte";
  import ReaderIcon from "./ReaderIcon.svelte";
  import { jumpTriggerLook, type PageStage } from "./jump-trigger-look.ts";
  import {
    WINDOWS_BACK_KEYS,
    WINDOWS_BAR,
    WINDOWS_OPEN_FILL,
    WINDOWS_SEPARATOR,
  } from "./windows-reader-bar.ts";

  let {
    seriesHref,
    backHref,
    backLabel,
    isBackToSeries,
    onBack,
    goesBackToSeries = false,
    isInLibrary,
    platform,
    seriesTitle,
    bookTitle,
    pageNumber,
    pageCount,
    showsPageCount = true,
    quickSettings,
    more,
    isSettingsOpen,
    areShortcutsOpen,
    onShortcuts,
    bookmark,
    onBookmark,
    isProgressLocked = false,
    isJumpOpen,
    onJump,
    onSettings,
    onFullScreen,
  }: {
    seriesHref: ResolvedPathname;
    backHref: ResolvedPathname;
    backLabel: string;
    isBackToSeries: boolean;
    onBack: () => void;
    /** Whether going back lands on the series, so the link naming it goes back too. */
    goesBackToSeries?: boolean;
    isInLibrary: boolean;
    platform: Platform;
    seriesTitle: string;
    bookTitle: string;
    pageNumber: number;
    pageCount: number;
    showsPageCount?: boolean;
    quickSettings: Snippet | undefined;
    more: Snippet;
    isSettingsOpen: boolean;
    areShortcutsOpen: boolean;
    onShortcuts: () => void;
    bookmark: {
      readonly label: string;
      readonly isPressed: boolean;
      readonly isPending?: boolean;
      readonly endSettle?: (() => void) | undefined;
    } | null;
    onBookmark: () => void;
    isProgressLocked?: boolean;
    isJumpOpen: boolean;
    onJump: ((event: MouseEvent) => void) | undefined;
    onSettings: (event: MouseEvent) => void;
    onFullScreen: () => void;
  } = $props();

  const JUMP_ICON_SIZE = 12;

  function finishBookmarkSettle(event: AnimationEvent): void {
    if (event.animationName === "bookmark-settle") {
      bookmark?.endSettle?.();
    }
  }

  const cancelsBookmarkSettle: Attachment<HTMLButtonElement> = (button) =>
    on(button, "animationcancel", finishBookmarkSettle);

  const chrome = getReaderChrome();
  const isOnPhone = $derived(chrome.isOnPhone);
  const floats = $derived(chrome.floats);
  const jumpLook = $derived(jumpTriggerLook(platform, chrome.width));
  const commandButton = $derived(readerCommandButton(platform, chrome.width));
  const iconSize = $derived(readerIconSize(platform));
  const isWindows = $derived(chrome.isCommandBar);
  let pageStage = $state<PageStage>("full");
  const fullPage = $derived(
    m.reader_page_after_book({
      page: m.reader_page_of({ page: pageNumber, count: pageCount }),
    }),
  );
  const shortPage = $derived(
    m.reader_page_after_book({
      page: m.reader_page_of_short({ page: pageNumber, count: pageCount }),
    }),
  );
  const jumpLabel = $derived(
    showsPageCount
      ? m.reader_jump_from_series_book({
          series: seriesTitle,
          title: bookTitle,
          page: pageStage === "short" ? shortPage : fullPage,
        })
      : m.reader_jump_from_series_title({
          series: seriesTitle,
          title: bookTitle,
        }),
  );
</script>

<div
  data-reader-bar={isWindows ? "top" : undefined}
  class={floats
    ? "relative isolate flex items-center gap-sm before:pointer-events-none before:absolute before:-inset-s-reader-bar-start before:-inset-e-reader-bar-end before:-inset-bs-reader-bar-top before:-inset-be-reader-scrim-fade before:z-behind before:reader-top-scrim before:backdrop-blur-ios"
    : isWindows
      ? WINDOWS_BAR
      : cn(
          "flex items-center",
          chrome.spans
            ? [
                edgeToEdgeBars(chrome.hasSolidBars),
                "box-content gap-sm ps-reader-span-start pe-reader-span-end pbs-safe-top min-block-native-top-bar",
              ]
            : [
                READER_GLASS,
                "gap-2xs p-icon-gap min-block-reader-top expanded:gap-xs expanded:px-sm expanded:py-none expanded:min-block-reader-top-wide",
              ],
        )}
>
  <Tooltip
    label={backLabel}
    {...isOnPhone && platform === "android" ? UNDER_ANDROID_READER_BAR : {}}
    keys={isPointer(platform)
      ? [
          m.reader_key_esc(),
          usesCommandKey(platform)
            ? m.reader_key_back_mac()
            : m.reader_key_back(),
        ]
      : []}
  >
    {#snippet child({ props })}
      <a
        {...mergeProps(props, {
          onclick: (event: MouseEvent) => {
            event.preventDefault();
            onBack();
          },
        })}
        href={backHref}
        aria-label={backLabel}
        aria-keyshortcuts={isWindows ? WINDOWS_BACK_KEYS : undefined}
        class={cn(
          chrome.spans
            ? [
                readerButton(platform, chrome.width),
                "mx-xs text-foreground",
                platform === "android" && ANDROID_HELD_HEADER_CONTROL,
              ]
            : readerBackLook(platform, chrome.width),
          floats && "bg-native-reader-bar-fill text-native-on-top-bar",
          !isOnPhone &&
            "gap-2xs ios:max-inline-reader-back-named ios:max-expanded:shrink ios:max-expanded:ps-xs ios:max-expanded:pe-sm ios:max-expanded:inline-auto ios:max-expanded:min-inline-reader-dense",
        )}
      >
        <ReaderBackArrow {platform} {isOnPhone} />
        {#if !isOnPhone && isInLibrary && isBackToSeries}
          <span
            class="hidden truncate text-small text-accent max-inline-reader-crumb-book ios:max-expanded:inline"
          >
            {seriesTitle}
          </span>
        {/if}
      </a>
    {/snippet}
  </Tooltip>
  {#if !isInLibrary}
    <div
      class={cn(
        "flex flex-1 flex-col items-center justify-center text-center min-inline-none",
        floats ? "text-native-on-top-bar" : "text-foreground",
      )}
    >
      <span class="truncate text-small font-semibold max-inline-full">
        {bookTitle}
      </span>
      {#if showsPageCount}
        <span
          class="truncate text-caption font-medium text-muted max-inline-full"
        >
          {m.reader_page_of({ page: pageNumber, count: pageCount })}
        </span>
      {/if}
    </div>
  {:else if floats || chrome.spans}
    <button
      type="button"
      aria-label={jumpLabel}
      aria-haspopup="dialog"
      aria-expanded={isJumpOpen}
      aria-keyshortcuts="G"
      data-pane={chrome.isOnAndroidTablet ? "jump" : undefined}
      class={jumpLook.button}
      onclick={onJump}
    >
      <span class={jumpLook.series}>
        {seriesTitle}
      </span>
      <ReaderBookLine
        {bookTitle}
        {fullPage}
        {shortPage}
        {showsPageCount}
        look={jumpLook}
        bind:stage={pageStage}
      />
    </button>
  {:else}
    <div
      class="relative isolate flex flex-1 flex-col justify-center px-xs min-block-touch-target min-inline-none expanded:hidden"
    >
      <span
        class="pointer-events-none truncate text-small font-semibold ios:hidden"
      >
        {seriesTitle}
      </span>
      <span class="pointer-events-none truncate text-caption text-muted">
        {showsPageCount
          ? m.reader_book_at_page({
              title: bookTitle,
              page: pageNumber,
              count: pageCount,
            })
          : bookTitle}
        <ChevronDown
          size={JUMP_ICON_SIZE}
          aria-hidden="true"
          class="inline align-middle"
        />
      </span>
      <button
        type="button"
        aria-label={m.reader_jump_to_book()}
        aria-haspopup="dialog"
        aria-expanded={isJumpOpen}
        aria-keyshortcuts="G"
        data-pane={isWindows ? "jump" : undefined}
        class="absolute inset-none z-behind rounded-shadcn-control transition-control hover:bg-hover active:bg-pressed"
        onclick={onJump}
      ></button>
    </div>
  {/if}
  {#if !isInLibrary && !chrome.isOnAndroidTablet}
    <div
      class="hidden flex-1 text-small text-muted min-inline-none expanded:block"
    >
      <span class="block truncate py-xs">{bookTitle}</span>
    </div>
  {:else if !chrome.isOnAndroidTablet}
    <Breadcrumb
      aria-label={m.reader_breadcrumb()}
      class="hidden flex-1 text-small min-inline-none expanded:block"
    >
      <BreadcrumbItem class="min-inline-none">
        <a
          href={seriesHref}
          onclick={goesBackToSeries ? onPlainClick(onBack) : undefined}
          class="-my-xs block truncate py-xs text-muted transition-control max-inline-reader-crumb-series hover:text-foreground"
        >
          {seriesTitle}
        </a>
      </BreadcrumbItem>
      <BreadcrumbSeparator class="text-muted" />
      <BreadcrumbItem class="min-inline-none">
        <BreadcrumbPage class="min-inline-none">
          <Tooltip
            label={m.reader_jump_to_book()}
            keys={["G"]}
            type="button"
            aria-label={m.reader_jump_from_book({ title: bookTitle })}
            aria-expanded={isJumpOpen}
            aria-keyshortcuts="G"
            data-pane={isWindows ? "jump" : undefined}
            onclick={onJump}
          >
            {#snippet child({ props })}
              <button
                {...props}
                class={cn(
                  "flex items-center gap-2xs rounded-shadcn-control px-xs text-foreground transition-control max-inline-full min-block-compact-button min-inline-none hover:bg-hover active:bg-pressed",
                  isJumpOpen && "bg-hover",
                )}
              >
                <span class="truncate max-inline-reader-crumb-book">
                  {bookTitle}
                </span>
                <ChevronDown
                  size={JUMP_ICON_SIZE}
                  aria-hidden="true"
                  class="shrink-0"
                />
              </button>
            {/snippet}
          </Tooltip>
        </BreadcrumbPage>
      </BreadcrumbItem>
    </Breadcrumb>
  {/if}
  {#if quickSettings !== undefined && !chrome.isOnAndroidTablet}
    <div
      role="group"
      aria-label={m.reader_quick_settings()}
      class={isWindows
        ? "hidden shrink-0 items-center gap-2xs large:flex"
        : "hidden shrink-0 items-stretch rounded-shadcn-control shadow-raised large:flex"}
    >
      {@render quickSettings()}
    </div>
  {/if}
  {#if !chrome.isOnAndroidTablet}
    <span
      aria-hidden="true"
      class={isWindows
        ? WINDOWS_SEPARATOR
        : "mx-xs hidden shrink-0 border-s border-border block-lg large:block"}
    ></span>
  {/if}
  <div
    role={floats ? "group" : undefined}
    aria-label={floats ? m.reader_actions() : undefined}
    class={floats ? READER_CAPSULE : "contents"}
  >
    <Tooltip
      label={m.reader_keyboard_shortcuts()}
      keys={isWindows ? ["?"] : []}
      type="button"
      aria-label={m.reader_keyboard_shortcuts()}
      aria-keyshortcuts="?"
      aria-expanded={areShortcutsOpen}
      onclick={onShortcuts}
    >
      {#snippet child({ props })}
        <Button
          {...props}
          look="icon"
          class={cn(
            commandButton,
            chrome.isOnAndroidTablet ? "hidden" : "max-expanded:hidden",
            areShortcutsOpen && !isWindows && "bg-hover",
            isWindows && WINDOWS_OPEN_FILL,
          )}
        >
          <Keyboard size={iconSize} aria-hidden="true" />
          <ReaderCommandLabel label={m.reader_command_shortcuts()} />
        </Button>
      {/snippet}
    </Tooltip>
    {#if isProgressLocked && chrome.isOnAndroidTablet}
      <span
        role="img"
        aria-label={m.reader_progress_locked()}
        class="flex shrink-0 items-center justify-center text-accent block-native-target inline-native-target"
      >
        <Icon name="lock" />
      </span>
    {/if}
    {#if bookmark === null}
      <ComingSoon
        label={m.reader_bookmark()}
        class={cn(
          commandButton,
          "text-muted",
          !isWindows && "hover:bg-transparent",
        )}
      >
        <ReaderIcon
          name="bookmark"
          fallback={Bookmark}
          isKit={isOnPhone}
          size={iconSize}
        />
        <ReaderCommandLabel label={m.reader_command_bookmark()} />
      </ComingSoon>
    {:else}
      <Tooltip
        label={bookmark.label}
        type="button"
        aria-label={bookmark.label}
        aria-pressed={bookmark.isPressed}
        aria-disabled={bookmark.isPending || undefined}
        onclick={onBookmark}
      >
        {#snippet child({ props })}
          <Button
            {...props}
            look="icon"
            onanimationend={finishBookmarkSettle}
            {@attach cancelsBookmarkSettle}
            class={cn(
              commandButton,
              bookmark.isPressed && !isOnPhone && !isWindows && "bg-hover",
              bookmark.isPressed && chrome.spans && "text-accent",
            )}
          >
            <ReaderIcon
              name={bookmark.isPressed ? "bookmark-filled" : "bookmark"}
              fallback={Bookmark}
              isKit={isOnPhone}
              size={iconSize}
              isFilled={bookmark.isPressed}
              class={bookmark.endSettle !== undefined
                ? "motion-reader:animate-bookmark-settle android:max-medium:motion-reader:bookmark-settle-grown"
                : ""}
            />
            <ReaderCommandLabel label={m.reader_command_bookmark()} />
          </Button>
        {/snippet}
      </Tooltip>
    {/if}
    <Tooltip
      label={m.reader_settings()}
      type="button"
      aria-label={m.reader_settings()}
      aria-expanded={isSettingsOpen}
      data-pane="settings"
      onclick={onSettings}
    >
      {#snippet child({ props })}
        <Button
          {...props}
          look="icon"
          class={cn(
            commandButton,
            isSettingsOpen && !isOnPhone && !isWindows && "bg-hover",
            isWindows && WINDOWS_OPEN_FILL,
          )}
        >
          <ReaderIcon
            name="sliders-horizontal"
            fallback={SlidersHorizontal}
            isKit={isOnPhone}
            size={iconSize}
          />
          <ReaderCommandLabel label={m.reader_command_settings()} />
        </Button>
      {/snippet}
    </Tooltip>
    <Tooltip
      label={m.reader_full_screen()}
      keys={isWindows ? ["F"] : []}
      type="button"
      aria-label={m.reader_full_screen()}
      aria-keyshortcuts={isWindows ? "F" : undefined}
      onclick={onFullScreen}
    >
      {#snippet child({ props })}
        <Button
          {...props}
          look="icon"
          class={cn(
            commandButton,
            "hidden expanded:flex ios:hidden android:hidden",
          )}
        >
          <Maximize size={iconSize} aria-hidden="true" />
          <ReaderCommandLabel label={m.reader_full_screen()} />
        </Button>
      {/snippet}
    </Tooltip>
    {@render more()}
  </div>
</div>
