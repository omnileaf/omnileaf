<script lang="ts">
  import type { Snippet } from "svelte";

  import { isPressOn, OUT_OF_REACH } from "#lib/series/row-reach.ts";
  import { ROW_SWIPE_MOTION } from "#lib/series/swipe-action-look.ts";

  import {
    ACT_PAST_OPEN_PX,
    type OpenAction,
    type RowSwipe,
  } from "#lib/series/row-swipe.svelte.ts";
  import { isClearlySidewaysDrag } from "#lib/series/swipe.ts";

  export interface SwipeAction {
    readonly name: string;
    readonly label: string;
    readonly words: string;
    readonly isDestructive: boolean;
    readonly act: () => void;
  }

  let {
    swipe,
    key,
    actions,
    onFullSwipe,
    children,
  }: {
    swipe: RowSwipe;
    key: string;
    actions: readonly SwipeAction[];
    onFullSwipe: () => void;
    children: Snippet;
  } = $props();

  let strip: HTMLElement | undefined = $state();
  let content: HTMLElement | undefined = $state();

  const opensOnActions: OpenAction = {
    revealPx: () => strip?.getBoundingClientRect().width ?? 0,
    actPastOpenPx: ACT_PAST_OPEN_PX,
    closedRowClearsItsActions: true,
    actsOn: isClearlySidewaysDrag,
  };

  const isOpen = $derived(swipe.sideOf(key) !== undefined);

  const rowKey = $derived(key);

  function letGoWhenGone(): () => void {
    const row = rowKey;
    return () => {
      swipe.rowGone(row);
    };
  }
</script>

<div
  {@attach letGoWhenGone}
  role="presentation"
  class="relative isolate touch-pan-y overflow-hidden bg-native-grouped-ground"
  onpointerdown={(event) => {
    if (!isPressOn(event, strip)) {
      swipe.pressed(event, key, event.currentTarget);
    }
  }}
  onpointermove={(event) => {
    swipe.moved(event);
  }}
  onpointerup={(event) => {
    if (!swipe.follows(event)) {
      return;
    }
    if (!swipe.hasPressOn(key)) {
      swipe.cancelled();
      return;
    }
    const outcome = swipe.released(opensOnActions);
    if (outcome.kind === "act" && outcome.side === "towardStart") {
      onFullSwipe();
    }
  }}
  onpointercancel={(event) => {
    if (swipe.follows(event)) {
      swipe.cancelled();
    }
  }}
  onclickcapture={(event) => {
    if (!isPressOn(event, strip)) {
      swipe.clicked(event, key);
    }
  }}
>
  <div
    bind:this={content}
    data-swiped
    class={[
      "relative bg-native-group select-none",
      swipe.isRevealed(key) && OUT_OF_REACH,
      !swipe.isDragging && ROW_SWIPE_MOTION.settle,
    ]}
    style:translate="{swipe.offsetOf(key)}px 0"
  >
    {@render children()}
  </div>
  <div
    bind:this={strip}
    class={[
      "absolute inset-e-none inset-bs-none inset-be-none z-behind flex items-center gap-native-swipe-action-gap pe-native-row-end",
      ROW_SWIPE_MOTION.actionsFade,
      !isOpen && ["opacity-0", OUT_OF_REACH],
    ]}
  >
    {#each actions as { name, label, words, isDestructive, act } (name)}
      <button
        type="button"
        aria-label={label}
        class={[
          "rounded-full px-native-swipe-action-inline text-native-row-title/native-row-title font-native-row-title tracking-native-row-title whitespace-nowrap block-native-swipe-action min-inline-native-swipe-action focus-visible:outline-2 focus-visible:-outline-offset-3 focus-visible:outline-accent active:opacity-60",
          isDestructive
            ? "bg-native-swipe-destructive text-native-on-swipe-destructive"
            : "bg-native-button-primary text-native-on-button-primary",
        ]}
        onfocus={() => {
          if (content !== undefined) {
            swipe.reveal(key, "towardStart", content, opensOnActions);
          }
        }}
        onblur={() => {
          if (swipe.isRevealed(key)) {
            swipe.close();
          }
        }}
        onclick={() => {
          swipe.close();
          act();
        }}
      >
        {words}
      </button>
    {/each}
  </div>
</div>
