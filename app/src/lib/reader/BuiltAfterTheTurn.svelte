<script lang="ts">
  import { onMount, type Snippet, untrack } from "svelte";

  let {
    isNeeded,
    children,
  }: {
    isNeeded: boolean;
    children: Snippet;
  } = $props();

  let isBuilt = $state(untrack(() => isNeeded));

  $effect.pre(() => {
    isBuilt ||= isNeeded;
  });

  /** The first frame is the turn's own, and building a whole screen in it would hold the turn up. */
  function buildInTheFrameAfterNext(): () => void {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        isBuilt = true;
      });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }

  onMount(buildInTheFrameAfterNext);
</script>

{#if isBuilt || isNeeded}
  {@render children()}
{/if}
