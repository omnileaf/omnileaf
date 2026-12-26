<script lang="ts">
  import { Dialog } from "bits-ui";

  import { DrawerContent, SheetBar } from "#lib/components/ui/drawer/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import type { Platform } from "#lib/ipc/bindings.ts";

  import type { Notices } from "./notices";
  import { marksActionRow } from "./toast-room";
  import Toasts from "./Toasts.svelte";

  const MENU_ITEMS = ["Newest first", "Oldest first", "Title"];

  const FULL_PX = 600;

  let {
    notices,
    platform,
    isMenuOpen = false,
    isOpen = true,
    isFull = false,
    onDismiss,
  }: {
    notices: Notices;
    platform: Platform;
    isMenuOpen?: boolean;
    isOpen?: boolean;
    isFull?: boolean;
    onDismiss: () => void;
  } = $props();
</script>

{#snippet menu()}
  <DropdownMenu open={isMenuOpen}>
    <DropdownMenuTrigger>Order</DropdownMenuTrigger>
    <DropdownMenuContent aria-label="Order">
      {#each MENU_ITEMS as item (item)}
        <DropdownMenuItem>{item}</DropdownMenuItem>
      {/each}
    </DropdownMenuContent>
  </DropdownMenu>
{/snippet}

<div class="fixed inset-x-none inset-be-none z-notice">
  <Toasts {notices} {platform} theme="light" />
</div>
<Dialog.Root open={isOpen}>
  <DrawerContent {onDismiss} height="large" aria-label="Sample sheet">
    {#if platform === "ios"}
      <SheetBar
        title="Sample sheet"
        closeLabel="Close"
        actionLabel="Done"
        isActionPrimary
        onClose={onDismiss}
      />
      {@render menu()}
    {/if}
    <div class="flex-1">
      <p class="text-title">Sample content above the notice</p>
      {#if isFull}
        <button type="button" class="block" style:block-size="{FULL_PX}px">
          Sample row
        </button>
      {/if}
    </div>
    {#if platform === "android"}
      {#if isMenuOpen}
        {@render menu()}
      {/if}
      <div {@attach marksActionRow}>
        <button type="button">Done</button>
      </div>
    {/if}
  </DrawerContent>
</Dialog.Root>
