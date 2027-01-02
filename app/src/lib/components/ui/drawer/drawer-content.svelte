<script lang="ts">
  import {
    Dialog as DialogPrimitive,
    type PortalProps,
    type WithoutChildrenOrChild,
  } from "bits-ui";
  import { type Snippet, tick, untrack } from "svelte";
  import { on } from "svelte/events";
  import { tabbable } from "tabbable";

  import { cn } from "#lib/components/cn.ts";
  import { keepsOpenOnNotices } from "#lib/notices/notice-taps.ts";
  import { countsAsOpenModal } from "#lib/notices/open-overlays.svelte.ts";
  import { resolveFirstStyle } from "#lib/components/resolve-first-style.ts";
  import { closesOnBackFollowedBy } from "#lib/navigation/overlay-back.ts";
  import { SheetBackPreview } from "#lib/navigation/sheet-back-preview.svelte.ts";
  import { AndroidPhoneEitherWay } from "#lib/page/android-phone-either-way.svelte.ts";
  import {
    isPhoneOnItsSide as isTurnedPhone,
    heldFormMark,
    WindowWidth,
  } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    IPAD_READER_SHEET_LOOK,
    SHEET_DRAG_ZONE,
    type SheetBackdrop,
    type SheetGround,
    type SheetHeight,
    sheetLook,
  } from "./sheet.ts";
  import { A_THIRD } from "./drag.ts";
  import {
    ReaderSheetDrag,
    readerSheetSizes,
    reportsReaderHeight,
    STOP_SHARES,
    STOP_SHARES_ON_A_TABLET,
    STOP_SHARES_ON_ITS_SIDE,
  } from "./reader-sheet-drag.svelte.ts";
  import { SheetDrag } from "./sheet-drag.svelte.ts";

  interface SheetMotion {
    readonly offScreen: string;
    readonly settles: string;
    readonly returns: string;
    readonly stops: string;
    readonly noStops: string;
    readonly scrim: string;
    readonly scrimFollowsSheet: boolean;
    readonly reduced: string;
  }

  const TODAYS_SETTLE =
    "motion-sheets:duration-sheet-in motion-sheets:ease-sheet-in motion-sheets:closed:duration-sheet-out motion-sheets:closed:ease-sheet-out";

  const TODAYS_MOTION: SheetMotion = {
    offScreen:
      "motion-sheets:data-starting-style:translate-y-full motion-sheets:starting:translate-y-full motion-sheets:closed:translate-y-full",
    settles: TODAYS_SETTLE,
    returns: TODAYS_SETTLE,
    stops: "motion-sheets:transition-sheet-stop",
    noStops: "motion-sheets:transition-transform",
    scrim: "fade-motion",
    scrimFollowsSheet: false,
    reduced: "",
  };

  const NATIVE_PHONE_MOTION: SheetMotion = {
    offScreen:
      "motion-surface:data-starting-style:translate-y-full motion-surface:starting:translate-y-full motion-surface:closed:translate-y-full",
    settles:
      "motion-surface:duration-sheet-in motion-surface:ease-sheet-in motion-surface:closed:duration-sheet-out motion-surface:closed:ease-sheet-out",
    returns:
      "motion-surface:duration-fast-spatial motion-surface:ease-fast-spatial motion-surface:closed:duration-sheet-out motion-surface:closed:ease-sheet-out",
    stops: "motion-surface:transition-sheet-stop",
    noStops: "motion-surface:transition-transform",
    scrim:
      "motion-surface:transition-opacity motion-surface:data-starting-style:opacity-0 motion-surface:starting:opacity-0 motion-surface:closed:opacity-0",
    scrimFollowsSheet: true,
    reduced: "fade-when-reduced",
  };

  let {
    ref = $bindable(null),
    class: className,
    onDismiss,
    to = "body",
    height = "fit",
    backdrop = "dimmed",
    ground = "plain",
    readerStops,
    readerHandle,
    readerListMinimum,
    reportsGenericHeight = false,
    keepsHeight = false,
    keepsPhoneForm = false,
    onReaderHeight,
    movesWith = "sheets",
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
    readerStops?: boolean | undefined;
    readerHandle?: string | undefined;
    readerListMinimum?: string | undefined;
    reportsGenericHeight?: boolean;
    /** Holds the height the sheet opened at while its content grows or shrinks, so the control just used stays under the finger. */
    keepsHeight?: boolean;
    /** Draws an Android phone held on its side the sheet it has upright, as wide as Android lets a sheet be. */
    keepsPhoneForm?: boolean;
    onReaderHeight?: ((height: number) => void) | undefined;
    movesWith?: "sheets" | "reader";
    children: Snippet;
  } = $props();

  /** Stands behind an iPhone's keyboard with its own ground, and keeps all it holds above that. */
  const BEHIND_KEYBOARD =
    "border-be-(length:--spacing-keyboard-room) border-be-transparent";
  /** Counts the keyboard apart from the height that glides between stops, which would otherwise shrink the list to nothing and back as the keyboard opens. */
  const STOPS_OVER_KEYBOARD = `${BEHIND_KEYBOARD} box-content inline-auto max-block-reader-sheet-over-keyboard`;
  const OVER_KEYBOARD = `${BEHIND_KEYBOARD} max-block-sheet-over-keyboard`;
  const DRAG_ZONES = `[data-sheet-handle], [${SHEET_DRAG_ZONE}]`;
  const READER_DRAG_HANDLE = "[data-sheet-handle]";
  const TAB = '[role="tab"]';
  const HANDLE =
    "mbs-sheet-handle-gap shrink-0 self-center rounded-full bg-sheet-handle block-sheet-handle-block inline-sheet-handle";
  const READER_HANDLE =
    "flex shrink-0 touch-none items-start justify-center self-center pbs-sm select-none block-native-target inline-native-target focus-visible:focus-ring focus-visible:-outline-offset-2";

  const platform = currentPlatform();
  const heldForm = heldFormMark();
  const width = new WindowWidth();
  const eitherWay = new AndroidPhoneEitherWay();
  const isPhoneOnItsSide = $derived(keepsPhoneForm && eitherWay.isOnItsSide);
  const phone = $derived(
    isPhoneOnItsSide ? "android" : phoneOf(platform, width.current),
  );
  const isAndroidPhone = $derived(phone === "android");
  const phoneOnItsSide = $derived(
    phone !== undefined && isTurnedPhone(phone) ? phone : undefined,
  );
  let lastOnItsSide = untrack(() => phoneOnItsSide);
  const readerSheet = $derived(
    readerStops === true && (phone === "android" || platform === "ios"),
  );
  const isOnIpad = $derived(readerSheet && phone === undefined);
  const look = $derived(
    isOnIpad ? IPAD_READER_SHEET_LOOK : sheetLook(platform, isPhoneOnItsSide),
  );
  const motion = $derived(
    isAndroidPhone || readerSheet ? NATIVE_PHONE_MOTION : TODAYS_MOTION,
  );
  const movingGroup = $derived(
    (isAndroidPhone || readerSheet) && movesWith === "reader"
      ? movesWith
      : undefined,
  );
  let handle = $state<HTMLElement | null>(null);
  let firstControlFrame: number | undefined;
  let readerViewport = $state<DOMRectReadOnly>();
  let readerBodyMinimum = $state<number>();
  let readerHeader = $state(0);
  const readerDrag = new ReaderSheetDrag();
  const readerSizes = $derived(
    readerViewport === undefined || readerBodyMinimum === undefined
      ? undefined
      : readerSheetSizes(
          readerViewport.height,
          readerHeader,
          readerBodyMinimum,
          isOnIpad
            ? STOP_SHARES_ON_A_TABLET
            : phoneOnItsSide === undefined
              ? STOP_SHARES
              : STOP_SHARES_ON_ITS_SIDE[phoneOnItsSide],
        ),
  );

  /** A phone turned under a finger leaves the drag's height behind in the other form's measure. */
  function endDragOnTurn(): void {
    if (lastOnItsSide !== phoneOnItsSide) {
      lastOnItsSide = phoneOnItsSide;
      readerDrag.cancelled();
    }
  }
  $effect.pre(endDragOnTurn);

  function observeReaderHeader(sheet: HTMLElement): () => void {
    const header = sheet.querySelector<HTMLElement>(`[${SHEET_DRAG_ZONE}]`);
    if (header === null) {
      return () => undefined;
    }
    const observer = new ResizeObserver(() => {
      readerHeader = header.offsetTop + header.offsetHeight;
    });
    observer.observe(header);
    const grip = sheet.querySelector(READER_DRAG_HANDLE);
    if (grip !== null) {
      observer.observe(grip);
    }
    return () => {
      observer.disconnect();
    };
  }

  function reportDrawerHeight(sheet: HTMLElement): () => void {
    return reportsReaderHeight(sheet, (height) => onReaderHeight?.(height));
  }

  function reportReaderHeight(sheet: HTMLElement): () => void {
    const stopReporting = reportDrawerHeight(sheet);
    return () => {
      readerDrag.reset();
      stopReporting();
    };
  }

  let heldHeight = $state<string>();

  function holdHeight(sheet: HTMLElement): () => void {
    const hold = (): void => {
      heldHeight = getComputedStyle(sheet).blockSize;
    };
    const fitAgain = (): void => {
      heldHeight = undefined;
      void tick().then(() => {
        if (sheet.isConnected) {
          hold();
        }
      });
    };
    hold();
    const stopFollowing = on(window, "resize", fitAgain);
    return () => {
      stopFollowing();
      heldHeight = undefined;
    };
  }

  const singleReaderStop = $derived(
    readerSizes !== undefined &&
      readerSizes.stops[0] === readerSizes.stops.at(-1),
  );
  const handleControl = $derived(
    readerSheet
      ? {
          type: "button",
          "aria-label": singleReaderStop
            ? m.sheet_close()
            : readerSizes !== undefined && readerDrag.isAtTop(readerSizes)
              ? m.sheet_collapse()
              : m.sheet_expand(),
          onclick: () => {
            if (singleReaderStop) {
              onDismiss();
            } else if (readerSizes !== undefined) {
              readerDrag.cycle(readerSizes);
            }
          },
          onkeydown: (event: KeyboardEvent) => {
            if (readerSizes !== undefined) {
              readerDrag.keyPressed(event, readerSizes);
            }
          },
          class: cn(READER_HANDLE, readerHandle),
        }
      : isAndroidPhone
        ? {
            type: "button",
            "aria-label": m.sheet_close(),
            onclick: onDismiss,
            class: cn(
              HANDLE,
              look.handle,
              "native-target focus-visible:focus-ring",
            ),
          }
        : { "aria-hidden": true, class: cn(HANDLE, look.handle) },
  );

  const drag = new SheetDrag(
    () => {
      onDismiss();
    },
    () => (isAndroidPhone ? A_THIRD : undefined),
  );
  const isDragging = $derived(
    readerSheet ? readerDrag.isDragging : drag.isDragging,
  );
  const timing = $derived(
    drag.ended === "returning" ? motion.returns : motion.settles,
  );
  const fadesWhenReduced = $derived(
    drag.ended === "closing" ? undefined : motion.reduced,
  );
  const back = new SheetBackPreview(() => ref);

  const blockSize = $derived.by(() => {
    if (readerSheet) {
      if (readerSizes === undefined) {
        return "54dvh";
      }
      const height =
        readerDrag.closingHeight ??
        (readerDrag.height === undefined
          ? readerDrag.heightAtStop(readerSizes)
          : Math.max(readerSizes.floor, readerDrag.height));
      return `${String(height)}px`;
    }
    return heldHeight;
  });
  const readerPull = $derived(
    readerDrag.height === undefined
      ? 0
      : Math.max(0, (readerSizes?.floor ?? 0) - readerDrag.height),
  );
  const style = $derived(
    [
      blockSize === undefined ? undefined : `block-size: ${blockSize}`,
      readerSheet && readerPull > 0
        ? `translate: 0 ${String(readerPull)}px`
        : drag.isDragging
          ? `translate: 0 ${String(drag.offset)}px`
          : undefined,
      back.style,
    ]
      .filter((part) => part !== undefined)
      .join("; ") || undefined,
  );

  function focusFirstControl(event: Event): void {
    readerDrag.reset();
    drag.cancelled();
    onOpenAutoFocus?.(event);
    if ((!isAndroidPhone && !readerSheet) || event.defaultPrevented) {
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
    if (readerSheet) {
      if (sheet.dataset.state !== "open") {
        return;
      }
      readerDrag.pressed(
        event,
        sheet,
        event.target instanceof Element && hasReaderHeaderAction(event.target)
          ? READER_DRAG_HANDLE
          : DRAG_ZONES,
      );
      return;
    }
    drag.pressed(event, sheet);
  }

  function hasReaderHeaderAction(target: Element): boolean {
    const button = target.closest("button");
    return button !== null && !button.matches(`${READER_DRAG_HANDLE}, ${TAB}`);
  }

  function scrollsTabsSideways(target: Element): boolean {
    const row = target.closest('[role="tablist"]');
    return (
      row !== null &&
      row.scrollWidth > row.clientWidth &&
      !readerDrag.isDragging
    );
  }

  function consumeTouchMove(event: TouchEvent): void {
    if (
      event.cancelable &&
      !(
        event.target instanceof Element &&
        (hasReaderHeaderAction(event.target) ||
          scrollsTabsSideways(event.target))
      )
    ) {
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
    if (readerSheet) {
      if (
        readerSizes !== undefined &&
        sheetOf(event)?.dataset.state === "open"
      ) {
        readerDrag.moved(event, readerSizes);
      }
      return;
    }
    const sheet = sheetOf(event);
    if (sheet !== undefined) {
      drag.moved(event, sheet);
    }
  }
</script>

<DialogPrimitive.Portal {to}>
  <DialogPrimitive.Overlay
    {...heldForm}
    data-moves-with={movingGroup}
    class={cn(
      "fixed inset-none z-dialog bg-scrim",
      look.scrim,
      look.backdrops[backdrop],
      !isDragging && [
        motion.scrim,
        motion.scrimFollowsSheet && timing,
        fadesWhenReduced,
      ],
      readerSheet && "touch-none",
    )}
    style={drag.isDragging
      ? `opacity: ${String(drag.backdropOpacity)}`
      : undefined}
  />
  <DialogPrimitive.Content
    bind:ref
    {...heldForm}
    data-ground={ground === "grouped" ? "grouped" : undefined}
    {@attach resolveFirstStyle}
    {@attach countsAsOpenModal}
    {@attach closesOnBackFollowedBy(back)}
    {@attach readerSheet ? consumesDragZoneMoves : undefined}
    {@attach readerSheet ? observeReaderHeader : undefined}
    {@attach keepsHeight ? holdHeight : undefined}
    {@attach readerSheet
      ? reportReaderHeight
      : reportsGenericHeight
        ? reportDrawerHeight
        : undefined}
    data-back={back.phase}
    data-moves-with={movingGroup}
    class={cn(
      "fixed inset-none z-dialog mbs-auto flex flex-col overflow-hidden rounded-ss-bottom-sheet rounded-se-bottom-sheet bg-bottom-sheet ps-safe-start pe-safe-end text-foreground block-fit inline-full max-block-full desktop:border-bs desktop:border-border",
      motion.offScreen,
      platform === "android" &&
        !readerSheet &&
        "mx-auto max-inline-android-sheet",
      readerSheet ? "touch-auto" : "touch-none",
      look.surface,
      readerSheet && "android:max-medium:pbs-none",
      phone === "ios" && (readerSheet ? STOPS_OVER_KEYBOARD : OVER_KEYBOARD),
      look.grounds[ground],
      look.heights[height],
      !isDragging && [
        timing,
        readerSheet ? motion.stops : motion.noStops,
        fadesWhenReduced,
      ],
      className,
    )}
    {style}
    onpointerdown={press}
    onpointermove={move}
    onpointerup={(event) => {
      if (!readerSheet) {
        drag.released(event);
      } else if (readerSizes === undefined) {
        readerDrag.cancelled(event);
      } else if (sheetOf(event)?.dataset.state !== "open") {
        readerDrag.finishClosing(readerSizes);
      } else if (readerDrag.released(event, readerSizes)) {
        onDismiss();
      }
    }}
    onclickcapture={readerSheet
      ? (event) => {
          readerDrag.clicked(event);
        }
      : undefined}
    ontransitionend={(event) => {
      if (event.target === event.currentTarget) {
        drag.settled();
      }
    }}
    onpointercancel={(event) => {
      drag.cancelled(event);
      readerDrag.cancelled(event);
    }}
    onlostpointercapture={(event) => {
      readerDrag.cancelled(event);
      if (event.target === event.currentTarget) {
        drag.cancelled(event);
      }
    }}
    onOpenAutoFocus={focusFirstControl}
    onCloseAutoFocus={returnFocus}
    onInteractOutside={keepsOpenOnNotices(onInteractOutside)}
    {...restProps}
  >
    {#if readerSheet}
      <span
        aria-hidden="true"
        class="pointer-events-none invisible absolute inset-bs-none block-dvh"
        bind:contentRect={readerViewport}
      ></span>
      <span
        aria-hidden="true"
        class={cn(
          "pointer-events-none invisible absolute inset-bs-none box-content pbe-safe-bottom block-touch-target",
          readerListMinimum,
        )}
        bind:offsetHeight={readerBodyMinimum}
      ></span>
    {/if}
    <svelte:element
      this={isAndroidPhone || readerSheet ? "button" : "span"}
      bind:this={handle}
      data-sheet-handle
      {...handleControl}
    >
      {#if readerSheet}
        <span
          aria-hidden="true"
          class="pointer-events-none rounded-full bg-native-sheet-handle block-native-sheet-handle-thickness inline-native-sheet-handle"
        ></span>
      {/if}
    </svelte:element>
    {@render children()}
  </DialogPrimitive.Content>
</DialogPrimitive.Portal>
