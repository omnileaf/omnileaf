<script lang="ts">
  import { onDestroy } from "svelte";

  import { getAnimationsSetting } from "#lib/appearance/animations.svelte.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { canSlidePageTurn, slideTiming } from "./page-flight.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import type { PageTurnStyle } from "./reader-settings.svelte.ts";
  import type { ReadingDirection } from "./reading-direction.svelte.ts";

  let {
    speed,
    direction,
  }: { speed: PageTurnStyle; direction: ReadingDirection } = $props();

  const chrome = getReaderChrome();
  const animations = getAnimationsSetting();
  const phone = $derived(phoneOf(chrome.platform, chrome.width));
  const canSlide = $derived(canSlidePageTurn(speed, animations, phone));
  const incomingSide = $derived(direction === "rightToLeft" ? "-100%" : "100%");
  const outgoingSide = $derived(direction === "rightToLeft" ? "100%" : "-100%");

  let track: HTMLDivElement | undefined = $state();
  let hasTurned = $state(false);
  let flight: Animation | undefined;

  function replay(): void {
    flight?.cancel();
    hasTurned = true;
    if (track === undefined || !canSlide) {
      return;
    }
    const timing = slideTiming(
      track,
      { start: "fromRest", settle: phone === "android" ? "spring" : "curve" },
      speed,
    );
    if (timing.duration > 0) {
      flight = track.animate(
        [{ translate: incomingSide }, { translate: "none" }],
        timing,
      );
    }
  }

  $effect(() => {
    if (!canSlide) {
      flight?.cancel();
    }
  });

  onDestroy(() => flight?.cancel());
</script>

<div class="col-span-full flex flex-wrap items-center justify-end gap-sm">
  <div
    aria-hidden="true"
    data-page-turn-preview
    class="overflow-hidden rounded-control border border-border bg-chip block-3xl inline-3xl"
  >
    <div
      bind:this={track}
      class="relative block-full inline-full"
      style:translate={hasTurned ? undefined : incomingSide}
    >
      <div
        class="absolute inset-none grid place-items-center"
        style:translate={outgoingSide}
      >
        <div
          class="grid content-start gap-2xs rounded-control border border-border bg-card p-xs block-2xl inline-xl"
        >
          <div class="rounded-full bg-muted block-2xs"></div>
          <div class="rounded-full bg-muted block-2xs inline-2/3"></div>
        </div>
      </div>
      <div class="absolute inset-none grid place-items-center">
        <div
          class="grid content-end gap-2xs rounded-control border border-border bg-card p-xs block-2xl inline-xl"
        >
          <div class="rounded-full bg-muted block-2xs inline-2/3"></div>
          <div class="rounded-full bg-muted block-2xs"></div>
        </div>
      </div>
      {#if phone === "android"}
        <div
          class="absolute inset-none grid place-items-center"
          style:translate={incomingSide}
        >
          <div
            class="rounded-control border border-border bg-card block-2xl inline-xl"
          ></div>
        </div>
      {/if}
    </div>
  </div>
  <Button
    type="button"
    variant="outline"
    size="small"
    class="wrap-anywhere whitespace-normal max-inline-full min-inline-none touch:min-block-touch-target"
    onclick={replay}
  >
    {m.reader_page_turn_replay()}
  </Button>
</div>
