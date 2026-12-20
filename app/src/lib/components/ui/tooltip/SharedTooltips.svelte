<script lang="ts">
  import { Tooltip as TooltipPrimitive } from "bits-ui";
  import { type Snippet, untrack } from "svelte";

  import { shareTooltips } from "./shared-tooltips.ts";

  let { isShared, children }: { isShared: boolean; children: Snippet } =
    $props();

  const shares = untrack(() => isShared);

  if (shares) {
    shareTooltips();
  }
</script>

{#if shares}
  <TooltipPrimitive.Provider ignoreNonKeyboardFocus>
    {@render children()}
  </TooltipPrimitive.Provider>
{:else}
  {@render children()}
{/if}
