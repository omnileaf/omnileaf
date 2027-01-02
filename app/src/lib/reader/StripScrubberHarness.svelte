<script lang="ts">
  import StripScrubber from "./StripScrubber.svelte";
  import { makesToastRoom } from "./toast-room.ts";

  let {
    progress,
    shown = 40,
    barHeight = 140,
    onScrub = nothing,
    onSeek = nothing,
  }: {
    progress: number;
    shown?: number;
    barHeight?: number;
    onScrub?: (along: number) => void;
    onSeek?: (index: number) => void;
  } = $props();

  const LAST_PAGE = 63;

  function pageAlong(along: number): number {
    return Math.round(along * LAST_PAGE);
  }

  function nothing(): void {}
</script>

<main class="fixed inset-none">
  <StripScrubber
    {progress}
    {shown}
    count={64}
    position="41 / 64"
    {onScrub}
    {onSeek}
    {pageAlong}
    onSliderHeld={nothing}
  />
  <div
    class="pointer-events-none absolute inset-x-none inset-be-none"
    style:height="{barHeight}px"
    {@attach makesToastRoom}
  ></div>
</main>
