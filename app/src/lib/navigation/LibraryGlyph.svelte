<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  import NavigationIcon from "./NavigationIcon.svelte";

  let {
    size,
    fill = "none",
    ...attributes
  }: { size: number; fill?: string; class?: ClassValue } = $props();
</script>

<NavigationIcon
  section="library"
  isSelected={fill !== "none"}
  isArriving={false}
  standsAlone
  {size}
  {...attributes}
/>
