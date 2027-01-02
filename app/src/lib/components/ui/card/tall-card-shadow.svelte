<script lang="ts">
  import type { Snippet } from "svelte";

  import { currentPlatform } from "#lib/page/platform.ts";

  const TALL_FROM_ROWS = 8;

  let {
    rows,
    children,
  }: {
    rows: number;
    children: Snippet<[shadow: string]>;
  } = $props();

  const isLinux = currentPlatform() === "linux";
  const isTall = $derived(rows >= TALL_FROM_ROWS);
</script>

{#if isLinux}
  <div class="relative isolate">
    {#if isTall}
      <div aria-hidden="true" class="tall-card-shadow"></div>
    {/if}
    {@render children(isTall ? "linux:shadow-none" : "linux:shadow-card-rest")}
  </div>
{:else}
  {@render children("")}
{/if}
