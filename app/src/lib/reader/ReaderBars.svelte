<script lang="ts">
  import { bookKindName } from "#lib/series-sections/book-number-words.ts";
  import SharedTooltips from "#lib/components/ui/tooltip/SharedTooltips.svelte";
  import {
    keepsNoticesOffBar,
    keepsToastsBelowTopBar,
  } from "#lib/notices/toast-room.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { isPointer } from "#lib/page/platform.ts";
  import { libraryBookFileShower } from "#lib/page/show-file.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";

  import AutoScrollBar from "./AutoScrollBar.svelte";
  import { fasterSpeed, slowerSpeed } from "./auto-scroll.ts";
  import type { BarHeights, BarsReader } from "./bars-reader.svelte.ts";
  import DirectionMenu from "./DirectionMenu.svelte";
  import LayoutQuickSettings from "./LayoutQuickSettings.svelte";
  import LightQuickSetting from "./LightQuickSetting.svelte";
  import OpenedOutsideLibrary from "./OpenedOutsideLibrary.svelte";
  import { READER_FLOATING_BUTTON } from "./reader-bar.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import type {
    PageFit,
    PageLayout,
    ReaderLight,
  } from "./reader-settings.svelte.ts";
  import { leadsBackToSeries } from "./reader-way-back.ts";
  import ReaderBarShade from "./ReaderBarShade.svelte";
  import ReaderMore from "./ReaderMore.svelte";
  import ReaderPanel from "./ReaderPanel.svelte";
  import ReaderTopBar from "./ReaderTopBar.svelte";
  import ReturnToPageButton from "./ReturnToPageButton.svelte";
  import { getSmartFeatures } from "./smart-features.svelte.ts";
  import { spreadPosition } from "./spreads.ts";
  import StripScrubber from "./StripScrubber.svelte";
  import { makesToastRoom } from "./toast-room.ts";

  const {
    reader,
    heights,
  }: {
    reader: BarsReader;
    heights: BarHeights;
  } = $props();

  const chrome = getReaderChrome();
  const notices = getNotices();
  const smartFeatures = getSmartFeatures();
  const { platform } = chrome;
  const {
    book,
    named,
    seriesHref,
    wayBack,
    settings,
    place,
    pages,
    strip,
    autoScroll,
    bookmark,
    panels,
    menu,
    outsideLibrary,
  } = $derived(reader);
  const look = $derived(settings.look);
  const pageNumber = $derived(pages.shown + 1);
  const pageCount = $derived(book.pages.length);

  let more: { focusTrigger: () => void } | undefined = $state();
  let autoScrollBar: { focusReadout: () => void } | undefined = $state();

  export function focusMore(): void {
    more?.focusTrigger();
  }

  export function focusSpeed(): void {
    autoScrollBar?.focusReadout();
  }

  const hasEdgeSlider = $derived(strip.isShown && chrome.isOnPhone);
  /** The height a phone on its side needs, for each time its text is the usual size, before the quick settings leave the page room between the bars. */
  const QUICK_SETTINGS_LEAST_HEIGHT = 340;
  const textScale = new TextScale();
  const hasRoomForQuickSettings = $derived(
    platform !== "android" ||
      !chrome.isOnPhoneOnItsSide ||
      place.readerHeight === 0 ||
      place.readerHeight >= QUICK_SETTINGS_LEAST_HEIGHT * textScale.shown,
  );
  const barTiming = $derived(
    place.areShown
      ? "android:motion-reader:duration-effects"
      : "android:motion-reader:duration-fast-effects",
  );
  const bottomPlace = $derived.by(() => {
    if (chrome.isOnAndroidTablet) {
      return [
        "inset-s-reader-side-start inset-be-reader-toolbar-bottom",
        place.isBesidePanel
          ? "inset-e-reader-beside-panel"
          : "inset-e-reader-side-end",
      ];
    }
    const room = place.panelRoom && [
      place.panelRoom,
      "expanded:inset-s-reader-side-start",
    ];
    if (chrome.isCommandBar) {
      return ["inset-x-none inset-be-none", room];
    }
    if (chrome.isOnIpad) {
      return [
        "inset-x-reader-dock-side inset-be-reader-bar-bottom mx-auto max-inline-reader-dock",
        room,
      ];
    }
    return [
      "expanded:inset-x-reader-dock-side expanded:inset-be-lg expanded:mx-auto expanded:max-inline-reader-dock",
      chrome.spans
        ? "inset-x-none inset-be-none"
        : "inset-s-reader-bar-start inset-e-reader-bar-end inset-be-reader-bar-bottom",
      room,
    ];
  });
  const outsideNoticePlace = $derived(
    chrome.spans || chrome.isCommandBar
      ? [
          "inset-s-page-start",
          strip.isShown && chrome.spans
            ? "inset-e-reader-beside-scrubber"
            : "inset-e-page-end",
        ]
      : "inset-x-none",
  );

  /** Shows the controls for a focused control, holding them up only while it was focused from the keyboard, and never for the heading focused as the book opens. */
  function onControlFocus(event: FocusEvent): void {
    const { target } = event;
    if (!(target instanceof HTMLElement) || target.tabIndex < 0) {
      return;
    }
    if (target.matches(":focus-visible")) {
      reader.controls.focused();
    } else {
      reader.controls.show();
    }
  }

  const controlEvents = {
    onpointerenter: () => {
      reader.controls.pointerEntered();
    },
    onpointerleave: () => {
      reader.controls.pointerLeft();
    },
    onfocusin: onControlFocus,
    onfocusout: () => {
      reader.controls.blurred();
    },
  };
</script>

{#snippet returnToPage()}
  <ReturnToPageButton
    {pages}
    look={chrome.floats ? READER_FLOATING_BUTTON : undefined}
  />
{/snippet}

{#snippet quickSettings()}
  <DirectionMenu
    reading={reader.reading}
    seriesTitle={named.seriesTitle}
    onOpenChange={panels.holdControls}
  />
  <LayoutQuickSettings
    layout={look.layout}
    fit={look.fit}
    onOpenChange={panels.holdControls}
    onLayout={(layout: PageLayout) => {
      settings.change("layout", layout);
    }}
    onFit={(fit: PageFit) => {
      settings.change("fit", fit);
    }}
  />
  <LightQuickSetting
    light={look.light}
    onChange={(light: ReaderLight) => {
      settings.change("light", light);
    }}
    onOpenChange={panels.holdControls}
  />
{/snippet}

{#snippet moreActions()}
  <ReaderMore
    bind:this={more}
    title={named.title}
    seriesTitle={named.seriesTitle}
    {pageNumber}
    {pageCount}
    showsPageCount={look.showsPageCount}
    {platform}
    onPageJump={menu.jumpToPage}
    onGuidedPanels={menu.canChoosePageMode && menu.pageMode !== "guided"
      ? () => {
          menu.choosePageMode("guided");
        }
      : undefined}
    onSplitSpread={menu.canChoosePageMode && menu.pageMode !== "split"
      ? () => {
          menu.choosePageMode("split");
        }
      : undefined}
    onFullPage={menu.canChoosePageMode && menu.pageMode !== "full"
      ? menu.showFullPage
      : undefined}
    onSavePanel={menu.savePanel}
    onUseAsCover={menu.useAsCover}
    onMarkRead={menu.markRead}
    onStartOver={() => {
      pages.goTo(0);
    }}
    onShowFile={libraryBookFileShower(book, notices)}
    onShortcuts={chrome.isOnAndroidTablet || chrome.isOnIpad
      ? () => {
          reader.act("shortcuts");
        }
      : undefined}
    series={(chrome.isOnAndroidTablet || chrome.isOnIpad) && book.isInLibrary
      ? {
          href: seriesHref,
          goBack: leadsBackToSeries(wayBack)
            ? () => {
                reader.leave();
              }
            : undefined,
        }
      : undefined}
    onOpenChange={(open: boolean) => {
      panels.holdControls(open || panels.isPageJumpOpen);
    }}
  />
{/snippet}

{#if chrome.floats}
  <ReaderBarShade isShown={place.areShown} />
{/if}
<header
  bind:offsetHeight={heights.top}
  inert={settings.isTryingPreset || place.areAway}
  class={[
    "absolute transition-all motion-reader:duration-fade motion-reader:ease-out android:motion-reader:ease-effects",
    barTiming,
    chrome.isCommandBar
      ? "inset-x-none inset-bs-none"
      : chrome.spans
        ? "inset-x-none inset-bs-none"
        : chrome.isOnIpad
          ? "inset-s-reader-side-start inset-e-reader-side-end inset-bs-reader-bar-top"
          : "inset-s-reader-bar-start inset-e-reader-bar-end inset-bs-reader-bar-top expanded:inset-s-reader-side-start expanded:inset-e-reader-side-end expanded:inset-bs-md android:expanded:inset-bs-reader-bar-top-wide",
    pages.returnPage !== undefined && "landscape:z-10",
    outsideLibrary.isShown && strip.isShown && !panels.isAnyOpen && "z-10",
    platform === "android" &&
      (chrome.spans
        ? "reader-header-status-clip"
        : "reader-floating-header-status-clip"),
    !place.areShown &&
      "pointer-events-none opacity-0 android:reader-header-raised",
  ]}
  {...controlEvents}
  {@attach place.entrance.bar}
  {@attach place.hearsSwipes}
  {@attach keepsToastsBelowTopBar}
  {@attach keepsNoticesOffBar(place.areShown && !settings.isTryingPreset)}
>
  <SharedTooltips isShared={platform === "android" && chrome.isOnPhone}>
    <ReaderTopBar
      {seriesHref}
      backHref={wayBack.href}
      backLabel={wayBack.label}
      goesBackToSeries={leadsBackToSeries(wayBack)}
      onBack={() => {
        reader.leave();
      }}
      isInLibrary={book.isInLibrary}
      {platform}
      seriesTitle={named.seriesTitle}
      bookTitle={named.title}
      {pageNumber}
      {pageCount}
      showsPageCount={look.showsPageCount}
      quickSettings={strip.isChosen ? undefined : quickSettings}
      more={moreActions}
      isSettingsOpen={panels.areSettingsOpen}
      areShortcutsOpen={panels.areShortcutsOpen}
      bookmark={bookmark === null
        ? null
        : {
            label:
              pages.spread.length > 1
                ? m.reader_bookmark_pages()
                : m.reader_bookmark(),
            isPressed: bookmark.isOn,
            isPending: bookmark.isPending,
            endSettle: bookmark.endSettle,
          }}
      isProgressLocked={reader.isProgressLocked}
      isJumpOpen={panels.isJumpOpen}
      onJump={book.isInLibrary ? panels.jump : undefined}
      onBookmark={() => {
        bookmark?.toggle();
      }}
      onShortcuts={() => {
        reader.act("shortcuts");
      }}
      onSettings={panels.toggleSettings}
      onFullScreen={() => {
        reader.act("fullScreen");
      }}
    />
  </SharedTooltips>
  {#if outsideLibrary.isShown}
    <div
      class={[
        "absolute inset-bs-full mbs-md android:mbs-sm",
        outsideNoticePlace,
      ]}
      style:--reader-bars-height="{heights.top + heights.bottom}px"
    >
      <OpenedOutsideLibrary
        {platform}
        isAnnounced={outsideLibrary.isAnnounced}
        onAddFolder={platform === "android"
          ? outsideLibrary.addFolder
          : undefined}
      />
    </div>
  {/if}
</header>
{#if autoScroll.state !== "off" && !reader.controls.isShown && !panels.isPreviewingSettings}
  <AutoScrollBar
    bind:this={autoScrollBar}
    speed={autoScroll.speed}
    chapterProgress={strip.progress}
    isBesidePanel={place.isBesidePanel}
    isPaused={autoScroll.state === "paused"}
    isTouch={!isPointer(platform)}
    onToggle={autoScroll.toggle}
    onSlower={() => {
      settings.changeSpeed(slowerSpeed(settings.speed));
    }}
    onFaster={() => {
      settings.changeSpeed(fasterSpeed(settings.speed));
    }}
    onStop={autoScroll.stop}
    onReturnFocus={reader.focusPage}
    onSpeed={autoScroll.openSpeed}
  />
{/if}
{#if hasEdgeSlider}
  <div
    inert={settings.isTryingPreset || place.areAway}
    class={[
      "transition-opacity motion-reader:duration-fade motion-reader:ease-out android:motion-reader:ease-effects",
      barTiming,
      !place.areShown && "pointer-events-none opacity-0",
    ]}
    style:--reader-title-height="{heights.top}px"
    {...controlEvents}
    {@attach place.entrance.bar}
  >
    <StripScrubber
      progress={strip.progress}
      isBesidePanel={place.isBesidePanel}
      shown={pages.shown}
      count={pageCount}
      position={look.showsPageCount
        ? spreadPosition(pages.spread, pageCount)
        : undefined}
      onScrub={strip.scrubTo}
      onSeek={strip.seekTo}
      pageAlong={strip.pageAlong}
      onSliderHeld={pages.holdSlider}
    />
  </div>
{/if}
<div
  bind:clientHeight={heights.bottom}
  data-reader-bottom-bar
  class={[
    "absolute transition-all motion-reader:duration-fade motion-reader:ease-out android:motion-reader:ease-effects",
    barTiming,
    bottomPlace,
    (chrome.floats || chrome.isOnAndroidTablet) && "pointer-events-none",
    !place.areShown && "pointer-events-none opacity-0 android:translate-y-full",
  ]}
  inert={place.isPageCovered || settings.isTryingPreset || place.areAway}
  {...controlEvents}
  {@attach place.entrance.bar}
  {@attach place.hearsSwipes}
  {@attach makesToastRoom}
  {@attach keepsNoticesOffBar(
    place.areShown && !place.isPageCovered && !settings.isTryingPreset,
  )}
>
  <ReaderPanel
    pages={book.pages}
    shown={pages.shown}
    spread={pages.spread}
    spreads={pages.spreads}
    previous={named.previous}
    next={named.next}
    direction={reader.reading.direction}
    quickSettings={strip.isChosen ||
    chrome.isOnAndroidTablet ||
    !hasRoomForQuickSettings ||
    (panels.areSettingsOpen && chrome.settingsReplaceQuickOnes)
      ? undefined
      : quickSettings}
    isBlank={pages.areBlank}
    showsPreviews={smartFeatures.showsPagePreviews}
    showsPageCount={look.showsPageCount}
    isShown={place.areShown}
    hidesSlider={hasEdgeSlider}
    {returnToPage}
    onPlay={strip.isChosen ? autoScroll.start : undefined}
    secondsLeft={book.secondsPerPage === null || !smartFeatures.showsTimeLeft
      ? undefined
      : (pageCount - pages.shown) * book.secondsPerPage}
    timeLeftIn={bookKindName(book)}
    onSeek={pages.goTo}
    onSliderHeld={pages.holdSlider}
  />
</div>
