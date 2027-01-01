<script lang="ts">
  import { Tooltip as TooltipPrimitive } from "bits-ui";
  import { flushSync } from "svelte";
  import { on } from "svelte/events";

  import { LongPress } from "#lib/components/long-press.ts";
  import { Kbd, WINDOWS_PLAIN_KEY } from "#lib/components/ui/kbd/index.ts";
  import { lookWidth } from "#lib/page/look-width.ts";
  import { currentPlatform, isPointer, phoneOf } from "#lib/page/platform.ts";
  import { gapInsideSafeArea, type ScreenEdges } from "#lib/page/safe-area.ts";

  import { areTooltipsShared } from "./shared-tooltips.ts";

  const TOOLTIP_KEY = `bg-tooltip-key text-on-tooltip-key shadow-none ${WINDOWS_PLAIN_KEY}`;
  const TRIGGER_GAP_PX = 4;
  const ANDROID_PHONE_LOOK =
    "android:max-medium:rounded-native-notice android:max-medium:bg-native-notice android:max-medium:px-sm android:max-medium:py-xs android:max-medium:text-native-on-notice android:max-medium:shadow-none";
  const SCREEN_EDGE_GAP_PX = 8;

  type ClickEvent = Parameters<
    NonNullable<TooltipPrimitive.TriggerProps["onclick"]>
  >[0];
  type PointerEvent = Parameters<
    NonNullable<TooltipPrimitive.TriggerProps["onpointerdown"]>
  >[0];

  let {
    label,
    keys,
    side = "top",
    sideOffset = TRIGGER_GAP_PX,
    align = "center",
    alignOffset = 0,
    ref = $bindable(null),
    onclick,
    onpointerdown,
    onpointerup,
    onpointercancel,
    onpointerleave,
    ...restProps
  }: TooltipPrimitive.TriggerProps & {
    label: string | undefined;
    keys?: readonly string[];
    side?: "top" | "right" | "bottom" | "left";
    sideOffset?: number;
    align?: "start" | "center" | "end";
    alignOffset?: number;
  } = $props();

  const platform = currentPlatform();
  const width = lookWidth();
  const triggerTheme = $derived(
    isPointer(platform) || phoneOf(platform, width.current) === "android"
      ? (ref?.closest("[data-theme]")?.getAttribute("data-theme") ?? undefined)
      : undefined,
  );

  const isShared = areTooltipsShared();
  const longPress = new LongPress();
  let open = $state(false);
  let isPointerDown = $state(false);
  let screenEdgeGap = $state<ScreenEdges | number>(SCREEN_EDGE_GAP_PX);
  let isLabelMade = $state(!isShared && platform !== "android");

  $effect.pre(() => {
    if (open) {
      screenEdgeGap = gapInsideSafeArea(SCREEN_EDGE_GAP_PX);
      isLabelMade = true;
    }
  });

  function press(event: PointerEvent): void {
    isPointerDown = true;
    onpointerdown?.(event);
    longPress.pointerWentDown();
    if (label === undefined) {
      return;
    }
    longPress.pressed(event, () => {
      open = isPointerDown;
    });
  }

  function release(): void {
    isPointerDown = false;
    longPress.released();
  }

  function click(event: ClickEvent): void {
    longPress.clicked(event);
    if (!event.defaultPrevented) {
      onclick?.(event);
    }
  }

  /** Bits UI cancels Escape while a tooltip is its only open layer, so the label goes before the key gets there and the page's own shortcuts still see it. */
  function hideOnEscape({ key }: KeyboardEvent): void {
    if (key === "Escape") {
      flushSync(() => {
        open = false;
      });
    }
  }

  $effect(() =>
    open ? on(window, "keydown", hideOnEscape, { capture: true }) : undefined,
  );

  function hideOnResize(): void {
    open = false;
  }

  $effect(() => (open ? on(window, "resize", hideOnResize) : undefined));

  $effect(() => release);
</script>

{#snippet tooltip()}
  <TooltipPrimitive.Root bind:open disabled={label === undefined}>
    <TooltipPrimitive.Trigger
      bind:ref
      {...restProps}
      data-pointer-down={isPointerDown ? "" : undefined}
      onpointerdown={press}
      onpointerup={(event) => {
        isPointerDown = false;
        longPress.released(event);
        if (longPress.wasHeld) {
          event.preventDefault();
        } else {
          onpointerup?.(event);
        }
        release();
      }}
      onpointercancel={(event) => {
        onpointercancel?.(event);
        release();
      }}
      onpointerleave={(event) => {
        onpointerleave?.(event);
        release();
      }}
      onclick={click}
    />
    {#if isLabelMade}
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          aria-hidden="true"
          escapeKeydownBehavior="defer-otherwise-ignore"
          data-theme={triggerTheme}
          {side}
          {sideOffset}
          {align}
          {alignOffset}
          collisionPadding={screenEdgeGap}
          class="z-tooltip flex items-center gap-sm rounded-tooltip border-tooltip-edge bg-tooltip px-tooltip-inline py-tooltip-block text-caption text-on-tooltip fade-motion shadow-tooltip duration-tooltip ease-tooltip max-inline-tooltip-limit android:max-medium:ease-effects macos:border windows:items-baseline windows:border windows:pbe-sm windows:backdrop-blur-menu linux:font-medium {ANDROID_PHONE_LOOK}"
        >
          <span class="wrap-anywhere">{label}</span>
          {#each keys ?? [] as key (key)}
            <Kbd class={TOOLTIP_KEY}>{key}</Kbd>
          {/each}
          <TooltipPrimitive.Arrow
            class="text-tooltip android:max-medium:hidden macos:hidden windows:hidden"
          />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    {/if}
  </TooltipPrimitive.Root>
{/snippet}

{#if isShared}
  {@render tooltip()}
{:else}
  <TooltipPrimitive.Provider ignoreNonKeyboardFocus>
    {@render tooltip()}
  </TooltipPrimitive.Provider>
{/if}
