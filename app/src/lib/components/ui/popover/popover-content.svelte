<script lang="ts">
  import {
    Popover as PopoverPrimitive,
    type PortalProps,
    type WithoutChildrenOrChild,
  } from "bits-ui";
  import type { Snippet } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import { closesOnBack } from "#lib/navigation/overlay-back.ts";
  import { keepsOpenOnNotices } from "#lib/notices/notice-taps.ts";
  import { countsAsOpenMenu } from "#lib/notices/open-overlays.svelte.ts";

  const OPENER_GAP_PX = 8;
  const SCREEN_EDGE_GAP_PX = 8;

  let {
    ref = $bindable(null),
    class: className,
    to = "body",
    onInteractOutside,
    children,
    ...restProps
  }: WithoutChildrenOrChild<PopoverPrimitive.ContentProps> & {
    to?: PortalProps["to"];
    children: Snippet;
  } = $props();
</script>

<PopoverPrimitive.Portal {to}>
  <PopoverPrimitive.Overlay class="fixed inset-none z-dialog" />
  <PopoverPrimitive.Content
    bind:ref
    {@attach closesOnBack}
    {@attach countsAsOpenMenu}
    role="dialog"
    sideOffset={OPENER_GAP_PX}
    collisionPadding={SCREEN_EDGE_GAP_PX}
    onInteractOutside={keepsOpenOnNotices(onInteractOutside)}
    class={cn(
      "z-menu rounded-popover border border-menu-edge bg-popover-surface text-foreground menu-grow fade-motion shadow-menu backdrop-blur-menu duration-flyout ease-flyout android:max-medium:fade-when-reduced linux:border-0",
      className,
    )}
    {...restProps}
  >
    {@render children()}
  </PopoverPrimitive.Content>
</PopoverPrimitive.Portal>
