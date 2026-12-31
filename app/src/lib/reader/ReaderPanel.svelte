<script lang="ts">
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";
  import { Clock, Play } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import type { BookPage, SeriesNeighbour } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";
  import type { BookKindName } from "#lib/series-sections/book-number-words.ts";

  import BookStepLink from "#lib/reader/BookStepLink.svelte";
  import NearbyPages from "#lib/reader/NearbyPages.svelte";
  import PageSlider from "#lib/reader/PageSlider.svelte";
  import type { ReadingDirection } from "#lib/reader/reading-direction.svelte.ts";

  import {
    edgeToEdgeBars,
    READER_CAPSULE,
    READER_GLASS,
    readerButton,
    readerIconSize,
  } from "./reader-bar.ts";
  import { quickSettingLook } from "./quick-setting.ts";
  import { readerPanelLook } from "./reader-panel-look.ts";
  import { timeLeftWords } from "./time-left.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import ReaderIcon from "./ReaderIcon.svelte";
  import { restingCountLook } from "./resting-count-look.ts";
  import {
    type Spread,
    spreadAt,
    spreadPosition,
    widestSpreadPosition,
  } from "./spreads.ts";
  import {
    WINDOWS_BOTTOM_BAR,
    WINDOWS_MUTED_INK,
  } from "./windows-reader-bar.ts";

  let {
    pages,
    shown,
    spread,
    spreads,
    previous,
    next,
    direction,
    quickSettings,
    secondsLeft,
    timeLeftIn,
    isBlank,
    showsPreviews,
    showsPageCount = true,
    isShown,
    hidesSlider,
    returnToPage,
    onPlay,
    onSeek,
    onSliderHeld,
  }: {
    pages: readonly BookPage[];
    shown: number;
    spread: Spread;
    spreads: readonly Spread[];
    previous: SeriesNeighbour | null;
    next: SeriesNeighbour | null;
    direction: ReadingDirection;
    quickSettings: Snippet | undefined;
    secondsLeft: number | undefined;
    timeLeftIn: BookKindName;
    isBlank: boolean;
    showsPreviews: boolean;
    showsPageCount?: boolean;
    isShown: boolean;
    hidesSlider: boolean;
    returnToPage?: Snippet;
    onPlay: (() => void) | undefined;
    onSeek: (index: number) => void;
    onSliderHeld: (isHeld: boolean) => void;
  } = $props();

  const count = $derived(pages.length);
  const widestPosition = $derived(widestSpreadPosition(spreads, count));
  const chrome = getReaderChrome();
  const floats = $derived(chrome.floats);
  const leadsWithTimeLeft = $derived(floats && hidesSlider);
  const floatingName = $derived(
    hidesSlider ? m.series_section_chapters() : m.reader_pages_title(),
  );
  const quickLook = $derived(quickSettingLook(chrome.platform, chrome.width));
  const panelLook = $derived(readerPanelLook(chrome.platform, chrome.width));
  const naming = $derived.by(() => {
    if (!panelLook.isNamed) {
      return {};
    }
    return hidesSlider
      ? { role: "toolbar", "aria-label": m.series_section_chapters() }
      : { role: "group", "aria-label": m.reader_bars() };
  });
  let isDragged = $state(false);
  let aimed = $state<number | undefined>();
  const landing = $derived(aimed ?? shown);
  const landingSpread = $derived(
    aimed === undefined
      ? spread
      : (spreads[spreadAt(spreads, aimed)] ?? [aimed]),
  );
  let isSliderFocused = $state(false);
  let isHovered = $state(false);
  let staysUp = $state(false);
  const isPreviewing = $derived(
    showsPreviews && (isDragged || isSliderFocused || isHovered || staysUp),
  );
  const showsTimeLeft = $derived(
    secondsLeft !== undefined &&
      (panelLook.keepsTimeLeftOverPreviews || !isPreviewing),
  );

  const tracksMouse: Attachment<HTMLElement> = (element) => {
    const stopEntering = on(element, "pointerenter", (event) => {
      isHovered = event.pointerType === "mouse";
    });
    const stopLeaving = on(element, "pointerleave", () => {
      isHovered = false;
    });
    return () => {
      stopEntering();
      stopLeaving();
    };
  };

  $effect(() => {
    if (!isShown) {
      staysUp = false;
      isHovered = false;
    }
  });
</script>

{#snippet nearbyPages()}
  <NearbyPages
    {pages}
    shown={landing}
    {isBlank}
    isReversed={direction === "rightToLeft"}
    isSliderHeld={isDragged}
    onPick={onSeek}
  />
{/snippet}

{#snippet timeLeft()}
  {#if showsTimeLeft && secondsLeft !== undefined}
    <p
      data-reader-time-left
      class={cn(
        "flex items-center justify-center gap-xs",
        panelLook.timeLeft,
        chrome.isCommandBar ? WINDOWS_MUTED_INK : panelLook.timeInk,
        floats && [READER_CAPSULE, "px-md py-2xs"],
      )}
    >
      <Clock size={panelLook.timeIconSize} aria-hidden="true" />
      {timeLeftWords(secondsLeft, timeLeftIn)}
    </p>
  {/if}
{/snippet}

{#snippet bar()}
  <div
    {...naming}
    data-reader-bar={chrome.isCommandBar ? "bottom" : undefined}
    class={floats
      ? cn(
          "flex flex-col items-center gap-sm",
          isShown && "*:pointer-events-auto",
        )
      : chrome.isCommandBar
        ? WINDOWS_BOTTOM_BAR
        : cn(
            "flex flex-col",
            panelLook.rowGap,
            chrome.isOnAndroidTablet
              ? [
                  edgeToEdgeBars(chrome.hasSolidBars),
                  "relative flex-1 basis-reader-toolbar-least rounded-reader-toolbar px-md py-sm max-inline-reader-toolbar",
                ]
              : chrome.spans
                ? [
                    edgeToEdgeBars(chrome.hasSolidBars),
                    "ps-reader-side-start pe-reader-side-end pbs-sm pbe-native-reader-bar-end",
                  ]
                : [
                    READER_GLASS,
                    "p-sm expanded:justify-center expanded:min-block-reader-top-wide large:py-none",
                  ],
          )}
    {@attach tracksMouse}
  >
    {#if isPreviewing && floats}
      <div
        class={cn(
          READER_CAPSULE,
          "flex-col items-stretch self-stretch rounded-reader-glass",
        )}
      >
        <NearbyPages
          {pages}
          shown={landing}
          {isBlank}
          isReversed={direction === "rightToLeft"}
          isSliderHeld={isDragged}
          onPick={onSeek}
        />
      </div>
    {:else if isPreviewing}
      {#if chrome.isOnAndroidTablet}
        <div
          class={[
            edgeToEdgeBars(chrome.hasSolidBars),
            "absolute inset-x-none inset-be-full mbe-sm rounded-reader-toolbar",
          ]}
        >
          {@render nearbyPages()}
        </div>
      {:else}
        {@render nearbyPages()}
      {/if}
    {/if}
    {#if quickSettings !== undefined}
      <div
        role="group"
        aria-label={m.reader_quick_settings()}
        class={quickLook.group}
      >
        {@render quickSettings()}
      </div>
    {/if}
    {#if leadsWithTimeLeft}
      {@render timeLeft()}
    {/if}
    <div
      role={floats ? "group" : undefined}
      aria-label={floats ? floatingName : undefined}
      dir="ltr"
      class={cn(
        !showsPageCount && "relative",
        floats
          ? cn(
              READER_CAPSULE,
              "px-2xs",
              hidesSlider ? "gap-sm" : "gap-2xs self-stretch",
            )
          : cn(
              "flex items-center gap-xs expanded:gap-sm",
              chrome.isOnPhone && "gap-sm",
              hidesSlider && "justify-center",
            ),
      )}
    >
      <BookStepLink step="previous" neighbour={previous} />
      {#if onPlay !== undefined}
        <button
          type="button"
          aria-label={m.reader_start_auto_scroll()}
          class={readerButton(chrome.platform, chrome.width)}
          onclick={onPlay}
        >
          <ReaderIcon
            name="play"
            fallback={Play}
            isKit={chrome.hasKitIcons}
            size={readerIconSize(chrome.platform)}
          />
        </button>
      {/if}
      {#if !hidesSlider}
        {#if showsPageCount}
          <span
            class="grid shrink-0 text-center text-small font-medium whitespace-nowrap tabular-nums min-inline-reader-count expanded:min-inline-reader-count-wide android:max-medium:text-native-row-subtitle"
          >
            <span class="invisible col-start-1 row-start-1" aria-hidden="true">
              {widestPosition}
            </span>
            <span class="col-start-1 row-start-1" data-reader-count>
              {spreadPosition(landingSpread, count)}
            </span>
          </span>
        {:else if aimed !== undefined}
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-x-none inset-be-full z-1 mbe-xs flex justify-center"
          >
            <span
              data-reader-scrub-count
              class={restingCountLook(chrome.platform, chrome.width, "pages")
                .pill}
            >
              {spreadPosition(landingSpread, count)}
            </span>
          </div>
        {/if}
        <PageSlider
          {shown}
          {count}
          {direction}
          {onSeek}
          onAim={(index: number | undefined) => {
            aimed = index;
          }}
          onDrag={(dragged: boolean) => {
            isDragged = dragged;
            staysUp ||= dragged;
            onSliderHeld(dragged);
          }}
          onFocusChange={(isFocused: boolean) => {
            isSliderFocused = isFocused;
          }}
        />
      {/if}
      <BookStepLink step="next" neighbour={next} />
    </div>
    {#if !leadsWithTimeLeft}
      {@render timeLeft()}
    {/if}
    {#if !chrome.isOnAndroidTablet}
      {@render returnToPage?.()}
    {/if}
  </div>
{/snippet}

{#if chrome.isOnAndroidTablet}
  <div
    class={[
      "flex flex-wrap-reverse items-center justify-center gap-md",
      isShown && "*:pointer-events-auto",
    ]}
  >
    {@render bar()}
    {@render returnToPage?.()}
  </div>
{:else}
  {@render bar()}
{/if}
