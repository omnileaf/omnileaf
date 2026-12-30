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
  import { ownFormMark } from "#lib/page/breakpoints.ts";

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

  const ownForm = ownFormMark();
</script>

<DialogPrimitive.Portal>
  <DialogPrimitive.Overlay
    {...ownForm}
    class={cn("fixed inset-none z-dialog bg-scrim fade-motion", overlayClass)}
  />
  <DialogPrimitive.Content
    bind:ref
    {...ownForm}
    {@attach countsAsOpenModal}
    {@attach holdsBackHistory ? closesOnBack : undefined}
    class={cn("fixed z-dialog", className)}
    onInteractOutside={keepsOpenOnNotices(onInteractOutside)}
    {...restProps}
  >
    {@render children()}
  </DialogPrimitive.Content>
</DialogPrimitive.Portal>
