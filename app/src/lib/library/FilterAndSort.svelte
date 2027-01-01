<script lang="ts">
  import { ListFilter, X } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
  import { MediaQuery } from "svelte/reactivity";

  import { IconCount } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { alertLook } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { SheetBar } from "#lib/components/ui/drawer/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type {
    LibraryFilterChoices,
    LibraryListing,
  } from "#lib/ipc/bindings.ts";
  import { commandBarLook } from "#lib/page/command-bar-look.ts";
  import HeaderBadge from "#lib/page/HeaderBadge.svelte";
  import { TABLET_QUERY, WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { marksActionRow } from "#lib/notices/toast-room.ts";
  import type { NameOf } from "#lib/screenshot-mode/stand-ins.ts";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import {
    ANDROID_FILTER_SHEET,
    ANDROID_SIDE_SHEET,
  } from "./filter-sheet-look";
  import FilterChoices from "./FilterChoices.svelte";
  import { GROUPED_GROUP_LOOK } from "./group-look";
  import {
    ADULT_LISTED,
    type AdultSeen,
    filtersOn,
    NEW_LIBRARY_LISTING,
  } from "./library-listing";
  import OptionsPopover from "./OptionsPopover.svelte";
  import { type SheetScrollRules, scrollRulesOf } from "./sheet-scroll-rules";
  import { viewPanelLook } from "./view-panel";

  const ICON_SIZE = 16;
  const CLOSE_ICON_SIZE = 18;

  let {
    listing,
    choices,
    adultSeen = ADULT_LISTED,
    tagName,
    matching,
    docks,
    panelId,
    isOpen = $bindable(false),
    button = $bindable(null),
    onChoose,
    onOpen,
    showsButton = true,
    returnFocusTo = null,
  }: {
    listing: LibraryListing;
    choices: LibraryFilterChoices;
    adultSeen?: AdultSeen;
    tagName: NameOf;
    matching: number | undefined;
    docks: boolean;
    panelId: string;
    isOpen?: boolean;
    button?: HTMLElement | null;
    onChoose: (listing: LibraryListing) => void;
    onOpen: () => void;
    showsButton?: boolean;
    returnFocusTo?: HTMLElement | null;
  } = $props();

  const titleId = $props.id();
  const showLabel = $derived(
    matching === undefined
      ? m.library_view_done()
      : m.library_show_series({ count: matching }),
  );
  const platform = currentPlatform();
  const width = new WindowWidth();
  const isIos = platform === "ios";
  const isTablet = new MediaQuery(TABLET_QUERY);
  const opensAsPopover = $derived(isIos && isTablet.current);
  const panel = viewPanelLook(platform);
  const opener = $derived(showsButton ? button : returnFocusTo);
  const isMac = platform === "macos";
  const isAndroid = platform === "android";
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  let scrollRules = $state<SheetScrollRules>({ above: false, below: false });
  const bar = commandBarLook(platform);
  const filtersCount = $derived(
    filtersOn(listing.filter, choices.tagAliases, adultSeen),
  );
  const numbers = $derived(new Intl.NumberFormat(getLocale()));
  const buttonLabel = $derived(
    filtersCount === 0
      ? m.library_filter_and_sort()
      : m.library_filter_and_sort_filtered({ count: filtersCount }),
  );

  function toggle(): void {
    if (docks && isOpen) {
      isOpen = false;
      return;
    }
    isOpen = true;
    onOpen();
  }

  function close(): void {
    isOpen = false;
  }

  function reset(): void {
    onChoose(NEW_LIBRARY_LISTING);
  }

  function followsScroll(body: HTMLElement): () => void {
    const follow = () => {
      scrollRules = scrollRulesOf(body);
    };
    const observer = new ResizeObserver(follow);
    observer.observe(body);
    for (const child of body.children) {
      observer.observe(child);
    }
    body.addEventListener("scroll", follow, { passive: true });
    follow();
    return () => {
      observer.disconnect();
      body.removeEventListener("scroll", follow);
    };
  }

  function focusButton(event: Event): void {
    event.preventDefault();
    opener?.focus({ preventScroll: true });
  }
</script>

{#if showsButton}
  <Tooltip
    bind:ref={button}
    label={buttonLabel}
    type="button"
    aria-haspopup={docks ? undefined : "dialog"}
    aria-controls={docks && isOpen ? panelId : undefined}
    aria-expanded={isOpen}
    aria-label={buttonLabel}
    onclick={toggle}
  >
    {#snippet child({ props })}
      <Button
        {...props}
        {...isMac
          ? {
              variant: "secondary",
              size: "large",
              iconOnly: true,
              label: buttonLabel,
            }
          : { look: bar?.look ?? "header-control" }}
        class={isMac
          ? [
              "rounded-native-button",
              filtersCount > 0 && "text-native-on-button-link",
            ]
          : bar === undefined
            ? [
                "relative block-native-target inline-native-target medium:block-touch-target medium:inline-touch-target large:ps-header-control-inline large:pe-md large:inline-auto!",
                isOpen
                  ? "large:bg-accent-soft"
                  : "hover:tint-hover active:tint-pressed",
              ]
            : undefined}
      >
        {#if isAndroid}
          <IconCount
            count={filtersCount > 0 ? numbers.format(filtersCount) : undefined}
            countClass={isAndroidPhone ? "" : "large:hidden"}
          >
            {#if isAndroidPhone}
              <Icon name="list-filter" />
            {:else}
              <span
                class="flex items-center justify-center block-xl inline-xl large:block-lg large:inline-lg"
              >
                <ListFilter
                  size={ICON_SIZE}
                  aria-hidden="true"
                  class="large:block-lg large:inline-lg"
                />
              </span>
            {/if}
          </IconCount>
        {:else}
          <ListFilter
            size={ICON_SIZE}
            aria-hidden="true"
            class={bar?.icon ?? "large:block-lg large:inline-lg"}
          />
        {/if}
        {#if !isMac}
          <span class={bar?.label ?? "hidden large:inline"}>
            {m.library_filter()}
          </span>
        {/if}
        {#if filtersCount > 0 && !isMac && !isAndroidPhone}
          {#if !isAndroid}
            <span
              aria-hidden="true"
              class={[
                "absolute inset-e-2xs inset-bs-2xs flex items-center justify-center rounded-full border-2 border-background bg-accent px-2xs text-caption font-bold text-on-accent min-inline-filter-badge",
                bar === undefined && "large:hidden",
              ]}
            >
              {numbers.format(filtersCount)}
            </span>
          {/if}
          {#if bar === undefined}
            <span
              aria-hidden="true"
              class="hidden rounded-full bg-accent px-icon-gap text-center text-caption font-bold text-on-accent min-inline-filter-badge large:inline"
            >
              {numbers.format(filtersCount)}
            </span>
          {/if}
        {/if}
      </Button>
    {/snippet}
  </Tooltip>
{/if}

{#if !docks && opensAsPopover}
  <OptionsPopover
    bind:isOpen
    {opener}
    title={m.library_filter_and_sort()}
    {panel}
  >
    {#snippet action()}
      <Button type="button" variant="plain" class="me-lg" onclick={reset}>
        {m.library_reset()}
      </Button>
    {/snippet}
    <FilterChoices
      {listing}
      {choices}
      {tagName}
      {onChoose}
      groups={panel.groups}
    />
    <p role="status" class="sr-only">
      {#if matching !== undefined}
        {m.library_series_match({ count: matching })}
      {/if}
    </p>
  </OptionsPopover>
{:else if !docks}
  <Dialog.Root bind:open={isOpen}>
    <ModalContent
      wideLook="sheet"
      wideClass={isAndroid ? ANDROID_SIDE_SHEET.panel : "inline-filter-panel"}
      wideOverlayClass={isAndroid ? alertLook(platform).scrim : undefined}
      phoneClass={isIos
        ? ""
        : isAndroidPhone
          ? "inset-bs-large-sheet-top block-auto"
          : "inset-bs-sheet-top block-auto"}
      phoneHeight={isIos ? "large" : "fit"}
      phoneGround={isIos ? "grouped" : "plain"}
      onDismiss={close}
      onCloseAutoFocus={focusButton}
    >
      {#snippet children(view)}
        {#if view === "wide" && isAndroid}
          <div
            class={[
              ANDROID_SIDE_SHEET.header,
              scrollRules.above && ANDROID_FILTER_SHEET.headRule,
            ]}
          >
            <DialogTitle class={ANDROID_SIDE_SHEET.title}>
              {m.library_filter_and_sort()}
            </DialogTitle>
            <Button type="button" variant="plain" onclick={reset}>
              {m.library_reset()}
            </Button>
            <Button
              type="button"
              variant="plain"
              iconOnly
              label={m.library_close()}
              class="text-muted"
              onclick={close}
            >
              <Icon name="x" />
            </Button>
          </div>
          <div {@attach followsScroll} class={ANDROID_SIDE_SHEET.body}>
            <FilterChoices
              isInSideSheet
              {listing}
              {choices}
              {tagName}
              {onChoose}
            />
          </div>
          <div
            class={[
              ANDROID_SIDE_SHEET.foot,
              scrollRules.below && ANDROID_FILTER_SHEET.rule,
            ]}
            {@attach marksActionRow}
          >
            <p role="status" class={ANDROID_SIDE_SHEET.count}>
              {#if matching !== undefined}
                {m.library_series_match({ count: matching })}
              {/if}
            </p>
          </div>
        {:else if view === "wide"}
          <div
            class="flex items-center gap-md ps-filter-panel-inline pe-lg pbs-filter-panel-top pbe-filter-panel-title-gap"
          >
            <HeaderBadge
              icon={ListFilter}
              look="header-accent"
              class="windows:hidden"
            />
            <DialogTitle class="flex-1 text-panel-title font-bold">
              {m.library_filter_and_sort()}
            </DialogTitle>
            <Button
              type="button"
              look="text"
              class="rounded-badge px-sm text-detail block-panel-button"
              onclick={reset}
            >
              {m.library_reset()}
            </Button>
            <Tooltip
              label={m.library_close()}
              aria-label={m.library_close()}
              onclick={close}
            >
              {#snippet child({ props })}
                <Button
                  {...props}
                  look="icon"
                  class="rounded-badge text-muted block-panel-button inline-panel-button"
                >
                  <X size={CLOSE_ICON_SIZE} aria-hidden="true" />
                </Button>
              {/snippet}
            </Tooltip>
          </div>
          <div
            class="flex flex-1 flex-col gap-filter-panel-gap overflow-y-auto px-filter-panel-inline pbs-xs pbe-md min-block-none"
          >
            <FilterChoices {listing} {choices} {tagName} {onChoose} />
          </div>
          <div
            class="flex items-center border-bs border-border px-filter-panel-inline pbs-md pbe-lg"
            {@attach marksActionRow}
          >
            <p role="status" class="flex-1 text-detail text-muted">
              {#if matching !== undefined}
                {m.library_series_match({ count: matching })}
              {/if}
            </p>
          </div>
        {:else}
          {#if isAndroidPhone}
            <div
              class={[
                ANDROID_FILTER_SHEET.header,
                scrollRules.above && ANDROID_FILTER_SHEET.headRule,
              ]}
            >
              <DialogTitle id={titleId} class={ANDROID_FILTER_SHEET.title}>
                {m.library_filter_and_sort()}
              </DialogTitle>
              <Button type="button" variant="plain" onclick={reset}>
                {m.library_reset()}
              </Button>
            </div>
          {:else if isIos}
            <SheetBar
              title={m.library_filter_and_sort()}
              closeLabel={m.library_close()}
              actionLabel={m.library_reset()}
              onClose={close}
              onAction={reset}
            />
          {:else}
            <div class="flex items-center gap-md px-sheet-inline pbs-md pbe-xs">
              <HeaderBadge icon={ListFilter} look="header-accent" />
              <DialogTitle id={titleId} class="flex-1 text-title font-bold">
                {m.library_filter_and_sort()}
              </DialogTitle>
              <Button
                type="button"
                look="text"
                class="px-xs text-body min-block-touch-target"
                onclick={reset}
              >
                {m.library_reset()}
              </Button>
            </div>
          {/if}
          <div
            {@attach followsScroll}
            data-sheet-body
            class={isAndroidPhone
              ? ANDROID_FILTER_SHEET.body
              : [
                  "flex flex-1 flex-col overflow-y-auto pbs-sm pbe-lg min-block-none",
                  isIos ? "gap-xl" : "px-sheet-inline",
                ]}
          >
            <FilterChoices
              {listing}
              {choices}
              {tagName}
              {onChoose}
              groups={isIos ? GROUPED_GROUP_LOOK : undefined}
            />
            <NoticeRoom />
          </div>
          <div
            class={isAndroidPhone
              ? [
                  ANDROID_FILTER_SHEET.foot,
                  scrollRules.below && ANDROID_FILTER_SHEET.rule,
                ]
              : isIos
                ? "px-lg pbs-sm pbe-sheet-bottom"
                : "border-bs border-border px-sheet-inline pbs-md pbe-sheet-bottom"}
            {@attach marksActionRow}
          >
            <p role="status" class="sr-only">
              {#if matching !== undefined}
                {m.library_series_match({ count: matching })}
              {/if}
            </p>
            {#if isIos || isAndroidPhone}
              <Button
                type="button"
                variant="primary"
                size="large"
                class="inline-full"
                onclick={close}
              >
                {showLabel}
              </Button>
            {:else}
              <Button
                type="button"
                look="filled"
                class="rounded-control text-body font-semibold inline-full min-block-touch-target"
                onclick={close}
              >
                {showLabel}
              </Button>
            {/if}
          </div>
        {/if}
      {/snippet}
    </ModalContent>
  </Dialog.Root>
{/if}
