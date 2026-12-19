<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";

  import {
    LOADING_INDICATOR_SHAPES,
    LOADING_INDICATOR_VIEW_BOX,
  } from "./shapes.ts";

  let {
    size,
    label,
    class: className,
  }: { size: number; label?: string; class?: ClassValue } = $props();
</script>

<span
  aria-hidden="true"
  data-slot="loading-indicator"
  class={cn(
    "inline-grid shrink-0 text-native-progress-fill motion-safe:animate-indicator-turn android:max-medium:motion-gentle:animate-indicator-turn",
    className,
  )}
>
  {#each LOADING_INDICATOR_SHAPES as shape, step (shape)}
    <svg
      width={size}
      height={size}
      viewBox="0 0 {LOADING_INDICATOR_VIEW_BOX} {LOADING_INDICATOR_VIEW_BOX}"
      data-step={step}
      style:--indicator-step={step}
      class={[
        "col-start-1 row-start-1 motion-safe:animate-indicator-shape android:max-medium:motion-gentle:animate-indicator-shape",
        step > 0 && "opacity-0",
      ]}
    >
      <path fill="currentColor" d={shape} />
    </svg>
  {/each}
</span>
{#if label !== undefined}
  <span class="sr-only">{label}</span>
{/if}
