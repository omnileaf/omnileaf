<script lang="ts">
  import {
    Dialog as DialogPrimitive,
    type PortalProps,
    type WithoutChildrenOrChild,
  } from "bits-ui";
  import type { Snippet } from "svelte";
  import { tabbable } from "tabbable";

  import { cn } from "#lib/components/cn.ts";
  import { keepsOpenOnNotices } from "#lib/notices/notice-taps.ts";
  import { resolveFirstStyle } from "#lib/components/resolve-first-style.ts";
  import { closesOnBackFollowedBy } from "#lib/navigation/overlay-back.ts";
  import { SheetBackPreview } from "#lib/navigation/sheet-back-preview.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    SHEET_DRAG_ZONE,
    type SheetBackdrop,
    type SheetGround,
    type SheetHeight,
    type SheetStops,
    sheetLook,
  } from "./sheet.ts";
  import { SheetDrag } from "./sheet-drag.svelte.ts";

  let {
    ref = $bindable(null),
    class: className,
    onDismiss,
    to = "body",
    height = "fit",
    backdrop = "dimmed",
    ground = "plain",
    stops,
    onOpenAutoFocus,
    onCloseAutoFocus,
    onInteractOutside,
    children,
    ...restProps
  }: WithoutChildrenOrChild<DialogPrimitive.ContentProps> & {
    onDismiss: () => void;
    to?: PortalProps["to"];
    height?: SheetHeight;
    backdrop?: SheetBackdrop;
    ground?: SheetGround;
    stops?: SheetStops | undefined;
    children: Snippet;
  } = $props();

  const DRAG_ZONES = `[data-sheet-handle], [${SHEET_DRAG_ZONE}]`;
  const HANDLE =
    "mbs-sheet-handle-gap shrink-0 self-center rounded-full bg-sheet-handle block-sheet-handle-block inline-sheet-handle";

  const platform = currentPlatform();
  const look = sheetLook(platform);
  const width = new WindowWidth();
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  let handle = $state<HTMLElement | null>(null);
  let firstControlFrame: number | undefined;
  let isExpanded = $state(false);
  let stopGap = $state<DOMRectReadOnly>();
  const stopSizes = $derived.by(() => {
    if (!isAndroidPhone || stops === undefined) {
      return undefined;
    }
    const full = `min(100dvh, ${stops.full})`;
    const peek = `min(${full}, ${stops.peek})`;
    return { full, peek };
  });
  const canExpand = $derived(
    stopSizes !== undefined && !isExpanded && (stopGap?.height ?? 0) > 0,
  );

  function expand(): void {
    if (canExpand) {
      isExpanded = true;
    }
  }
  const handleControl = $derived(
    isAndroidPhone
      ? {
          type: "button",
          "aria-label": canExpand ? m.sheet_expand() : m.sheet_close(),
          onclick: canExpand ? expand : onDismiss,
          class: cn(
            HANDLE,
            look.handle,
            "native-target focus-visible:focus-ring",
            stopSizes !== undefined && "touch-none",
          ),
        }
      : { "aria-hidden": true, class: cn(HANDLE, look.handle) },
  );

  const drag = new SheetDrag(() => {
    onDismiss();
  }, expand);
  const back = new SheetBackPreview(() => ref);

  const growsWithDrag = $derived(canExpand && drag.offset < 0);
  const blockSize = $derived.by(() => {
    if (stopSizes === undefined) {
      return undefined;
    }
    if (growsWithDrag) {
      return `min(${stopSizes.full}, calc(${stopSizes.peek} + ${String(-drag.offset)}px))`;
    }
    return isExpanded ? stopSizes.full : stopSizes.peek;
  });
  const style = $derived(
    [
      blockSize === undefined ? undefined : `block-size: ${blockSize}`,
      drag.isDragging && !growsWithDrag
        ? `translate: 0 ${String(drag.offset)}px`
        : undefined,
      back.style,
    ]
      .filter((part) => part !== undefined)
      .join("; ") || undefined,
  );

  function focusFirstControl(event: Event): void {
    isExpanded = false;
    drag.cancelled();
    onOpenAutoFocus?.(event);
    if (!isAndroidPhone || event.defaultPrevented) {
      return;
    }
    event.preventDefault();
    firstControlFrame = requestAnimationFrame(() => {
      firstControlFrame = undefined;
      const sheet = ref;
      if (sheet === null || sheet.contains(document.activeElement)) {
        return;
      }
      (tabbable(sheet).find((control) => control !== handle) ?? sheet).focus({
        preventScroll: true,
      });
    });
  }

  function returnFocus(event: Event): void {
    if (firstControlFrame !== undefined) {
      cancelAnimationFrame(firstControlFrame);
      firstControlFrame = undefined;
    }
    onCloseAutoFocus?.(event);
  }

  function sheetOf(event: PointerEvent): HTMLElement | undefined {
    return event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : undefined;
  }

  function press(event: PointerEvent): void {
    const sheet = sheetOf(event);
    if (sheet === undefined || back.phase !== undefined) {
      return;
    }
    if (stopSizes === undefined) {
      drag.pressed(event, sheet, "dismiss");
      return;
    }
    if (
      event.target instanceof Element &&
      event.target.closest(DRAG_ZONES) !== null
    ) {
      drag.pressed(
        event,
        sheet,
        canExpand ? "captured-expand" : "captured-dismiss",
      );
    }
  }

  function consumeTouchMove(event: TouchEvent): void {
    if (event.cancelable) {
      event.preventDefault();
    }
  }

  /** Chromium starts a fling from a fast swipe that touch-action: none blocks and then swallows the next tap anywhere on the page for about a second, so each drag zone consumes the moves of a touch that starts on it. */
  function consumesDragZoneMoves(sheet: HTMLElement): () => void {
    const zones = [...sheet.querySelectorAll<HTMLElement>(DRAG_ZONES)];
    for (const zone of zones) {
      zone.addEventListener("touchmove", consumeTouchMove, { passive: false });
    }
    return () => {
      for (const zone of zones) {
        zone.removeEventListener("touchmove", consumeTouchMove);
      }
    };
  }

  function move(event: PointerEvent): void {
    const sheet = sheetOf(event);
    if (sheet !== undefined) {
      drag.moved(event, sheet);
    }
  }
</script>

<DialogPrimitive.Portal {to}>
  <DialogPrimitive.Overlay
    class={cn(
      "fixed inset-none z-dialog bg-scrim",
      look.scrim,
      look.backdrops[backdrop],
      !drag.isDragging && "fade-motion",
      stopSizes !== undefined && "touch-none",
    )}
    style={drag.isDragging
      ? `opacity: ${String(drag.backdropOpacity)}`
      : undefined}
  />
  <DialogPrimitive.Content
    bind:ref
    data-ground={ground === "grouped" ? "grouped" : undefined}
    {@attach resolveFirstStyle}
    {@attach closesOnBackFollowedBy(back)}
    {@attach stopSizes === undefined ? undefined : consumesDragZoneMoves}
    data-back={back.phase}
    class={cn(
      "fixed inset-none z-dialog mbs-auto flex flex-col overflow-hidden rounded-ss-bottom-sheet rounded-se-bottom-sheet bg-bottom-sheet text-foreground block-fit inline-full max-block-full desktop:border-bs desktop:border-border motion-sheets:data-starting-style:translate-y-full motion-sheets:starting:translate-y-full motion-sheets:closed:translate-y-full",
      stopSizes !== undefined ? "touch-auto" : "touch-none",
      look.surface,
      look.grounds[ground],
      look.heights[height],
      !drag.isDragging &&
        "motion-sheets:duration-sheet-in motion-sheets:ease-sheet-in motion-sheets:closed:duration-sheet-out motion-sheets:closed:ease-sheet-out",
      !drag.isDragging &&
        (stopSizes !== undefined
          ? "motion-sheets:transition-sheet-stop"
          : "motion-sheets:transition-transform"),
      className,
    )}
    {style}
    onpointerdown={press}
    onpointermove={move}
    onpointerup={(event) => {
      drag.released(event);
    }}
    onpointercancel={(event) => {
      drag.cancelled(event);
    }}
    onlostpointercapture={(event) => {
      if (event.target === event.currentTarget) {
        drag.cancelled(event);
      }
    }}
    onOpenAutoFocus={focusFirstControl}
    onCloseAutoFocus={returnFocus}
    onInteractOutside={keepsOpenOnNotices(onInteractOutside)}
    {...restProps}
  >
    {#if stopSizes !== undefined}
      <span
        aria-hidden="true"
        class="pointer-events-none invisible absolute inset-bs-none"
        style:block-size={`calc(${stopSizes.full} - ${stopSizes.peek})`}
        bind:contentRect={stopGap}
      ></span>
    {/if}
    <svelte:element
      this={isAndroidPhone ? "button" : "span"}
      bind:this={handle}
      data-sheet-handle
      {...handleControl}
    ></svelte:element>
    {@render children()}
  </DialogPrimitive.Content>
</DialogPrimitive.Portal>
