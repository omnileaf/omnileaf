<script lang="ts">
  import type { Snippet } from "svelte";

  import { currentPlatform } from "#lib/page/platform.ts";

  import { coverTileLook } from "./cover-tile";

  let {
    isOn,
    children,
    badges,
  }: { isOn: boolean; children: Snippet; badges?: Snippet } = $props();

  const look = coverTileLook(currentPlatform()).notConnected;
  const dimsBadgesWithCover =
    look?.dimsBadgesApart !== true && look?.dimsOnlyCover !== true;
</script>

{#if isOn && look !== undefined}
  <span data-slot="cover-dim" class={["absolute inset-none", look.dim]}>
    {@render children()}
    {#if dimsBadgesWithCover}
      {@render badges?.()}
    {/if}
  </span>
  {#if look.dimsBadgesApart === true && badges !== undefined}
    <span data-slot="badges-dim" class={["absolute inset-none", look.dim]}>
      {@render badges()}
    </span>
  {:else if look.dimsOnlyCover === true}
    {@render badges?.()}
  {/if}
{:else}
  {@render children()}
  {@render badges?.()}
{/if}
