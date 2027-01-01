<script lang="ts">
  import { untrack } from "svelte";
  import type { ToasterProps } from "svelte-sonner";

  import type { Theme } from "#lib/appearance/theme.ts";
  import { cn } from "#lib/components/cn.ts";
  import { Toaster } from "#lib/components/ui/sonner/index.ts";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import {
    keepOwnForm,
    keepsPhoneForm,
    WindowWidth,
  } from "#lib/page/breakpoints.ts";
  import { isPointer } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { shortcut } from "#lib/shortcut.ts";

  import { NoticeRegion } from "./notice-region.svelte";
  import { MARKS_NOTICE_REGION, TAKES_TAPS_ABOVE_MODALS } from "./notice-taps";
  import type { Notices } from "./notices";
  import { isMenuOpen } from "./open-overlays.svelte";
  import { untilToastsGone } from "./toast-exit";
  import {
    areBarsOverNotices,
    DOCKED_BAR_TOAST_ROOM,
    NAVIGATION_TOAST_ROOM,
    SHEET_BAR_TOAST_ROOM,
    isModalOverNotices,
    restsOnFootBars,
    SHEET_FOOT_TOAST_ROOM,
    TOP_BAR_TOAST_ROOM,
  } from "./toast-room";
  import { setUndoShortcut, undoShortcutOn } from "./undo-shortcut";
  import WindowsInfoBars from "./WindowsInfoBars.svelte";

  type Side = "left" | "right";
  type Edge = "top" | "bottom";

  const PHONE_EDGE = {
    android: "bottom",
    ios: "top",
    linux: "bottom",
    macos: "bottom",
    windows: "bottom",
  } as const satisfies Record<Platform, Edge>;

  const SHEET_FOOT = `var(${SHEET_FOOT_TOAST_ROOM}, 0px)`;
  const SHARED_PHONE_BOTTOM = `calc(max(var(${DOCKED_BAR_TOAST_ROOM}, 0px), ${SHEET_FOOT}) + var(--spacing-md))`;
  const CORNER_BOTTOM = `max(var(--spacing-page-bottom), calc(${SHEET_FOOT} + var(--spacing-md)))`;
  const CORNER_BOTTOM_OVER_DOCKED_BAR = `max(${CORNER_BOTTOM}, calc(var(${DOCKED_BAR_TOAST_ROOM}, 0px) + var(--spacing-md)))`;
  const ABOVE_EVERY_BAR = `max(var(${DOCKED_BAR_TOAST_ROOM}, 0px), var(${NAVIGATION_TOAST_ROOM}, 0px), ${SHEET_FOOT}, var(--spacing-safe-bottom))`;
  const BELOW_A_SHEET_BAR = `max(var(--spacing-safe-top), var(${SHEET_BAR_TOAST_ROOM}, 0px))`;
  const FROM_THE_TOP = `max(calc(${BELOW_A_SHEET_BAR} + var(--native-spacing-notice-top)), calc(var(${TOP_BAR_TOAST_ROOM}, 0px) + var(--spacing-xs)))`;
  /** Leaves out a page's top bar, under which a notice that would reach it waits, whole. */
  const TOP_EDGE = "var(--spacing-safe-top)";
  const SNACKBAR_BOTTOM = `calc(${ABOVE_EVERY_BAR} - var(${NAVIGATION_TOAST_ROOM}, 0px) + var(--spacing-lg))`;

  const PHONE_BOTTOM = {
    android: SNACKBAR_BOTTOM,
    ios: SHARED_PHONE_BOTTOM,
    linux: SHARED_PHONE_BOTTOM,
    macos: SHARED_PHONE_BOTTOM,
    windows: SHARED_PHONE_BOTTOM,
  } as const satisfies Record<Platform, string>;

  let {
    notices,
    platform,
    theme,
    top,
    bottom,
  }: {
    notices: Notices;
    platform: Platform;
    theme: Theme;
    top?: string;
    bottom?: string;
  } = $props();

  const clearOfSheet = $derived(
    bottom === undefined
      ? undefined
      : `max(${bottom}, calc(${SHEET_FOOT} + var(--spacing-md)))`,
  );
  const phoneOffset = $derived({
    left: 0,
    right: 0,
    top: top ?? FROM_THE_TOP,
    bottom: clearOfSheet ?? PHONE_BOTTOM[platform],
  });
  const cornerOffset = $derived({
    left: "var(--spacing-notice-end)",
    right: "var(--spacing-notice-end)",
    bottom:
      clearOfSheet ??
      (keepsPhoneForm() ? CORNER_BOTTOM_OVER_DOCKED_BAR : CORNER_BOTTOM),
  });

  const width = new WindowWidth();
  const isNarrow = $derived(width.current === "compact");
  const isBannerFromTop = $derived(isNarrow && PHONE_EDGE[platform] === "top");
  const reach = $derived(
    isBannerFromTop
      ? `${phoneOffset.top} + max(var(--spacing-safe-bottom), var(${NAVIGATION_TOAST_ROOM}, 0px))`
      : isNarrow
        ? `${phoneOffset.bottom} + var(${NAVIGATION_TOAST_ROOM}, 0px) + ${TOP_EDGE}`
        : `${cornerOffset.bottom} + ${TOP_EDGE}`,
  );
  const noticeRoom = $derived(`calc(100dvh - (${reach}) - var(--spacing-xs))`);

  const ownForm = keepOwnForm();
  setUndoShortcut(untrack(() => undoShortcutOn(platform)));

  const endSide: Side = document.dir === "rtl" ? "left" : "right";
  const position: ToasterProps["position"] = $derived(
    isBannerFromTop ? "top-center" : (`bottom-${endSide}` as const),
  );
  const swipeDirections: ToasterProps["swipeDirections"] = $derived.by(() => {
    if (!isNarrow) {
      return [endSide];
    }
    return platform === "android"
      ? ["bottom", "left", "right"]
      : [PHONE_EDGE[platform]];
  });

  const region = new NoticeRegion(
    untrack(() => notices),
    () => !isPointer(platform),
  );

  const waitsUnderMenu = $derived(
    areBarsOverNotices() ||
      (platform === "android" &&
        isNarrow &&
        (isMenuOpen() || isModalOverNotices())),
  );

  $effect(() => (waitsUnderMenu ? notices.waitUnderMenu() : undefined));

  $effect(() =>
    notices.waitForExits(() =>
      platform === "android" && isNarrow
        ? untilToastsGone(region.element)
        : undefined,
    ),
  );
</script>

<svelte:window
  {@attach shortcut({
    key: "z",
    command: platform,
    shift: false,
    run: region.undoFromKeyboard,
  })}
  onpointerdown={region.forgetTapElsewhere}
  onpointerup={region.noteLift}
  onpointercancel={region.noteLift}
/>

{#if platform === "windows"}
  <WindowsInfoBars {notices} {region} {theme} />
{:else}
  <div
    bind:this={region.element}
    {@attach restsOnFootBars}
    role="presentation"
    style:--notice-room={noticeRoom}
    {...ownForm}
    {...MARKS_NOTICE_REGION}
    onfocusin={region.noteFocusArriving}
    onfocusout={region.noteFocusLeaving}
    onclickcapture={region.returnFocusFromButton}
    onpointerdown={region.noteTap}
    onpointerupcapture={region.holdShortSwipe}
    onpointercancel={region.forgetPress}
    onpointerleave={region.notePointerLeaving}
  >
    <Toaster
      {theme}
      {position}
      {swipeDirections}
      expand={region.isSpread}
      offset={isBannerFromTop ? phoneOffset : cornerOffset}
      mobileOffset={phoneOffset}
      containerAriaLabel={m.notice_region()}
      class={isBannerFromTop
        ? "medium:toast-list-width! iphone-side:toast-list-width-on-its-side!"
        : "toast-list-clip-below max-medium:absolute! medium:toast-list-width!"}
      toastOptions={{
        class: cn(
          "max-medium:px-native-notice-inline iphone-side:inline-full",
          "toast-ends-with-the-front-one",
          TAKES_TAPS_ABOVE_MODALS,
          isBannerFromTop && "toast-lets-taps-past-while-sliding",
        ),
      }}
    />
  </div>
{/if}
