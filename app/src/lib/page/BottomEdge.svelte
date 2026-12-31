<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  /** Fades a page out into its own ground around the bar an iPhone floats over its bottom. */
  const { class: className }: { class?: ClassValue } = $props();
</script>

<div
  aria-hidden="true"
  data-bottom-edge
  class={[
    "pointer-events-none fixed inset-x-none inset-be-none scroll-edge-bottom",
    className,
  ]}
></div>
