<script lang="ts">
  import type { BookSection } from "#lib/ipc/bindings.ts";

  import { type NotedSeries, sectionNote } from "./section-note";

  let {
    section,
    series,
    usesStandIns,
  }: {
    section: BookSection;
    series: NotedSeries;
    usesStandIns: boolean;
  } = $props();

  const note = $derived(sectionNote(section, series, usesStandIns));
</script>

{#if note !== undefined}
  <p class="text-small text-muted">{note}</p>
{/if}
