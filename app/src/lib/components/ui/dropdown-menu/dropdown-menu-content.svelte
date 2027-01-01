<script lang="ts">
  import {
    DropdownMenu as DropdownMenuPrimitive,
    type PortalProps,
  } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { closesOnBack } from "#lib/navigation/overlay-back.ts";
  import { countsAsOpenMenu } from "#lib/notices/open-overlays.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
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
  import { MenuTouch } from "../menu-touch.ts";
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
    collisionPadding,
    onInteractOutside,
    onCloseAutoFocus,
    ...restProps
  }: Omit<DropdownMenuPrimitive.ContentProps, "collisionPadding"> & {
    to?: PortalProps["to"];
    collisionPadding?: number;
  } = $props();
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
  let openerBehindShield: HTMLElement | null = null;
  const touch = new MenuTouch();

  function interactOutside(event: PointerEvent): void {
    onInteractOutside?.(event);
    if (
      !event.defaultPrevented &&
      event.target instanceof HTMLElement &&
      event.target.hasAttribute("data-menu-shield") &&
      ref !== null
    ) {
      openerBehindShield = openerOf(ref);
    }
  }

  function closeAutoFocus(event: Event): void {
    const opener =
      openerBehindShield ??
      (touch.isLast && openerId !== undefined
        ? document.getElementById(openerId)
        : null);
    openerBehindShield = null;
    onCloseAutoFocus?.(event);
    if (event.defaultPrevented || opener === null) {
      return;
    }
    const { activeElement, body } = opener.ownerDocument;
    if (activeElement === body || ref?.contains(activeElement)) {
      event.preventDefault();
      opener.focus({
        preventScroll: true,
        ...(touch.isLast ? { focusVisible: false } : {}),
      });
    }
  }

  const platform = currentPlatform();
  const look = menuLook(platform);
  const width = new WindowWidth();
  let safeArea: ScreenEdges = $state.raw(NO_INSETS);
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  /** On an Android phone the menu's shield already keeps the page still, while Bits UI's body lock forces a layout and restyles the whole page on every open. */
  const locksPageScroll = $derived(!isAndroidPhone);
  const screenEdgeGap = $derived(
    collisionPadding ??
      (isAndroidPhone ? ANDROID_PHONE_SCREEN_EDGE_GAP_PX : SCREEN_EDGE_GAP_PX),
  );
</script>

<DropdownMenuPrimitive.Portal {to}>
  <MenuLayers>
    <MenuShield bind:safeArea />
    <DropdownMenuPrimitive.Content
      bind:ref
      {@attach closesOnBack}
      {@attach countsAsOpenMenu}
      {@attach takesTapsUnderReveal}
      {@attach leavesFocusOnceClosed}
      {@attach ignoresRestingMouse}
      {@attach touch.watches}
      sideOffset={OPENER_GAP_PX}
      collisionPadding={gapInsideSafeArea(screenEdgeGap, safeArea)}
      preventScroll={locksPageScroll}
      onInteractOutside={interactOutside}
      onCloseAutoFocus={closeAutoFocus}
      aria-label={ownLabel}
      aria-labelledby={labelledBy}
      class={cn(
        "z-menu flex flex-col overflow-x-hidden overflow-y-auto overscroll-contain rounded-menu border border-menu-edge bg-menu p-menu-pad text-foreground menu-grow fade-motion shadow-menu backdrop-blur-menu duration-flyout ease-flyout max-block-(--bits-dropdown-menu-content-available-height) max-inline-(--bits-dropdown-menu-content-available-width) *:shrink-0 android:max-medium:fade-when-reduced",
        look.surface,
        className,
      )}
      {...restProps}
    />
  </MenuLayers>
</DropdownMenuPrimitive.Portal>
