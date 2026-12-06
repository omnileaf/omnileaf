<script lang="ts">
  import { Dialog } from "bits-ui";

  import { DrawerContent, SheetBar } from "#lib/components/ui/drawer/index.ts";
  import type { Platform } from "#lib/ipc/bindings.ts";

  import type { Notices } from "./notices";
  import { keepsToastsClear, SHEET_FOOT_TOAST_ROOM } from "./toast-room";
  import Toasts from "./Toasts.svelte";

  let {
    notices,
    platform,
    onDismiss,
  }: {
    notices: Notices;
    platform: Platform;
    onDismiss: () => void;
  } = $props();
</script>

<div class="fixed inset-x-none inset-be-none z-notice">
  <Toasts {notices} {platform} theme="light" />
</div>
<Dialog.Root open>
  <DrawerContent {onDismiss} height="large" aria-label="Sample sheet">
    {#if platform === "ios"}
      <SheetBar
        title="Sample sheet"
        closeLabel="Close"
        actionLabel="Done"
        isActionPrimary
        onClose={onDismiss}
      />
    {/if}
    <p class="flex-1">Sample content</p>
    {#if platform === "android"}
      <div {@attach keepsToastsClear(SHEET_FOOT_TOAST_ROOM, "bottom")}>
        <button type="button">Done</button>
      </div>
    {/if}
  </DrawerContent>
</Dialog.Root>
