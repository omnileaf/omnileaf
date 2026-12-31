<script lang="ts">
  import { Sun } from "@lucide/svelte";
  import { Dialog, Popover } from "bits-ui";

  import {
    DrawerContent,
    SheetHeader,
  } from "#lib/components/ui/drawer/index.ts";
  import { PopoverContent } from "#lib/components/ui/popover/index.ts";
  import { cn } from "#lib/components/cn.ts";
  import { takeBackWithinScreen } from "#lib/navigation/back-within-screen.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { IPHONE_LIGHT_CARD } from "./iphone-sheet-look.ts";
  import LightSliders from "./LightSliders.svelte";
  import { quickSettingLook } from "./quick-setting.ts";
  import { readerPopupLook } from "./reader-popup-look.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import QuickSettingIcon from "./QuickSettingIcon.svelte";
  import type { ReaderLight } from "./reader-settings.svelte.ts";

  let {
    light,
    onChange,
    onOpenChange,
  }: {
    light: ReaderLight;
    onChange: (light: ReaderLight) => void;
    onOpenChange: (isOpen: boolean) => void;
  } = $props();

  let button: HTMLButtonElement | undefined = $state();
  let isOpen = $state(false);
  const titleId = $props.id();
  const chrome = getReaderChrome();
  const look = $derived(quickSettingLook(chrome.platform, chrome.width));
  const isIos = $derived(chrome.platform === "ios");
  const opensSheet = $derived(chrome.floats && chrome.isOnPhone);
  const popup = $derived(readerPopupLook(chrome.platform, chrome.width));

  function open(isNowOpen: boolean): void {
    isOpen = isNowOpen;
    onOpenChange(isNowOpen);
  }

  function close(): void {
    open(false);
  }

  $effect(() => {
    if (!isOpen) {
      return;
    }
    return takeBackWithinScreen(close);
  });
</script>

<button
  bind:this={button}
  type="button"
  aria-pressed={light.isOn}
  aria-haspopup="dialog"
  aria-expanded={isOpen}
  class={cn(look.button, look.toggle, light.isOn && look.on)}
  onclick={() => {
    const isOn = !light.isOn;
    onChange({ ...light, isOn });
    open(isOn);
  }}
>
  <QuickSettingIcon
    name="sun"
    fallback={Sun}
    {look}
    isFilled={look.fillsWhenOn && light.isOn}
  />
  <span class={look.toggleLabel}>{m.reader_light()}</span>
</button>
{#if opensSheet}
  <Dialog.Root
    open={isOpen}
    onOpenChange={(isNowOpen: boolean) => {
      if (!isNowOpen) {
        close();
      }
    }}
  >
    <DrawerContent
      to="main"
      height="medium"
      backdrop="clear"
      ground={isIos ? "grouped" : "plain"}
      onDismiss={close}
    >
      <SheetHeader
        title={m.reader_light_title()}
        doneLabel={m.reader_settings_done()}
        onDone={close}
      />
      <div class="overflow-y-auto px-sheet-inline pbs-md pbe-sheet-bottom">
        {#if isIos}
          <div data-light-card class={IPHONE_LIGHT_CARD}>
            <LightSliders {light} layout="atRowEnd" {onChange} />
          </div>
        {:else}
          <LightSliders {light} {onChange} />
        {/if}
      </div>
    </DrawerContent>
  </Dialog.Root>
{:else}
  <Popover.Root
    open={isOpen}
    onOpenChange={(isNowOpen: boolean) => {
      if (!isNowOpen) {
        close();
      }
    }}
  >
    <PopoverContent
      to="main"
      customAnchor={button}
      sideOffset={popup.openerGap}
      collisionPadding={popup.screenEdgeGap}
      aria-labelledby={titleId}
      class={popup.panel}
    >
      <p id={titleId} class={popup.panelTitle}>
        {m.reader_light_title()}
      </p>
      <LightSliders {light} layout={popup.sliders} {onChange} />
    </PopoverContent>
  </Popover.Root>
{/if}
