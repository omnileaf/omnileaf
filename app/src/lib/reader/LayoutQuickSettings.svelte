<script lang="ts">
  import { Columns2, MoveVertical } from "@lucide/svelte";
  import { DropdownMenu } from "bits-ui";

  import {
    DropdownMenuContent,
    DropdownMenuRadioItem,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { takeBackWithinScreen } from "#lib/navigation/back-within-screen.ts";

  import { cn } from "#lib/components/cn.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { pageFitChoices } from "./page-fit-choices.ts";
  import { quickSettingLook } from "./quick-setting.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import QuickSettingIcon from "./QuickSettingIcon.svelte";
  import { readerPopupLook } from "./reader-popup-look.ts";
  import {
    PAGE_FITS,
    type PageFit,
    type PageLayout,
  } from "./reader-settings.svelte.ts";

  let {
    layout,
    fit,
    onLayout,
    onFit,
    onOpenChange,
  }: {
    layout: PageLayout;
    fit: PageFit;
    onLayout: (layout: PageLayout) => void;
    onFit: (fit: PageFit) => void;
    onOpenChange: (isOpen: boolean) => void;
  } = $props();

  const isTwoUp = $derived(layout === "two");
  let isOpen = $state(false);
  const chrome = getReaderChrome();
  const look = $derived(quickSettingLook(chrome.platform, chrome.width));
  const popup = $derived(readerPopupLook(chrome.platform, chrome.width));
  const choices = $derived(pageFitChoices());

  $effect(() => {
    if (!isOpen) {
      return;
    }
    return takeBackWithinScreen(() => {
      isOpen = false;
      onOpenChange(false);
    });
  });

  function choose(value: string): void {
    const fit = PAGE_FITS.find((candidate) => candidate === value);
    if (fit !== undefined) {
      onFit(fit);
    }
  }
</script>

<button
  type="button"
  aria-pressed={isTwoUp}
  class={cn(look.button, look.toggle, isTwoUp && look.on)}
  onclick={() => {
    onLayout(isTwoUp ? "automatic" : "two");
  }}
>
  <QuickSettingIcon name="columns-2" fallback={Columns2} {look} />
  <span class={look.toggleLabel}>{m.reader_two_pages()}</span>
</button>
<DropdownMenu.Root bind:open={isOpen} {onOpenChange}>
  <DropdownMenu.Trigger
    class={cn(
      look.button,
      chrome.isOnIpad && look.toggle,
      "max-expanded:hidden",
      isOpen && popup.isPressedWhileOpen && look.open,
    )}
  >
    {#if chrome.isOnIpad}
      <QuickSettingIcon name="move-vertical" fallback={MoveVertical} {look} />
      <span class={look.toggleLabel}>{m.reader_fit()}</span>
    {:else}
      <MoveVertical size={look.iconSize} aria-hidden="true" class="shrink-0" />
      {m.reader_fit()}
    {/if}
  </DropdownMenu.Trigger>
  <DropdownMenuContent
    to="main"
    aria-label={m.reader_fit()}
    sideOffset={popup.openerGap}
    collisionPadding={popup.screenEdgeGap}
    class={popup.menu}
  >
    <DropdownMenu.RadioGroup value={fit} onValueChange={choose}>
      {#each choices as choice (choice.value)}
        <DropdownMenuRadioItem value={choice.value}>
          {choice.label}
        </DropdownMenuRadioItem>
      {/each}
    </DropdownMenu.RadioGroup>
  </DropdownMenuContent>
</DropdownMenu.Root>
