<script lang="ts">
  import type { Snippet } from "svelte";

  import { isPressOn, OUT_OF_REACH } from "#lib/series/row-reach.ts";
  import { ROW_SWIPE_MOTION } from "#lib/series/swipe-action-look.ts";

  import { m } from "#lib/paraglide/messages.js";
  import {
    ACT_PAST_OPEN_PX,
    type OpenAction,
    type RowSwipe,
  } from "#lib/series/row-swipe.svelte.ts";
  import { isClearlySidewaysDrag } from "#lib/series/swipe.ts";

  let {
    swipe,
    key,
    label,
    onRemove,
    children,
  }: {
    swipe: RowSwipe;
    key: string;
    label: string;
    /** Settles once the row is gone or stays after all, and the row takes no swipe or tap until then. */
    onRemove: () => Promise<void>;
    children: Snippet;
  } = $props();

  let actions: HTMLElement | undefined = $state();
  let content: HTMLElement | undefined = $state();
  let isRemoving = $state(false);

  const opensOnRemove: OpenAction = {
    revealPx: () => actions?.getBoundingClientRect().width ?? 0,
    actPastOpenPx: ACT_PAST_OPEN_PX,
    closedRowClearsItsActions: true,
  };

  const isOpen = $derived(swipe.sideOf(key) !== undefined);

  async function remove(): Promise<void> {
    if (isRemoving) {
      return;
    }
    isRemoving = true;
    try {
      await onRemove();
    } finally {
      isRemoving = false;
    }
  }

  function released(event: PointerEvent): void {
    if (swipe.isDragging || isRemoving) {
      event.stopPropagation();
    }
    if (swipe.follows(event) && swipe.released(opensOnRemove).kind === "act") {
      void remove();
    }
  }

  function clicked(event: MouseEvent): void {
    if (isRemoving) {
      event.preventDefault();
      event.stopPropagation();
    } else if (!isPressOn(event, actions)) {
      swipe.clicked(event, key);
    }
  }

  function letGoWhenGone(): () => void {
    const row = key;
    return () => {
      swipe.rowGone(row);
    };
  }
</script>

<div
  role="presentation"
  class="relative isolate touch-pan-y overflow-hidden bg-native-grouped-ground"
  onpointerdown={(event) => {
    if (!isRemoving && !isPressOn(event, actions)) {
      swipe.pressed(event, key, event.currentTarget);
    }
  }}
  onpointermove={(event) => {
    swipe.moved(event, isClearlySidewaysDrag);
  }}
  onpointerupcapture={released}
  onpointercancel={(event) => {
    if (swipe.follows(event)) {
      swipe.cancelled();
    }
  }}
  onclickcapture={clicked}
  {@attach letGoWhenGone}
>
  <div
    bind:this={content}
    data-swiped
    class={[
      "relative bg-native-group select-none",
      isOpen && "rounded-full",
      swipe.isRevealed(key) && OUT_OF_REACH,
      !swipe.isDragging && ROW_SWIPE_MOTION.settle,
    ]}
    style:translate="{swipe.offsetOf(key)}px 0"
  >
    {@render children()}
  </div>
  <div
    bind:this={actions}
    class={[
      "absolute inset-e-none inset-bs-none inset-be-none z-behind flex ps-native-swipe-action-gap pe-native-row-end",
      ROW_SWIPE_MOTION.actionsFade,
      !isOpen && ["opacity-0", OUT_OF_REACH],
    ]}
  >
    <button
      type="button"
      aria-label={label}
      class="rounded-full bg-native-swipe-destructive px-native-swipe-action-inline text-native-row-title/native-row-title font-native-row-title tracking-native-row-title whitespace-nowrap text-native-on-swipe-destructive min-inline-native-swipe-action focus-visible:outline-2 focus-visible:-outline-offset-3 focus-visible:outline-accent active:opacity-60"
      onfocus={() => {
        if (content !== undefined) {
          swipe.reveal(key, "towardStart", content, opensOnRemove);
        }
      }}
      onblur={() => {
        if (swipe.isRevealed(key)) {
          swipe.close();
        }
      }}
      onclick={() => {
        swipe.close();
        void remove();
      }}
    >
      {m.library_remove_folder_swipe()}
    </button>
  </div>
</div>
