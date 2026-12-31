<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";

  const SPOKES = 8;
  const VIEW_BOX = 60;
  const FAINTER_EACH = 0.12;

  let { size, class: className }: { size: number; class?: ClassValue } =
    $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 {VIEW_BOX} {VIEW_BOX}"
  aria-hidden="true"
  data-slot="activity-indicator"
  class={cn("shrink-0 motion-safe:animate-activity", className)}
>
  {#each { length: SPOKES }, spoke (spoke)}
    <rect
      x="26"
      y="0"
      width="8"
      height="20"
      rx="4"
      fill="currentColor"
      opacity={1 - spoke * FAINTER_EACH}
      transform="rotate({(-360 / SPOKES) * spoke} {VIEW_BOX / 2} {VIEW_BOX /
        2})"
    />
  {/each}
</svg>
