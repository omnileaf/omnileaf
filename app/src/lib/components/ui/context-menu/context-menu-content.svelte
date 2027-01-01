<script lang="ts">
  import {
    ContextMenu as ContextMenuPrimitive,
    type PortalProps,
  } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { closesOnBack } from "#lib/navigation/overlay-back.ts";
  import { countsAsOpenMenu } from "#lib/notices/open-overlays.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import {
    gapInsideSafeArea,
    NO_INSETS,
    type ScreenEdges,
  } from "#lib/page/safe-area.ts";

  import { leavesFocusOnceClosed } from "../menu-closing-focus.ts";
  import { menuLook } from "../menu-look.ts";
  import { ignoresRestingMouse } from "../menu-resting-mouse.ts";
  import { takesTapsUnderReveal } from "../menu-reveal-taps.ts";
  import MenuLayers from "../MenuLayers.svelte";
  import MenuShield from "../MenuShield.svelte";

  const SCREEN_EDGE_GAP_PX = 8;

  let {
    ref = $bindable(null),
    to = "body",
    class: className,
    ...restProps
  }: ContextMenuPrimitive.ContentProps & { to?: PortalProps["to"] } = $props();
  const look = menuLook(currentPlatform());
  let safeArea: ScreenEdges = $state.raw(NO_INSETS);
</script>

<ContextMenuPrimitive.Portal {to}>
  <MenuLayers>
    <MenuShield bind:safeArea />
    <ContextMenuPrimitive.Content
      bind:ref
      {@attach closesOnBack}
      {@attach countsAsOpenMenu}
      {@attach takesTapsUnderReveal}
      {@attach leavesFocusOnceClosed}
      {@attach ignoresRestingMouse}
      collisionPadding={gapInsideSafeArea(SCREEN_EDGE_GAP_PX, safeArea)}
      class={cn(
        "z-menu flex flex-col overflow-x-hidden overflow-y-auto overscroll-contain rounded-menu border border-menu-edge bg-menu p-menu-pad text-foreground menu-grow fade-motion shadow-menu backdrop-blur-menu duration-flyout ease-flyout max-block-(--bits-context-menu-content-available-height) *:shrink-0 android:max-medium:fade-when-reduced",
        look.surface,
        className,
      )}
      {...restProps}
    />
  </MenuLayers>
</ContextMenuPrimitive.Portal>
