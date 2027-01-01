<script lang="ts">
  import type { BookSection } from "#lib/ipc/bindings.ts";

  import { type NotedSeries, sectionNote } from "./section-note";

  let {
    section,
    series,
    usesStandIns,
    hasGapTiles,
  }: {
    section: BookSection;
    series: NotedSeries;
    usesStandIns: boolean;
    hasGapTiles: boolean;
  } = $props();

  const note = $derived(
    sectionNote(section, series, usesStandIns, hasGapTiles),
  );
</script>

{#if note !== undefined}
  <p class="text-small text-muted">{note}</p>
{/if}
