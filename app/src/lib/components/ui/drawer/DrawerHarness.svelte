<script lang="ts">
  import { Dialog } from "bits-ui";

  import { DrawerContent } from "./index.ts";
  import {
    sheetDragZone,
    type SheetBackdrop,
    type SheetHeight,
  } from "./sheet.ts";

  let {
    class: className,
    height = "fit",
    backdrop = "dimmed",
    open = true,
    readerStops,
    onReaderHeight,
    onDismiss = () => undefined,
    onOpenAutoFocus = () => undefined,
    action,
  }: {
    class?: string | undefined;
    height?: SheetHeight;
    backdrop?: SheetBackdrop;
    open?: boolean;
    readerStops?: boolean | undefined;
    onReaderHeight?: ((height: number) => void) | undefined;
    onDismiss?: () => void;
    onOpenAutoFocus?: (event: Event) => void;
    action?: string;
  } = $props();
</script>

<Dialog.Root {open}>
  <DrawerContent
    {onDismiss}
    aria-label="Volume 3"
    class={className}
    {height}
    {backdrop}
    {readerStops}
    {onReaderHeight}
    {onOpenAutoFocus}
  >
    <p {...sheetDragZone}>Mark read</p>
    {#if action !== undefined}
      <button type="button">{action}</button>
    {/if}
  </DrawerContent>
</Dialog.Root>
