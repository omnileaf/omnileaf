<script lang="ts">
  import { resolve } from "$app/paths";

  import AndroidTopAppBar from "./AndroidTopAppBar.svelte";

  let {
    title,
    subtitle,
    size,
  }: {
    title: string;
    subtitle?: string | undefined;
    size?: "small" | "medium" | undefined;
  } = $props();

  const back = { href: resolve("/(app)"), label: "Back to Sample Series 04" };
</script>

<main
  class="flex flex-col overflow-y-auto ps-page-start pe-page-end pbs-page-top block-dvh"
>
  {#if size === "small"}
    <AndroidTopAppBar {title} {back} size="small" />
  {:else}
    <AndroidTopAppBar {title} {subtitle} {back} />
  {/if}
  <div class="shrink-0 block-dvh"></div>
</main>
