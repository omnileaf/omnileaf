<script lang="ts">
  import { untrack } from "svelte";
  import { on } from "svelte/events";

  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

  import { contentEnd, leavesTooLittle } from "./notice-reach";
  import {
    DOCKED_BAR_TOAST_ROOM,
    getSnackbarRoom,
    keepsNoticesClearOf,
    noticesRest,
    readsToastRooms,
    roomBelow,
    startWithin,
    tallestNotice,
  } from "./toast-room";

  /** Looking for where content ends is only worth its cost on a page as short as an empty one, whose words may reach into the page's own padding. */
  const SCREENS_LOOKED_OVER = 2;

  let { isAboveDockedBar = false }: { isAboveDockedBar?: boolean } = $props();

  const room = getSnackbarRoom();
  const android = new AndroidPhone();

  let spacer = $state<HTMLElement | null>(null);
  let belowScroller = $state(0);
  let shown = $state(0);
  let isSettling = $state(false);
  let overhang = $state(0);
  let isReached = $state(false);
  let isCrowded = $state(false);
  let isMovingNotices = false;
  let restUnmoved = 0;

  const scroller = $derived(spacer === null ? undefined : scrollerOf(spacer));
  const covered = $derived(
    android.isOn ? Math.max(0, (room?.current ?? 0) - belowScroller) : 0,
  );
  /** A bar docked at the page's end can't come lower than the room under it, so that room goes at once rather than settling. */
  const isHeldByBar = $derived(
    !isAboveDockedBar &&
      scroller !== undefined &&
      room?.isHeldAboveBarIn(scroller) === true,
  );
  const needed = $derived(
    isHeldByBar || isCrowded || !isReached ? 0 : covered + overhang,
  );
  const size = $derived.by(() => {
    if (shown === 0) {
      return "0px";
    }
    const clear = `${String(shown)}px + var(--spacing-lg)`;
    return isAboveDockedBar
      ? `max(0px, ${clear} - var(${DOCKED_BAR_TOAST_ROOM}, 0px))`
      : `calc(${clear})`;
  });

  $effect.pre(() => {
    const next = needed;
    const isHandedOver = isHeldByBar;
    untrack(() => {
      isSettling = next < shown && !isHandedOver;
      shown = next;
    });
  });

  $effect(() => {
    if (!(scroller instanceof HTMLElement)) {
      return;
    }
    const area = scroller;
    const measure = (): void => {
      belowScroller = roomBelow(area);
    };
    measure();
    const resizes = new ResizeObserver(measure);
    resizes.observe(area);
    const stopListening = on(window, "resize", measure);
    return () => {
      resizes.disconnect();
      stopListening();
    };
  });

  $effect(() => {
    if (
      covered === 0 ||
      spacer === null ||
      !(scroller instanceof HTMLElement)
    ) {
      isReached = false;
      isMovingNotices = false;
      isCrowded = false;
      return;
    }
    const area = scroller;
    const end = spacer;
    const isInModal =
      area.closest("[role=dialog], [role=alertdialog]") !== null;
    const measure = (): void => {
      const clear = area.clientHeight - covered;
      const start = startWithin(end, area);
      const isLong = start > SCREENS_LOOKED_OVER * area.clientHeight;
      const reach = isLong ? start : contentEnd(area, end);
      const ownEnd = Number.parseFloat(getComputedStyle(area).paddingBlockEnd);
      overhang = Math.min(ownEnd, Math.max(0, Math.ceil(reach - start)));
      isReached = start > clear && (start > area.clientHeight || reach > clear);
      restUnmoved = isMovingNotices
        ? Math.min(restUnmoved, noticesRest())
        : noticesRest();
      const clearUnmoved =
        area.clientHeight - (restUnmoved + tallestNotice() - roomBelow(area));
      isMovingNotices =
        isInModal &&
        reach > clearUnmoved &&
        leavesTooLittle(area, clearUnmoved);
      isCrowded = isMovingNotices;
    };
    measure();
    const layouts = new ResizeObserver(measure);
    const measureOnceLaidOut = (): void => {
      layouts.disconnect();
      for (const part of [area, ...area.children]) {
        layouts.observe(part);
      }
    };
    measureOnceLaidOut();
    const changes = new MutationObserver(measureOnceLaidOut);
    changes.observe(area, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    const stops = [
      on(area, "transitionend", measure, { capture: true }),
      on(area, "animationend", measure, { capture: true }),
    ];
    return () => {
      layouts.disconnect();
      changes.disconnect();
      for (const stop of stops) {
        stop();
      }
    };
  });

  $effect(() => {
    const sheet = scroller?.closest("[role=dialog], [role=alertdialog]");
    return isCrowded && sheet instanceof HTMLElement
      ? keepsNoticesClearOf(sheet)
      : undefined;
  });

  $effect(() => {
    if (!isAboveDockedBar || scroller === undefined) {
      return;
    }
    return room?.holdAboveBarIn(scroller);
  });

  $effect(() => {
    if (
      isAboveDockedBar ||
      isCrowded ||
      covered === 0 ||
      !(scroller instanceof HTMLElement)
    ) {
      return;
    }
    const { style } = scroller;
    style.scrollPaddingBlockEnd = `max(var(--report-capture-bar, 0px), calc(${String(covered)}px + var(--spacing-lg)))`;
    return () => {
      style.scrollPaddingBlockEnd = "";
    };
  });
</script>

{#if room !== undefined && android.isOn}
  <div
    bind:this={spacer}
    {@attach isAboveDockedBar && readsToastRooms}
    aria-hidden="true"
    class={[
      "pointer-events-none shrink-0 after:hidden",
      !isAboveDockedBar && "block-none",
    ]}
  >
    <div
      data-notice-room
      class={isSettling
        ? "motion-sheets:transition-all motion-sheets:duration-move motion-sheets:ease-out"
        : undefined}
      style:block-size={size}
    ></div>
  </div>
{/if}
