<script lang="ts">
  import {
    Dialog as DialogPrimitive,
    type WithoutChildrenOrChild,
  } from "bits-ui";
  import type { Snippet } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import { keepsOpenOnNotices } from "#lib/notices/notice-taps.ts";
  import { countsAsOpenModal } from "#lib/notices/open-overlays.svelte.ts";
  import { closesOnBack } from "#lib/navigation/overlay-back.ts";
  import { heldFormMark } from "#lib/page/breakpoints.ts";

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

  const heldForm = heldFormMark();
</script>

<DialogPrimitive.Portal>
  <DialogPrimitive.Overlay
    {...heldForm}
    class={cn("fixed inset-none z-dialog bg-scrim fade-motion", overlayClass)}
  />
  <DialogPrimitive.Content
    bind:ref
    {...heldForm}
    {@attach countsAsOpenModal}
    {@attach holdsBackHistory ? closesOnBack : undefined}
    class={cn(
      "fixed z-dialog",
      className,
      "ios:max-medium:inset-be-keyboard-room ios:max-medium:max-block-dialog-over-keyboard",
    )}
    onInteractOutside={keepsOpenOnNotices(onInteractOutside)}
    {...restProps}
  >
    {@render children()}
  </DialogPrimitive.Content>
</DialogPrimitive.Portal>
