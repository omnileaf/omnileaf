<script lang="ts">
  import {
    DropdownMenu as DropdownMenuPrimitive,
    type PortalProps,
  } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { closesOnBack } from "#lib/navigation/overlay-back.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  import { menuLook } from "../menu-look.ts";
  import MenuShield from "../MenuShield.svelte";
  import { openerOf, watchForOpener } from "./menu-opener.ts";

  const OPENER_GAP_PX = 8;
  const SCREEN_EDGE_GAP_PX = 8;
  const ANDROID_PHONE_SCREEN_EDGE_GAP_PX = 12;

  let {
    ref = $bindable(null),
    to = "body",
    class: className,
    "aria-label": ownLabel,
    "aria-labelledby": ownLabelledBy,
    ...restProps
  }: DropdownMenuPrimitive.ContentProps & { to?: PortalProps["to"] } = $props();
  let openerId = $derived(ref === null ? undefined : openerOf(ref)?.id);
  const labelledBy = $derived(
    ownLabelledBy ?? (ownLabel ? undefined : openerId),
  );

  $effect(() => {
    if (ref === null || openerId !== undefined) {
      return undefined;
    }
    const menu = ref;
    const stopWatching = watchForOpener(menu, (opener) => {
      openerId = opener.id;
    });
    return stopWatching;
  });
  const platform = currentPlatform();
  const look = menuLook(platform);
  const width = new WindowWidth();
  const screenEdgeGap = $derived(
    phoneOf(platform, width.current) === "android"
      ? ANDROID_PHONE_SCREEN_EDGE_GAP_PX
      : SCREEN_EDGE_GAP_PX,
  );
</script>

<DropdownMenuPrimitive.Portal {to}>
  {#if ref !== null}
    <MenuShield />
  {/if}
  <DropdownMenuPrimitive.Content
    bind:ref
    {@attach closesOnBack}
    sideOffset={OPENER_GAP_PX}
    collisionPadding={screenEdgeGap}
    aria-label={ownLabel}
    aria-labelledby={labelledBy}
    class={cn(
      "z-menu flex flex-col rounded-menu border border-menu-edge bg-menu p-menu-pad text-foreground fade-motion shadow-menu backdrop-blur-menu duration-flyout ease-flyout android:medium:px-none android:medium:py-sm",
      look.surface,
      className,
    )}
    {...restProps}
  />
</DropdownMenuPrimitive.Portal>
