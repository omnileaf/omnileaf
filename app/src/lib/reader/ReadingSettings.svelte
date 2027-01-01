<script lang="ts">
  import { Clock, SlidersHorizontal, X } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
  import { onMount, tick } from "svelte";
  import { on } from "svelte/events";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { DrawerContent } from "#lib/components/ui/drawer/index.ts";
  import {
    SHEET_DRAG_ZONE_CLASS,
    GROUPED_SHEET_GROUND,
    sheetDragZone,
  } from "#lib/components/ui/drawer/sheet.ts";
  import { Tabs } from "#lib/components/ui/tabs/index.ts";
  import {
    getNotices,
    NOTICE_WINDOW_MS,
    type Notice,
  } from "#lib/notices/notices.ts";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import ToastCard, { TOAST_ICON_SIZE } from "#lib/notices/ToastCard.svelte";
  import { sideOf, TabArrival } from "#lib/library/tab-arrival.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { endsOnBack } from "#lib/page/ends-on-back.svelte.ts";
  import { showsFieldOverKeyboard } from "#lib/page/keyboard-inset.ts";
  import { drawForWidth } from "#lib/page/look-width.ts";
  import { m } from "#lib/paraglide/messages.js";
  import type { Snippet } from "svelte";

  import type { ReaderOrientation } from "./reader-orientation.svelte.ts";

  import {
    IPAD_SIDE_PANEL,
    READER_FULL_HEIGHT_SIDE_PANEL,
    READER_GLASS,
    READER_ICON_SIZE,
    READER_SIDE_PANEL,
    readerButton,
    readerIconSize,
  } from "./reader-bar.ts";
  import type { ProgressLock } from "./progress-lock.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import type { ReaderSettings } from "./reader-settings.svelte.ts";
  import ReadingSettingsContent from "./ReadingSettingsContent.svelte";
  import {
    FIRST_TAB,
    READING_SETTINGS_TABS,
    type ReadingSettingsTab,
  } from "./reading-settings-tabs.ts";
  import ReadingSettingsTabList from "./ReadingSettingsTabList.svelte";
  import type { SeriesReadingDirection } from "./reading-direction.svelte.ts";
  import {
    closesPaneOnEscape,
    holdsFocusFor,
    returnsFocusFrom,
  } from "./pane-focus.ts";
  import {
    readingSettingsSheetLook,
    type ReadingSettingsTabsLook,
  } from "./reading-settings-look.ts";
  import { SessionTimer } from "./session-timer.svelte.ts";
  import { WINDOWS_FLYOUT } from "./windows-reader-bar.ts";

  let {
    orientation,
    isOpen,
    takesFocus = false,
    focusWithoutTrigger = () => undefined,
    onRotate,
    settings,
    reading,
    seriesTitle,
    canUseMyPace,
    progressLock,
    onClose,
    onReaderHeight,
    onReturnToPage,
    bookmarks,
  }: {
    orientation?: ReaderOrientation | undefined;
    isOpen: boolean;
    takesFocus?: boolean;
    focusWithoutTrigger?: () => void;
    onRotate?: (() => void) | undefined;
    settings: ReaderSettings;
    reading: SeriesReadingDirection;
    seriesTitle: string;
    canUseMyPace: boolean;
    progressLock?: ProgressLock | undefined;
    onClose: () => void;
    onReaderHeight?: ((height: number) => void) | undefined;
    onReturnToPage?: (() => void) | undefined;
    bookmarks?: Snippet | undefined;
  } = $props();

  let tab = $state<ReadingSettingsTab>(FIRST_TAB);
  $effect.pre(() => {
    if (isOpen) {
      tab = FIRST_TAB;
    }
  });
  $effect.pre(() => {
    if (bookmarks === undefined && tab === "notes") {
      tab = FIRST_TAB;
    }
  });
  const tabs = $derived(
    READING_SETTINGS_TABS.filter(
      (name) => name !== "notes" || bookmarks !== undefined,
    ),
  );

  let isTabPressed = $state(false);
  let scroller = $state<HTMLElement>();

  const motion = new AndroidMotion("reader", new WindowWidth());
  const arrival = new TabArrival();

  function showTab(chosen: string): void {
    const next = tabs.find((name) => name === chosen);
    if (next !== undefined && next !== tab) {
      const side = sideOf(tabs, tab, next);
      tab = next;
      scroller?.scrollTo({ top: 0, behavior: "instant" });
      if (scroller !== undefined && side !== undefined) {
        arrival.play(scroller, side, motion.allowed);
      }
    }
  }

  const bookmarksPane = $derived(
    bookmarks === undefined
      ? undefined
      : {
          content: bookmarks,
          isShown: tab === "notes",
          toggle: () => {
            tab = tab === "notes" ? FIRST_TAB : "notes";
          },
        },
  );

  const titleId = $props.id();
  const chrome = getReaderChrome();
  drawForWidth(chrome.settingsLookWidth);
  const isAside = $derived(!chrome.usesSettingsDrawer);
  const sheet = $derived(
    readingSettingsSheetLook(chrome.platform, chrome.settingsWidth),
  );
  const sidePanel = $derived(
    chrome.isOnIpad
      ? IPAD_SIDE_PANEL
      : chrome.hasFullHeightSidePanel
        ? READER_FULL_HEIGHT_SIDE_PANEL
        : READER_SIDE_PANEL,
  );
  const layout = $derived(
    sheet.tabs !== undefined ? "tabs" : isAside ? "aside" : "list",
  );
  endsOnBack(
    () => isOpen && isAside,
    () => {
      onClose();
    },
  );

  $effect(() => {
    if (isOpen) {
      orientation?.refresh();
    }
  });

  let wasAside = false;
  let isTransferringOrientationFocus = false;

  $effect.pre(() => {
    const isInTabs = layout === "tabs";
    const movesToAside = isAside && !wasAside;
    wasAside = isAside;
    const panel = isAside ? "aside" : '[role="dialog"]';
    const focused = document.activeElement?.closest(
      "[data-reader-orientation]",
    );
    isTransferringOrientationFocus = false;
    if (!isOpen) {
      return;
    }
    if (focused === null || focused === undefined) {
      if (movesToAside) {
        requestAnimationFrame(returnFocusAfterResize);
      }
      return;
    }
    isTransferringOrientationFocus = true;
    if (isInTabs) {
      tab = "controls";
    }

    void tick().then(() => {
      if (focused.isConnected) {
        return;
      }
      const current = document.querySelector(
        `${panel} [data-reader-settings="${titleId}"] [data-reader-orientation]`,
      );
      current
        ?.querySelector<HTMLElement>(
          '[role="radio"][aria-checked="true"], [role="combobox"], [role="status"][tabindex="-1"]',
        )
        ?.focus({ preventScroll: true });
    });
  });

  function returnFocusAfterResize(): void {
    if (isOpen && isAside) {
      onReturnToPage?.();
    }
  }

  const notices = getNotices();
  let reminder: Notice | undefined;
  let showsAndroidReminder = $state(false);
  let reminderLapse: ReturnType<typeof setTimeout> | undefined;
  const timer = new SessionTimer(
    { monotonic: () => performance.now(), wall: () => Date.now() },
    showReminder,
  );

  function showReminder(): void {
    if (chrome.platform === "android") {
      clearAndroidReminder();
      showsAndroidReminder = true;
      reminderLapse = setTimeout(clearAndroidReminder, NOTICE_WINDOW_MS);
      return;
    }
    withdrawReminder();
    reminder = {
      tone: "plain",
      icon: Clock,
      title: m.reader_session_finished(),
    };
    notices.show(reminder);
  }

  function clearAndroidReminder(): void {
    clearTimeout(reminderLapse);
    reminderLapse = undefined;
    showsAndroidReminder = false;
  }

  function withdrawReminder(): void {
    if (reminder !== undefined) {
      notices.withdraw(reminder);
      reminder = undefined;
    }
  }

  onMount(() => {
    const stopWatching = on(document, "visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        timer.suspend();
      } else {
        timer.resume();
      }
    });
    return () => {
      stopWatching();
      timer.reset();
      clearAndroidReminder();
      withdrawReminder();
    };
  });

  function returnFocus(event: Event): void {
    const isMovingToAside = isOpen && isAside;
    if (isMovingToAside && isTransferringOrientationFocus) {
      event.preventDefault();
      return;
    }
    if (chrome.isOnPhone && onReturnToPage !== undefined) {
      event.preventDefault();
      onReturnToPage();
    }
  }

  let paneHeight = $state(0);

  $effect(() => {
    if (isOpen && chrome.hasCompactCommandBar) {
      onReaderHeight?.(paneHeight);
    }
  });
</script>

<svelte:window
  onresize={() => {
    orientation?.refresh();
  }}
/>

{#snippet content(shownTab?: ReadingSettingsTab)}
  <ReadingSettingsContent
    tab={shownTab}
    {orientation}
    {settings}
    {bookmarksPane}
    {reading}
    {seriesTitle}
    {onRotate}
    {canUseMyPace}
    {timer}
    {progressLock}
  />
{/snippet}

{#snippet heading()}
  {#if sheet.phone === undefined}
    <span
      class="flex items-center justify-center rounded-shadcn-control bg-chip block-reader-dense inline-reader-dense"
    >
      <SlidersHorizontal size={READER_ICON_SIZE} aria-hidden="true" />
    </span>
  {/if}
  {#if isAside}
    <h2 id={titleId} class={sheet.title}>{m.reader_settings()}</h2>
  {:else}
    <DialogTitle class={sheet.title}>
      {m.reader_settings()}
    </DialogTitle>
  {/if}
  {#if sheet.phone === "android"}
    <Button
      type="button"
      look="icon"
      iconOnly
      label={m.reader_settings_close()}
      class="shrink-0 touch-auto min-block-native-target min-inline-native-target"
      onclick={onClose}
    >
      <X size={20} aria-hidden="true" />
    </Button>
  {:else}
    <Button
      type="button"
      look={sheet.phone === "ios" ? "quiet" : "bar-icon"}
      class={sheet.phone === "ios"
        ? "touch-auto justify-self-end rounded-full px-sm text-body min-block-native-target min-inline-native-target"
        : "px-md font-medium min-block-touch-target"}
      onclick={onClose}
    >
      {m.reader_settings_done()}
    </Button>
  {/if}
{/snippet}

{#snippet list(shownTab?: ReadingSettingsTab)}
  <div
    bind:this={scroller}
    data-reader-settings={titleId}
    {@attach showsFieldOverKeyboard}
    class={[
      "overflow-y-auto pbe-sheet-bottom keyboard-shown:scroll-py-xs",
      sheet.list,
      sheet.body,
      sheet.inset,
    ]}
  >
    {@render content(shownTab)}
    <NoticeRoom />
  </div>
{/snippet}

{#snippet tabbed(look: ReadingSettingsTabsLook)}
  <Tabs
    bind:value={() => tab, showTab}
    activationMode={isTabPressed ? "manual" : "automatic"}
    class="flex flex-1 flex-col min-block-none"
  >
    <div
      {...isAside ? {} : sheetDragZone}
      class={["shrink-0", !isAside && SHEET_DRAG_ZONE_CLASS, sheet.top]}
    >
      <div
        class={[
          sheet.header,
          chrome.hasFullHeightSidePanel && "keyboard-shown:hidden",
        ]}
      >
        {@render heading()}
      </div>
      <ReadingSettingsTabList
        {tabs}
        chosen={tab}
        {look}
        onPress={(isPressed: boolean) => {
          isTabPressed = isPressed;
        }}
      />
    </div>
    {@render list(tab)}
  </Tabs>
{/snippet}

{#if isAside && sheet.tabs !== undefined}
  {#if isOpen}
    <aside
      aria-labelledby={titleId}
      {@attach returnsFocusFrom("settings", () => ({
        takesFocus,
        isTriggerAway: chrome.hasFullHeightSidePanel,
        focusWithoutTrigger,
      }))}
      {@attach closesPaneOnEscape("settings", onClose)}
      data-ground={sheet.ground === "grouped" ? "grouped" : undefined}
      class={sidePanel}
    >
      {@render tabbed(sheet.tabs)}
    </aside>
  {/if}
{:else if isAside}
  {#if isOpen}
    <aside
      bind:offsetHeight={paneHeight}
      {@attach chrome.isCommandBar ? holdsFocusFor("settings") : undefined}
      aria-labelledby={titleId}
      {@attach closesPaneOnEscape("settings", onClose)}
      class={cn(
        chrome.isCommandBar ? WINDOWS_FLYOUT : READER_GLASS,
        "absolute inset-e-reader-edge me-safe-end flex flex-col",
        chrome.hasCompactCommandBar
          ? "inset-s-reader-edge inset-be-none block-reader-compact-settings"
          : "inset-bs-reader-settings-top inset-be-reader-edge inline-reader-settings android:inset-bs-reader-settings-top-wide android:keyboard-shown:inset-bs-safe-top",
      )}
    >
      <div
        class="flex items-center gap-sm border-be border-border px-lg min-block-reader-top-wide"
      >
        <SlidersHorizontal
          size={readerIconSize(chrome.platform)}
          aria-hidden="true"
        />
        <h2 id={titleId} class="flex-1 text-body font-semibold">
          {m.reader_settings()}
        </h2>
        <Button
          type="button"
          look="icon"
          iconOnly
          label={m.reader_settings_close()}
          class={readerButton(chrome.platform, chrome.width)}
          onclick={onClose}
        >
          <X size={readerIconSize(chrome.platform)} aria-hidden="true" />
        </Button>
      </div>
      <div
        data-reader-settings={titleId}
        {@attach showsFieldOverKeyboard}
        class="flex-1 scroll-py-xs overflow-y-auto p-lg"
      >
        {@render content()}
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
      ground={sheet.ground ?? "plain"}
      backdrop={sheet.backdrop}
      onDismiss={onClose}
      readerStops={chrome.isOnPhone || undefined}
      readerHandle={sheet.handle}
      readerListMinimum={sheet.listMinimum}
      reportsGenericHeight
      {onReaderHeight}
      onCloseAutoFocus={returnFocus}
      class={[
        sheet.height,
        sheet.surface,
        chrome.isOnIpad && [
          "max-block-reader-settings-drawer",
          GROUPED_SHEET_GROUND,
        ],
      ]}
    >
      {#if sheet.tabs === undefined}
        <div {...sheetDragZone} class={sheet.header}>
          {@render heading()}
        </div>
        {@render list()}
      {:else}
        {@render tabbed(sheet.tabs)}
      {/if}
    </DrawerContent>
  </Dialog.Root>
{/if}

{#if chrome.platform === "android"}
  <div
    role="status"
    class="pointer-events-none fixed inset-x-md inset-bs-below-pinned-bar z-notice mx-auto max-inline-toast"
  >
    {#if showsAndroidReminder}
      <ToastCard
        tone="plain"
        title={m.reader_session_finished()}
        isDismissable={false}
        onDismiss={clearAndroidReminder}
      >
        {#snippet icon()}
          <Clock size={TOAST_ICON_SIZE} class="text-android-inverse-primary" />
        {/snippet}
      </ToastCard>
    {/if}
  </div>
{/if}
