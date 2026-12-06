<script lang="ts">
  import {
    Dialog as DialogPrimitive,
    type WithoutChildrenOrChild,
  } from "bits-ui";
  import type { Snippet } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import { keepsOpenOnNotices } from "#lib/notices/notice-taps.ts";
  import { keepsToastsAboveActions } from "#lib/notices/toast-room.ts";
  import { closesOnBack } from "#lib/navigation/overlay-back.ts";

  let {
    ref = $bindable(null),
    class: className,
    overlayClass,
    holdsBackHistory = true,
    onInteractOutside,
    children,
    ...restProps
  }: WithoutChildrenOrChild<DialogPrimitive.ContentProps> & {
    children: Snippet;
    overlayClass?: string | undefined;
    holdsBackHistory?: boolean | undefined;
  } = $props();
</script>

<DialogPrimitive.Portal>
  <DialogPrimitive.Overlay
    class={cn("fixed inset-none z-dialog bg-scrim fade-motion", overlayClass)}
  />
  <DialogPrimitive.Content
    bind:ref
    {@attach keepsToastsAboveActions}
    {@attach holdsBackHistory ? closesOnBack : undefined}
    class={cn("fixed z-dialog", className)}
    onInteractOutside={keepsOpenOnNotices(onInteractOutside)}
    {...restProps}
  >
    {@render children()}
  </DialogPrimitive.Content>
</DialogPrimitive.Portal>
