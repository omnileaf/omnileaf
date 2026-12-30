<script lang="ts">
  import type { Snippet } from "svelte";

  import Badge from "./badge.svelte";

  let {
    count,
    children,
  }: {
    /** What the count says, or undefined where there is nothing to count. */
    count: string | undefined;
    children: Snippet;
  } = $props();
</script>

<span class="relative -mx-sm flex px-sm">
  {@render children()}
  {#if count !== undefined}
    <span
      class="absolute inset-e-none -inset-bs-2xs flex items-end block-lg min-inline-1/2"
    >
      <Badge look="android-count" aria-hidden="true" class="shrink-0">
        {count}
      </Badge>
    </span>
  {/if}
</span>
