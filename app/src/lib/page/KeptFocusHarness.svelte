<script lang="ts">
  import { keepFocusThrough } from "./kept-focus.svelte.ts";

  let { isWide }: { isWide: boolean } = $props();

  keepFocusThrough(() => isWide);
</script>

<button type="button">Steady</button>
{#if isWide}
  <div inert><button type="button">Choose all</button></div>
  <button type="button">Choose all</button>
  <button type="button">Cancel</button>
{:else}
  <button type="button" aria-label="Cancel">x</button>
  <button type="button" aria-label="Choose all">=</button>
  <button type="button" aria-label="Swap">/</button>
{/if}
