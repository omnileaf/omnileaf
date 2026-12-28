<script lang="ts">
  import { getAnimationsSetting } from "#lib/appearance/animations.svelte.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
  import { phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { canSlidePageTurn, slideTiming } from "./page-flight.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import { SHEET_ROW, SHEET_ROW_LABEL } from "./sheet-row-look.ts";
  import type { PageTurnStyle } from "./reader-settings.svelte.ts";
  import type { ReadingDirection } from "./reading-direction.svelte.ts";

  let {
    speed,
    direction,
    isRow = false,
  }: {
    speed: PageTurnStyle;
    direction: ReadingDirection;
    isRow?: boolean;
  } = $props();

  const chrome = getReaderChrome();
  const animations = getAnimationsSetting();
  const phone = $derived(phoneOf(chrome.platform, chrome.width));
  const incomingSide = $derived(direction === "rightToLeft" ? "-100%" : "100%");
  const outgoingSide = $derived(direction === "rightToLeft" ? "100%" : "-100%");

  const motion = $derived({
    speed,
    direction,
    phone,
    canSlide: canSlidePageTurn(speed, animations, phone),
  });

  let track: HTMLDivElement | undefined = $state();
  let shown: "first" | "second" = $state("first");
  const other = $derived(shown === "first" ? "second" : "first");
  let flight: { animation: Animation; motion: typeof motion } | undefined;

  function replay(): void {
    flight?.animation.cancel();
    flight = undefined;
    shown = other;
    if (track === undefined || !motion.canSlide) {
      return;
    }
    const timing = slideTiming(
      track,
      {
        start: "fromRest",
        settle: motion.phone === "android" ? "spring" : "curve",
      },
      motion.speed,
    );
    if (timing.duration > 0) {
      flight = {
        animation: track.animate(
          [{ translate: incomingSide }, { translate: "none" }],
          timing,
        ),
        motion,
      };
    }
  }

  $effect(() => {
    const current = motion;
    return () => {
      if (flight?.motion === current) {
        flight.animation.cancel();
        flight = undefined;
      }
    };
  });
</script>

{#snippet miniature(page: typeof shown)}
  <div
    class={[
      "grid gap-2xs rounded-control border border-border bg-card p-xs block-2xl inline-xl",
      page === "first" ? "content-start" : "content-end",
    ]}
  >
    <div
      class={[
        "rounded-full bg-muted block-2xs",
        page === "second" && "inline-2/3",
      ]}
    ></div>
    <div
      class={[
        "rounded-full bg-muted block-2xs",
        page === "first" && "inline-2/3",
      ]}
    ></div>
  </div>
{/snippet}

{#snippet preview()}
  <div
    aria-hidden="true"
    data-page-turn-preview
    class="overflow-hidden rounded-control border border-border bg-chip block-3xl inline-3xl"
  >
    <div bind:this={track} class="relative block-full inline-full">
      <div
        class="absolute inset-none grid place-items-center"
        style:translate={outgoingSide}
      >
        {@render miniature(other)}
      </div>
      <div class="absolute inset-none grid place-items-center">
        {@render miniature(shown)}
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
{/snippet}

{#if isRow}
  <button
    type="button"
    class={[SHEET_ROW, "text-start inline-full", ROW_FOCUS_RING]}
    onclick={replay}
  >
    <span class={SHEET_ROW_LABEL}>{m.reader_page_turn_replay()}</span>
    {@render preview()}
  </button>
{:else}
  <div class="col-span-full flex flex-wrap items-center justify-end gap-sm">
    {@render preview()}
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
{/if}
