<script lang="ts">
  import {
    Dialog as DialogPrimitive,
    type PortalProps,
    type WithoutChildrenOrChild,
  } from "bits-ui";
  import type { Snippet } from "svelte";
  import { tabbable } from "tabbable";

  import { cn } from "#lib/components/cn.ts";
  import { resolveFirstStyle } from "#lib/components/resolve-first-style.ts";
  import { closesOnBackFollowedBy } from "#lib/navigation/overlay-back.ts";
  import { SheetBackPreview } from "#lib/navigation/sheet-back-preview.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    type SheetBackdrop,
    type SheetGround,
    type SheetHeight,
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
    onOpenAutoFocus,
    children,
    ...restProps
  }: WithoutChildrenOrChild<DialogPrimitive.ContentProps> & {
    onDismiss: () => void;
    to?: PortalProps["to"];
    height?: SheetHeight;
    backdrop?: SheetBackdrop;
    ground?: SheetGround;
    children: Snippet;
  } = $props();

  const HANDLE =
    "mbs-sheet-handle-gap shrink-0 self-center rounded-full bg-sheet-handle block-sheet-handle-block inline-sheet-handle";

  const platform = currentPlatform();
  const look = sheetLook(platform);
  const width = new WindowWidth();
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  let handle = $state<HTMLElement | null>(null);
  const handleControl = $derived(
    isAndroidPhone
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

  const drag = new SheetDrag(() => {
    onDismiss();
  });
  const back = new SheetBackPreview(() => ref);

  const style = $derived(
    [
      drag.isDragging ? `translate: 0 ${String(drag.offset)}px` : undefined,
      back.style,
    ]
      .filter((part) => part !== undefined)
      .join("; ") || undefined,
  );

  function focusFirstControl(event: Event): void {
    onOpenAutoFocus?.(event);
    if (!isAndroidPhone || event.defaultPrevented) {
      return;
    }
    event.preventDefault();
    requestAnimationFrame(() => {
      const sheet = ref;
      if (sheet === null || sheet.contains(document.activeElement)) {
        return;
      }
      (tabbable(sheet).find((control) => control !== handle) ?? sheet).focus({
        preventScroll: true,
      });
    });
  }

  function sheetOf(event: PointerEvent): HTMLElement | undefined {
    return event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : undefined;
  }

  function press(event: PointerEvent): void {
    const sheet = sheetOf(event);
    if (sheet !== undefined) {
      drag.pressed(event, sheet);
    }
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
    data-back={back.phase}
    class={cn(
      "fixed inset-none z-dialog mbs-auto flex touch-none flex-col overflow-hidden rounded-ss-bottom-sheet rounded-se-bottom-sheet bg-bottom-sheet text-foreground block-fit inline-full max-block-full desktop:border-bs desktop:border-border motion-sheets:data-starting-style:translate-y-full motion-sheets:starting:translate-y-full motion-sheets:closed:translate-y-full",
      look.surface,
      look.grounds[ground],
      look.heights[height],
      !drag.isDragging &&
        "motion-sheets:transition-transform motion-sheets:duration-sheet-in motion-sheets:ease-sheet-in motion-sheets:closed:duration-sheet-out motion-sheets:closed:ease-sheet-out",
      className,
    )}
    {style}
    onpointerdown={press}
    onpointermove={move}
    onpointerup={() => {
      drag.released();
    }}
    onpointercancel={() => {
      drag.cancelled();
    }}
    onOpenAutoFocus={focusFirstControl}
    {...restProps}
  >
    <svelte:element
      this={isAndroidPhone ? "button" : "span"}
      bind:this={handle}
      data-sheet-handle
      {...handleControl}
    ></svelte:element>
    {@render children()}
  </DialogPrimitive.Content>
</DialogPrimitive.Portal>
