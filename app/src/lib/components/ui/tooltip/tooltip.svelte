<script lang="ts">
  import { Tooltip as TooltipPrimitive } from "bits-ui";

  import { LongPress } from "#lib/components/long-press.ts";
  import { Kbd, WINDOWS_PLAIN_KEY } from "#lib/components/ui/kbd/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { gapInsideSafeArea, type ScreenEdges } from "#lib/page/safe-area.ts";

  import { tooltipsWaiting } from "./tooltips-wait.ts";

  const TOOLTIP_KEY = `bg-tooltip-key text-on-tooltip-key ${WINDOWS_PLAIN_KEY}`;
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
  type FocusEvent = Parameters<
    NonNullable<TooltipPrimitive.TriggerProps["onfocus"]>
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
    child,
    children,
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
  const width = new WindowWidth();
  const triggerTheme = $derived(
    phoneOf(platform, width.current) === "android"
      ? (ref?.closest("[data-theme]")?.getAttribute("data-theme") ?? undefined)
      : undefined,
  );

  const isWaiting = tooltipsWaiting();
  const longPress = new LongPress();
  let open = $state(false);
  let isPointerDown = $state(false);
  let screenEdgeGap = $state<ScreenEdges | number>(SCREEN_EDGE_GAP_PX);
  let isFocusedWhileWaiting = false;
  let refocusesOnMount = $state(false);

  $effect.pre(() => {
    if (open) {
      screenEdgeGap = gapInsideSafeArea(SCREEN_EDGE_GAP_PX);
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
      open = true;
    });
  }

  function release(): void {
    isPointerDown = false;
    longPress.released();
  }

  function lift(event: PointerEvent): void {
    if (longPress.wasHeld) {
      event.preventDefault();
    } else {
      onpointerup?.(event);
    }
    release();
  }

  function cancel(event: PointerEvent): void {
    onpointercancel?.(event);
    release();
  }

  function leave(event: PointerEvent): void {
    onpointerleave?.(event);
    release();
  }

  function click(event: ClickEvent): void {
    longPress.clicked(event);
    if (!event.defaultPrevented) {
      onclick?.(event);
    }
  }

  const waitingProps = $derived({
    ...restProps,
    "data-pointer-down": isPointerDown ? "" : undefined,
    onpointerdown: press,
    onpointerup: lift,
    onpointercancel: cancel,
    onpointerleave: leave,
    onclick: click,
    onfocus: (event: FocusEvent) => {
      isFocusedWhileWaiting = true;
      restProps.onfocus?.(event);
    },
    onblur: (event: FocusEvent) => {
      isFocusedWhileWaiting = false;
      restProps.onblur?.(event);
    },
  });

  $effect.pre(() => {
    if (!isWaiting()) {
      refocusesOnMount = isFocusedWhileWaiting;
    }
  });

  $effect(() => {
    if (!refocusesOnMount || ref === null) {
      return;
    }
    refocusesOnMount = false;
    const focused = document.activeElement;
    if (focused === null || focused === document.body) {
      ref.focus({ focusVisible: true });
    }
  });

  $effect(() => release);
</script>

{#if isWaiting()}
  {#if child === undefined}
    <button {...waitingProps}>{@render children?.()}</button>
  {:else}
    {@render child({ props: waitingProps })}
  {/if}
{:else}
  <TooltipPrimitive.Provider ignoreNonKeyboardFocus>
    <TooltipPrimitive.Root bind:open disabled={label === undefined}>
      <TooltipPrimitive.Trigger
        bind:ref
        {...restProps}
        {...child === undefined ? {} : { child }}
        {...children === undefined ? {} : { children }}
        data-pointer-down={isPointerDown ? "" : undefined}
        onpointerdown={press}
        onpointerup={lift}
        onpointercancel={cancel}
        onpointerleave={leave}
        onclick={click}
      />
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
          class="z-tooltip flex items-center gap-sm rounded-tooltip border-tooltip-edge bg-tooltip px-tooltip-inline py-tooltip-block text-caption text-on-tooltip fade-motion shadow-tooltip duration-tooltip ease-tooltip android:max-medium:ease-effects macos:border windows:items-baseline windows:border windows:pbe-sm windows:backdrop-blur-menu {ANDROID_PHONE_LOOK}"
        >
          <span>{label}</span>
          {#each keys ?? [] as key (key)}
            <Kbd class={TOOLTIP_KEY}>{key}</Kbd>
          {/each}
          <TooltipPrimitive.Arrow
            class="text-tooltip android:max-medium:hidden macos:hidden windows:hidden"
          />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  </TooltipPrimitive.Provider>
{/if}
