<script lang="ts">
  import { resolve } from "$app/paths";
  import { creatorRoute } from "#lib/library/creator-route.ts";

  let {
    name,
    page,
    seriesCount,
    from,
    linkClass,
  }: {
    name: string;
    page: string;
    seriesCount: number;
    from: string;
    linkClass: string;
  } = $props();

  const href = $derived(
    resolve(
      `/(app)/creator/[name]?${new URLSearchParams({ from }).toString()}`,
      creatorRoute(page),
    ),
  );
</script>

{#if seriesCount > 1}
  <a {href} class={linkClass}>
    {name}
  </a>
{:else}
  <span>{name}</span>
{/if}
