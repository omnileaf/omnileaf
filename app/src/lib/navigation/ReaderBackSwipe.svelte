<script lang="ts">
  import type { Snippet } from "svelte";

  import type { SwipeEdge } from "#lib/ipc/bindings.ts";
  import { getLanguageSetting } from "#lib/language/language.svelte.ts";

  import { getAndroidBackPreview } from "./android-back-preview.svelte";
  import AndroidBackLayers from "./AndroidBackLayers.svelte";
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

  const androidBack = getAndroidBackPreview();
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
<AndroidBackLayers preview={androidBack} coversFrame />
<div
  bind:this={swiped.element}
  class={[
    "fixed inset-none",
    swiped.look,
    androidBack.mainTransform !== undefined && "overflow-clip bg-background",
    androidBack.isLifted && "shadow-native-back-preview-lift",
  ]}
  style:transform={androidBack.mainTransform ?? swiped.transform}
  style:border-radius={androidBack.mainTransform === undefined
    ? undefined
    : `${String(androidBack.cornerPx)}px`}
  style:transition={androidBack.mainTransition}
>
  {@render children()}
</div>
