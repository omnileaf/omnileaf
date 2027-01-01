<script lang="ts">
  import {
    Dialog as DialogPrimitive,
    type PortalProps,
    type WithoutChildrenOrChild,
  } from "bits-ui";
  import type { Snippet } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import { keepsOpenOnNotices } from "#lib/notices/notice-taps.ts";
  import { resolveFirstStyle } from "#lib/components/resolve-first-style.ts";
  import { countsAsOpenModal } from "#lib/notices/open-overlays.svelte.ts";
  import { closesOnBack } from "#lib/navigation/overlay-back.ts";
  import { heldFormMark } from "#lib/page/breakpoints.ts";

  let {
    ref = $bindable(null),
    class: className,
    to = "body",
    dimsBehind = false,
    overlayClass,
    onInteractOutside,
    children,
    ...restProps
  }: WithoutChildrenOrChild<DialogPrimitive.ContentProps> & {
    to?: PortalProps["to"];
    dimsBehind?: boolean;
    overlayClass?: string | undefined;
    children: Snippet;
  } = $props();

  const heldForm = heldFormMark();
</script>

<DialogPrimitive.Portal {to}>
  <DialogPrimitive.Overlay
    {...heldForm}
    class={cn(
      "fixed inset-none z-dialog",
      dimsBehind && "bg-scrim fade-motion",
      overlayClass,
    )}
  />
  <DialogPrimitive.Content
    bind:ref
    {...heldForm}
    {@attach resolveFirstStyle}
    {@attach closesOnBack}
    {@attach countsAsOpenModal}
    class={cn(
      "fixed inset-none inset-s-auto z-dialog flex flex-col overflow-hidden border-s border-border bg-card text-foreground side-panel-shadow max-inline-full motion-sheets:transition-transform motion-sheets:duration-pane motion-sheets:ease-pane motion-sheets:data-starting-style:translate-x-full motion-sheets:rtl:data-starting-style:-translate-x-full motion-sheets:closed:translate-x-full motion-sheets:rtl:closed:-translate-x-full",
      className,
    )}
    onInteractOutside={keepsOpenOnNotices(onInteractOutside)}
    {...restProps}
  >
    {@render children()}
  </DialogPrimitive.Content>
</DialogPrimitive.Portal>
