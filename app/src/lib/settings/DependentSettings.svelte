<script lang="ts">
  import { onDestroy, type Snippet, tick, untrack } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import {
    AndroidMotion,
    rearrangeTiming,
  } from "#lib/page/android-motion.svelte.ts";
  import { measurableScaleOf } from "#lib/page/shown-scale.ts";

  import { SETTINGS_REVEAL } from "./settings-reveal.ts";

  let {
    isShown,
    class: className,
    children,
  }: {
    isShown: boolean;
    class?: ClassValue;
    children: Snippet;
  } = $props();

  const phone = new AndroidPhone();
  const motion = new AndroidMotion("navigation");
  let panel: HTMLDivElement | null = $state(null);
  let wasShown = untrack(() => isShown);
  let isLeaving = $state(false);
  let moving: Animation | undefined;

  function heightNow(): number {
    const scale = panel === null ? undefined : measurableScaleOf(panel);
    return panel === null || scale === undefined
      ? 0
      : panel.getBoundingClientRect().height / scale;
  }

  function stop(): void {
    moving?.cancel();
    moving = undefined;
  }

  function move(from: number, to: number): Animation | undefined {
    if (panel === null) {
      return undefined;
    }
    const { duration, easing } = rearrangeTiming(panel);
    moving =
      duration === 0
        ? undefined
        : panel.animate(
            [
              { blockSize: `${String(from)}px`, overflow: "clip" },
              { blockSize: `${String(to)}px`, overflow: "clip" },
            ],
            { id: SETTINGS_REVEAL, duration, easing },
          );
    return moving;
  }

  async function open(from: number): Promise<void> {
    await tick();
    if (isShown) {
      move(from, heightNow());
    }
  }

  function close(from: number): void {
    const leaving = move(from, 0);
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
      const from = heightNow();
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

{#if !phone.isOn}
  {#if isShown}
    {@render children()}
  {/if}
{:else if isShown || isLeaving}
  <div bind:this={panel} inert={!isShown} class={className}>
    {@render children()}
  </div>
{/if}
