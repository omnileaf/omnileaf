<script lang="ts">
  import type { Snippet } from "svelte";

  import type { SwipeEdge } from "#lib/ipc/bindings.ts";
  import { getLanguageSetting } from "#lib/language/language.svelte.ts";

  import { backSwipeEdge, directionOf } from "./back-swipe";
  import ScreenBehindSwipe from "./ScreenBehindSwipe.svelte";
  import type { SwipedScreen } from "./swiped-screen.svelte";

  let {
    swiped,
    isPagePanning = false,
    takenEdge = null,
    children,
  }: {
    swiped: SwipedScreen;
    isPagePanning?: boolean;
    takenEdge?: SwipeEdge | null;
    children: Snippet;
  } = $props();

  const language = getLanguageSetting();
  const shown = $derived(
    `${String(isPagePanning)} ${String(takenEdge)} ${language.resolved}`,
  );

  function edgeIn(screen: HTMLElement): SwipeEdge | null {
    const edge = backSwipeEdge(!isPagePanning, directionOf(screen));
    return edge === takenEdge ? null : edge;
  }

  $effect(() => {
    swiped.allowFor(shown, edgeIn);
  });
</script>

{#if swiped.behind !== undefined}
  <ScreenBehindSwipe {...swiped.behind} />
{/if}
<div
  bind:this={swiped.element}
  class={["fixed inset-none", swiped.look]}
  style:transform={swiped.transform}
>
  {@render children()}
</div>
