<script lang="ts">
  import {
    ContextMenu as ContextMenuPrimitive,
    type PortalProps,
  } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { closesOnBack } from "#lib/navigation/overlay-back.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { leavesFocusOnceClosed } from "../menu-closing-focus.ts";
  import { menuLook } from "../menu-look.ts";
  import { takesTapsUnderReveal } from "../menu-reveal-taps.ts";
  import MenuShield from "../MenuShield.svelte";

  const SCREEN_EDGE_GAP_PX = 8;

  let {
    ref = $bindable(null),
    to = "body",
    class: className,
    ...restProps
  }: ContextMenuPrimitive.ContentProps & { to?: PortalProps["to"] } = $props();
  const look = menuLook(currentPlatform());
</script>

<ContextMenuPrimitive.Portal {to}>
  <MenuShield />
  <ContextMenuPrimitive.Content
    bind:ref
    {@attach closesOnBack}
    {@attach takesTapsUnderReveal}
    {@attach leavesFocusOnceClosed}
    collisionPadding={SCREEN_EDGE_GAP_PX}
    class={cn(
      "z-menu flex flex-col rounded-menu border border-menu-edge bg-menu p-menu-pad text-foreground menu-grow fade-motion shadow-menu backdrop-blur-menu duration-flyout ease-flyout android:max-medium:fade-when-reduced android:medium:px-none android:medium:py-sm",
      look.surface,
      className,
    )}
    {...restProps}
  />
</ContextMenuPrimitive.Portal>
