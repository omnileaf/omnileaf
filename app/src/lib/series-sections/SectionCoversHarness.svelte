<script lang="ts">
  import { resolve } from "$app/paths";

  import type { Selection } from "#lib/page/selection.svelte.ts";

  import SectionCovers from "./SectionCovers.svelte";
  import type { PickKey, SectionTile } from "./section-tiles";

  let {
    tiles,
    width,
    usesStandIns = false,
    selection,
  }: {
    tiles: readonly SectionTile[];
    width: number;
    usesStandIns?: boolean;
    selection?: Selection<PickKey> | undefined;
  } = $props();
</script>

<div style:inline-size="{width}px">
  <SectionCovers
    {tiles}
    label="Volumes"
    isComplete
    onNearEnd={() => undefined}
    {usesStandIns}
    volumePage={(volume) =>
      resolve("/(app)/series/[id]/volume/[volume]", {
        id: "harness",
        volume: String(volume),
      })}
    {selection}
  />
</div>
