<script lang="ts">
  import { ChevronRight, ImageOff, RefreshCw } from "@lucide/svelte";
  import { untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";

  import { keepsRound } from "#lib/components/ui/button/round-button.ts";
  import {
    EmptyDescription,
    EmptyMedia,
    EmptyTitle,
  } from "#lib/components/ui/empty/index.ts";
  import { readsToastRooms } from "#lib/notices/toast-room.ts";
  import { lookWidth } from "#lib/page/look-width.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { pageProblemLook } from "./page-problem-look.ts";
  import { type PageSurface, SURFACE_THEMES } from "./page-surface.ts";
  import PageLoading from "./PageLoading.svelte";
  import ReaderIcon from "./ReaderIcon.svelte";

  let {
    failedPage,
    retryingPage,
    slowPage,
    isLate,
    surface,
    bookTitle,
    areBarsShown = false,
    onTryAgain,
    onNextPage,
    onFocusLeft,
  }: {
    failedPage: number | undefined;
    retryingPage: number | undefined;
    slowPage: number | undefined;
    isLate: boolean;
    surface: PageSurface;
    bookTitle: string;
    areBarsShown?: boolean;
    onTryAgain: (page: number) => void;
    onNextPage: () => void;
    onFocusLeft: () => void;
  } = $props();

  const id = $props.id();
  const isFailed = $derived(failedPage !== undefined);
  const actionsPage = $derived(failedPage ?? retryingPage);
  const isRetrying = $derived(!isFailed && retryingPage !== undefined);
  const loadingPage = $derived(isRetrying ? retryingPage : slowPage);
  const saysSomething = $derived(isFailed || loadingPage !== undefined);
  let actions: HTMLElement | undefined;
  let isFocusLeavingWithActions = false;

  const holdsActions: Attachment<HTMLElement> = (element) => {
    actions = element;
    return () => {
      actions = undefined;
    };
  };

  $effect.pre(() => {
    if (actionsPage === undefined) {
      untrack(() => {
        isFocusLeavingWithActions =
          actions?.contains(document.activeElement) === true;
      });
    }
  });

  $effect(() => {
    if (actionsPage === undefined && isFocusLeavingWithActions) {
      isFocusLeavingWithActions = false;
      untrack(onFocusLeft);
    }
  });
  const width = lookWidth();
  const look = $derived(pageProblemLook(currentPlatform(), width.current));
  const textScale = new TextScale();
  const isLargeBetweenBars = $derived(areBarsShown && textScale.isLarge);
  let wordsRoom = $state(0);
  let wordsHeight = $state(0);
  const isScrolling = $derived(
    look.scrollsWords && wordsHeight > wordsRoom && wordsRoom > 0,
  );

  /** Words that take a finger to scroll leave a tap to the page under them. */
  const passesTapsToZoneUnder: Attachment<HTMLElement> = (element) =>
    on(element, "click", (event) => {
      document
        .elementsFromPoint(event.clientX, event.clientY)
        .find((under) => under.matches("[data-tap-zones] > button"))
        ?.dispatchEvent(new MouseEvent("click", event));
    });
</script>

<svelte:element
  this={actionsPage === undefined ? "div" : "section"}
  aria-labelledby={isFailed ? `${id}-problem` : undefined}
  data-theme={SURFACE_THEMES[surface]}
  class={[
    "pointer-events-none absolute inset-none flex flex-col items-center justify-center gap-lg",
    areBarsShown ? look.sectionBetweenBars : look.section,
  ]}
  {@attach readsToastRooms}
>
  <div
    role="status"
    bind:clientHeight={wordsRoom}
    class={[
      saysSomething && look.room,
      isScrolling && "pointer-events-auto touch-pan-y",
    ]}
    {@attach isScrolling && passesTapsToZoneUnder}
  >
    <div bind:offsetHeight={wordsHeight} class={look.words}>
      {#if failedPage !== undefined}
        <EmptyMedia class={areBarsShown ? look.mediaBetweenBars : look.media}>
          <ReaderIcon
            name="image-off"
            fallback={ImageOff}
            isKit={look.hasKitIcons}
            size={look.iconSize}
            kitSize={look.iconSize}
          />
        </EmptyMedia>
        <EmptyTitle
          id="{id}-problem"
          class={[look.title, textScale.isLarge && look.titleInLargeText]}
        >
          {m.reader_page_failed()}
        </EmptyTitle>
        <EmptyDescription class={look.body}>
          {isLate
            ? m.reader_page_late_body()
            : m.reader_page_failed_body({
                page: failedPage + 1,
                title: bookTitle,
              })}
        </EmptyDescription>
      {:else if loadingPage !== undefined}
        <PageLoading
          label={m.reader_page_loading({ page: loadingPage + 1 })}
          {surface}
          class={areBarsShown ? look.loadingBetweenBars : ""}
        />
      {/if}
    </div>
  </div>
  {#if actionsPage !== undefined}
    {const failed = $derived(actionsPage)}
    <div
      {@attach holdsActions}
      class={[
        "pointer-events-auto",
        look.actions,
        isLargeBetweenBars && look.actionsInLargeText,
      ]}
    >
      <button
        {@attach keepsRound}
        type="button"
        aria-disabled={isRetrying ? "true" : undefined}
        class={look.tryAgain}
        onclick={() => {
          if (!isRetrying) {
            onTryAgain(failed);
          }
        }}
      >
        <ReaderIcon
          name="refresh-cw"
          fallback={RefreshCw}
          isKit={look.hasKitIcons}
          size={look.buttonIconSize}
          kitSize={look.buttonIconSize}
        />
        {m.reader_try_again()}
      </button>
      <button
        {@attach keepsRound}
        type="button"
        class={look.nextPage}
        onclick={onNextPage}
      >
        {m.reader_next_page()}
        <ReaderIcon
          name="chevron-right"
          fallback={ChevronRight}
          isKit={look.hasKitIcons}
          size={look.buttonIconSize}
          kitSize={look.buttonIconSize}
          class="rtl:-scale-x-100"
        />
      </button>
    </div>
  {/if}
</svelte:element>
