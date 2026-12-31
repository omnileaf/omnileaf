<script lang="ts">
  import { SlidersHorizontal } from "@lucide/svelte";
  import { Dialog } from "bits-ui";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { DrawerContent, SheetBar } from "#lib/components/ui/drawer/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type { LibraryView } from "#lib/ipc/bindings.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { type DeviceWord, ThisDevice } from "#lib/page/this-device.svelte.ts";
  import { commandBarLook } from "#lib/page/command-bar-look.ts";
  import { m } from "#lib/paraglide/messages.js";

  import AndroidBarButton from "./AndroidBarButton.svelte";
  import { AndroidPhone } from "./android-phone.svelte.ts";
  import { ANDROID_FILTER_SHEET } from "./filter-sheet-look";
  import { groupLook } from "./group-look";
  import OptionsPopover from "./OptionsPopover.svelte";
  import ViewChoices from "./ViewChoices.svelte";
  import { viewPanelLook } from "./view-panel";

  const ICON_SIZE = 16;

  let {
    view,
    coversDrawn,
    mostThatFit,
    hasCategories,
    onChoose,
    isOpen = $bindable(false),
    button = $bindable(null),
    showsButton = true,
    returnFocusTo = null,
  }: {
    view: LibraryView;
    coversDrawn: number | undefined;
    mostThatFit: number | undefined;
    hasCategories: boolean;
    onChoose: (view: LibraryView) => void;
    isOpen?: boolean;
    button?: HTMLElement | null;
    showsButton?: boolean;
    returnFocusTo?: HTMLElement | null;
  } = $props();

  const SHEET_CLASS = {
    androidPhone: "max-block-below-large-sheet-top",
    ios: "",
    other: "inset-bs-sheet-top block-auto",
  } as const;
  const KEPT_ON = {
    phone: m.library_view_kept_phone,
    tablet: m.library_view_kept_tablet,
    computer: m.library_view_kept_computer,
  } satisfies Record<DeviceWord, () => string>;
  const platform = currentPlatform();
  const isIos = platform === "ios";
  const device = new ThisDevice();
  const width = new WindowWidth();
  const isWide = $derived(width.current !== "compact");
  const androidPhone = new AndroidPhone();
  const isAndroidPhone = $derived(androidPhone.isOn);
  const bar = commandBarLook(platform);
  const isMac = platform === "macos";
  const panel = viewPanelLook(platform);
  const sheetClass = $derived.by(() => {
    if (isAndroidPhone) {
      return SHEET_CLASS.androidPhone;
    }
    return isIos ? SHEET_CLASS.ios : SHEET_CLASS.other;
  });
  const opener = $derived(showsButton ? button : returnFocusTo);

  function open(): void {
    isOpen = true;
  }

  function close(): void {
    isOpen = false;
  }

  let sheetBody: HTMLDivElement | undefined = $state();
  let leastContent = $state(0);

  $effect.pre(() => {
    if (isOpen) {
      fitContent();
    }
  });

  function fitContent(): void {
    leastContent = 0;
  }

  function chooseInSheet(chosen: LibraryView): void {
    leastContent =
      isAndroidPhone && sheetBody !== undefined && sheetBody.scrollTop > 0
        ? sheetBody.scrollTop + sheetBody.clientHeight
        : 0;
    onChoose(chosen);
  }

  function focusButton(event: Event): void {
    event.preventDefault();
    opener?.focus({ preventScroll: true });
  }
</script>

<svelte:window onresize={fitContent} />

{#if showsButton}
  <Tooltip
    bind:ref={button}
    label={m.library_view_options()}
    type="button"
    aria-haspopup="dialog"
    aria-expanded={isOpen}
    aria-label={m.library_view_options()}
    onclick={open}
  >
    {#snippet child({ props })}
      {#if platform === "android"}
        <AndroidBarButton
          icon="sliders-horizontal"
          words={m.library_view()}
          {isOpen}
          buttonProps={props}
        />
      {:else}
        <Button
          {...props}
          {...isMac
            ? {
                variant: "secondary",
                size: "large",
                iconOnly: true,
                label: m.library_view_options(),
              }
            : { look: bar?.look ?? "header-control" }}
          class={isMac
            ? "rounded-native-button"
            : bar === undefined
              ? [
                  "block-native-target inline-native-target medium:block-touch-target medium:inline-touch-target large:px-header-control-inline large:inline-auto!",
                  isOpen
                    ? "large:bg-accent-soft"
                    : "hover:tint-hover active:tint-pressed",
                ]
              : undefined}
        >
          <SlidersHorizontal
            size={ICON_SIZE}
            aria-hidden="true"
            class={bar?.icon ?? "large:block-lg large:inline-lg"}
          />
          {#if !isMac}
            <span class={bar?.label ?? "hidden large:inline"}>
              {m.library_view()}
            </span>
          {/if}
        </Button>
      {/if}
    {/snippet}
  </Tooltip>
{/if}

{#if isWide}
  <OptionsPopover bind:isOpen {opener} title={m.library_view_options()} {panel}>
    <ViewChoices
      {view}
      {coversDrawn}
      {mostThatFit}
      {hasCategories}
      {onChoose}
      look={panel.groups}
    />
  </OptionsPopover>
{:else}
  <Dialog.Root bind:open={isOpen}>
    <DrawerContent
      class={sheetClass}
      height={isIos ? "large" : "fit"}
      ground={isIos ? "grouped" : "plain"}
      keepsHeight={isAndroidPhone}
      onDismiss={close}
      onCloseAutoFocus={focusButton}
    >
      {#if isIos}
        <SheetBar
          title={m.library_view_options()}
          closeLabel={m.library_close()}
          onClose={close}
        />
      {:else if isAndroidPhone}
        <div class={ANDROID_FILTER_SHEET.header}>
          <DialogTitle class={ANDROID_FILTER_SHEET.title}>
            {m.library_view_options()}
          </DialogTitle>
        </div>
        <Dialog.Description
          class="{ROW_SUBTITLE_TYPE} ps-lg pe-lg pbe-sm text-muted"
        >
          {KEPT_ON[device.word]()}
        </Dialog.Description>
      {:else}
        <div class="flex items-center gap-md px-sheet-inline pbs-sheet-gap">
          <span
            aria-hidden="true"
            class="flex shrink-0 items-center justify-center rounded-full bg-chip block-reader-dense inline-reader-dense"
          >
            <SlidersHorizontal size={ICON_SIZE} />
          </span>
          <div class="flex flex-1 flex-col">
            <DialogTitle class="text-title font-bold">
              {m.library_view_options()}
            </DialogTitle>
            <Dialog.Description class="text-small text-muted">
              {KEPT_ON[device.word]()}
            </Dialog.Description>
          </div>
          <Button
            type="button"
            look="quiet"
            class="rounded-control px-xs text-body min-block-touch-target"
            onclick={close}
          >
            {m.library_view_done()}
          </Button>
        </div>
      {/if}
      <div
        bind:this={sheetBody}
        class={isAndroidPhone
          ? "relative flex flex-col overflow-auto pbe-native-sheet-foot-bottom min-block-none"
          : [
              "flex flex-col overflow-auto pbs-sheet-gap pbe-sheet-bottom min-block-none",
              isIos ? "gap-xl" : "px-sheet-inline",
            ]}
      >
        <ViewChoices
          {view}
          {coversDrawn}
          {mostThatFit}
          {hasCategories}
          onChoose={chooseInSheet}
          look={groupLook(isIos)}
        />
        <NoticeRoom />
        {#if leastContent > 0}
          <span
            aria-hidden="true"
            class="pointer-events-none absolute inset-none"
            style:block-size={`${String(leastContent)}px`}
          ></span>
        {/if}
      </div>
    </DrawerContent>
  </Dialog.Root>
{/if}
