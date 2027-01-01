<script lang="ts">
  import type { Snippet } from "svelte";

  import { currentPlatform } from "#lib/page/platform.ts";

  let { children }: { children: Snippet } = $props();

  /** Chromium restyles everything beside a menu's shield whenever something comes or goes there, which on a page is all of it, so Android's shield and menu are alone in a box that draws nothing. */
  const standsApart = currentPlatform() === "android";
</script>

{#if standsApart}
  <div class="contents">{@render children()}</div>
{:else}
  {@render children()}
{/if}
