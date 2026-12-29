<script lang="ts">
  import type { Snippet } from "svelte";

  import { currentPlatform } from "#lib/page/platform.ts";

  import GroupedGround from "./GroupedGround.svelte";

  let { children }: { children: Snippet } = $props();

  const isIos = currentPlatform() === "ios";
</script>

{#if isIos}
  <GroupedGround>{@render children()}</GroupedGround>
{:else}
  {@render children()}
{/if}
