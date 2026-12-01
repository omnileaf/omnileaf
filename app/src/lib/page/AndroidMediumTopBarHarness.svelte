<script lang="ts">
  import { resolve } from "$app/paths";

  import AndroidMediumTopBar from "./AndroidMediumTopBar.svelte";

  let { title, subtitle }: { title: string; subtitle?: string | undefined } =
    $props();
</script>

<main
  class="flex flex-col overflow-y-auto ps-page-start pe-page-end pbs-page-top block-dvh"
>
  <AndroidMediumTopBar
    {title}
    {subtitle}
    back={{ href: resolve("/(app)"), label: "Back to Sample Series 04" }}
  />
  <div class="shrink-0 block-dvh"></div>
</main>
