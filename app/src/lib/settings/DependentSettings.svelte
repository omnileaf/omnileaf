<script lang="ts">
  import { onDestroy, type Snippet, tick, untrack } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import type { AnimationGroup } from "#lib/appearance/animations.svelte.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { lookWidth } from "#lib/page/look-width.ts";
  import {
    AndroidMotion,
    rearrangeTiming,
  } from "#lib/page/android-motion.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { measurableScaleOf } from "#lib/page/shown-scale.ts";

  import { SETTINGS_REVEAL } from "./settings-reveal.ts";

  let {
    isShown,
    group = "navigation",
    isDivided = false,
    class: className,
    children,
  }: {
    isShown: boolean;
    group?: AnimationGroup;
    isDivided?: boolean;
    class?: ClassValue;
    children: Snippet;
  } = $props();

  /** A column that draws a line under each setting reaches only its own children, not the ones this wrapper stands around. */
  const LINED = "divide-through";

  const phone = new AndroidPhone(lookWidth());
  const isOnAndroid = currentPlatform() === "android";
  const motion = new AndroidMotion(untrack(() => group));
  let panel: HTMLDivElement | null = $state(null);
  let wasShown = untrack(() => isShown);
  let isLeaving = $state(false);
  let moving: Animation | undefined;

  interface Room {
    readonly height: number;
    readonly gapTaken: number;
  }

  function gapAround(): number {
    const column = panel?.parentElement;
    const gap =
      column == null
        ? Number.NaN
        : Number.parseFloat(getComputedStyle(column).rowGap);
    return Number.isNaN(gap) ? 0 : gap;
  }

  function roomNow(): Room | undefined {
    const scale = panel === null ? undefined : measurableScaleOf(panel);
    return panel === null || scale === undefined
      ? undefined
      : {
          height: panel.getBoundingClientRect().height / scale,
          gapTaken: -Number.parseFloat(getComputedStyle(panel).marginBlockEnd),
        };
  }

  /** How the panel takes up its room, a closed one giving back the gap its column puts beside it. */
  function frameOf({ height, gapTaken }: Room): Keyframe {
    return {
      blockSize: `${String(height)}px`,
      marginBlockEnd: `${String(-gapTaken)}px`,
      overflowY: "clip",
    };
  }

  function closed(): Room {
    return { height: 0, gapTaken: gapAround() };
  }

  function stop(): void {
    moving?.cancel();
    moving = undefined;
  }

  function move(from: Room | undefined, to: Room): Animation | undefined {
    if (panel === null) {
      return undefined;
    }
    const { duration, easing } = rearrangeTiming(panel);
    moving =
      duration === 0
        ? undefined
        : panel.animate([frameOf(from ?? closed()), frameOf(to)], {
            id: SETTINGS_REVEAL,
            duration,
            easing,
          });
    return moving;
  }

  async function open(from: Room | undefined): Promise<void> {
    await tick();
    const to = roomNow();
    if (isShown && to !== undefined) {
      move(from, to);
    }
  }

  function close(from: Room | undefined): void {
    const leaving = move(from, closed());
    if (leaving === undefined) {
      isLeaving = false;
      return;
    }
    leaving.onfinish = () => {
      isLeaving = false;
    };
  }

  $effect.pre(() => {
    const shows = isShown;
    untrack(() => {
      if (shows === wasShown) {
        return;
      }
      wasShown = shows;
      const from = roomNow();
      stop();
      isLeaving = !shows && motion.allowed === "moves";
      if (motion.allowed !== "moves") {
        return;
      }
      if (shows) {
        void open(from);
      } else {
        close(from);
      }
    });
  });

  onDestroy(stop);
</script>

{#if !isOnAndroid}
  {#if isShown}
    {@render children()}
  {/if}
{:else if isShown || isLeaving}
  <div
    bind:this={panel}
    data-dependent-settings
    inert={!isShown}
    class={phone.isOn ? className : ["contents", isDivided && LINED]}
  >
    {@render children()}
  </div>
{/if}
