<script lang="ts">
  import { Dialog } from "bits-ui";

  import { DrawerContent } from "./index.ts";
  import type { SheetBackdrop, SheetHeight } from "./sheet.ts";

  let {
    class: className,
    height = "fit",
    backdrop = "dimmed",
    onDismiss = () => undefined,
    onOpenAutoFocus = () => undefined,
    action,
  }: {
    class?: string | undefined;
    height?: SheetHeight;
    backdrop?: SheetBackdrop;
    onDismiss?: () => void;
    onOpenAutoFocus?: (event: Event) => void;
    action?: string;
  } = $props();
</script>

<Dialog.Root open>
  <DrawerContent
    {onDismiss}
    aria-label="Volume 3"
    class={className}
    {height}
    {backdrop}
    {onOpenAutoFocus}
  >
    <p>Mark read</p>
    {#if action !== undefined}
      <button type="button">{action}</button>
    {/if}
  </DrawerContent>
</Dialog.Root>
