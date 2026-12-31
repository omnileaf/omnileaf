<script lang="ts">
  /** Fades the page out under an iPhone's floating lower bar, as iOS does at the edge of what scrolls. */
  const { isShown }: { isShown: boolean } = $props();
</script>

<div
  aria-hidden="true"
  data-reader-bar-shade={isShown ? "shown" : "hidden"}
  class="pointer-events-none reader-bottom-shade absolute inset-x-none inset-be-none"
></div>
