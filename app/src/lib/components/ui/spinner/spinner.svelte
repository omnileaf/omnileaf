<script lang="ts">
  import { LoaderCircle } from "@lucide/svelte";
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  import { ActivityIndicator } from "../activity-indicator/index.ts";

  const FULL_TURN = 100;
  const ARC = 28;
  const TRACK_GAP = 6;
  const TRACK = FULL_TURN - ARC - 2 * TRACK_GAP;
  const THINNEST_RING = 2;
  const RING_SHARE = 12;
  /** The designs fade a ring in from its inner edge, which leaves it this much thinner. */
  const FADED_EDGE = 0.4;
  const TRACK_OPACITY = 0.24;

  let {
    size,
    label,
    inButton = false,
    class: className,
  }: {
    size: number;
    label?: string;
    inButton?: boolean;
    class?: ClassValue;
  } = $props();

  const width = new WindowWidth();
  const phone = $derived(phoneOf(currentPlatform(), width.current));
  const ring = $derived(
    Math.max(THINNEST_RING, size / RING_SHARE) - FADED_EDGE,
  );
  const centre = $derived(size / 2);
  const radius = $derived((size - ring) / 2);
</script>

{#snippet circle(part: "arc" | "track", dashes: string, offset: number)}
  <circle
    data-part={part}
    cx={centre}
    cy={centre}
    r={radius}
    fill="none"
    stroke="currentColor"
    stroke-width={ring}
    stroke-opacity={part === "track" ? TRACK_OPACITY : undefined}
    stroke-dasharray={dashes}
    stroke-dashoffset={offset}
    pathLength={FULL_TURN}
    transform="rotate(-90 {centre} {centre})"
  />
{/snippet}

{#if phone === "android"}
  <svg
    width={size}
    height={size}
    viewBox="0 0 {size} {size}"
    aria-hidden="true"
    data-slot="spinner"
    class={cn(
      !inButton && "text-native-progress-fill",
      "motion-safe:animate-spin android:max-medium:motion-gentle:animate-spin",
      className,
    )}
  >
    {#if inButton}
      {@render circle(
        "track",
        `${String(TRACK)} ${String(FULL_TURN - TRACK)}`,
        -(ARC + TRACK_GAP),
      )}
    {/if}
    {@render circle("arc", `${String(ARC)} ${String(FULL_TURN - ARC)}`, 0)}
  </svg>
{:else if phone === "ios"}
  <ActivityIndicator
    {size}
    class={[!inButton && "text-native-secondary", className]}
  />
{:else}
  <LoaderCircle
    {size}
    aria-hidden="true"
    data-slot="spinner"
    class={cn("motion-safe:animate-spin", className)}
  />
{/if}
{#if label !== undefined}
  <span class="sr-only">{label}</span>
{/if}
