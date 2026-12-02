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
</script>

<main
  class="flex flex-col overflow-y-auto ps-page-start pe-page-end pbs-page-top block-dvh"
>
  <AndroidTopAppBar
    {title}
    {subtitle}
    {size}
    back={{ href: resolve("/(app)"), label: "Back to Sample Series 04" }}
  />
  <div class="shrink-0 block-dvh"></div>
</main>
