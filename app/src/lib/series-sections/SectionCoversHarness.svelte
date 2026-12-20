<script lang="ts">
  import { resolve } from "$app/paths";

  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import type { Selection } from "#lib/page/selection.svelte.ts";

  import SectionCovers from "./SectionCovers.svelte";
  import type { PickKey, SectionTile } from "./section-tiles";

  let {
    tiles,
    width,
    usesStandIns = false,
    justRead,
    selection,
    onNotConnected,
  }: {
    tiles: readonly SectionTile[];
    width: number;
    usesStandIns?: boolean;
    justRead?: SeriesBook["id"];
    selection?: Selection<PickKey> | undefined;
    onNotConnected?: ((book: SeriesBook) => void) | undefined;
  } = $props();
</script>

<div style:inline-size="{width}px">
  <SectionCovers
    {tiles}
    label="Volumes"
    isComplete
    onNearEnd={() => undefined}
    {usesStandIns}
    {justRead}
    volumePage={(volume) =>
      resolve("/(app)/series/[id]/volume/[volume]", {
        id: "harness",
        volume: String(volume),
      })}
    {selection}
    {onNotConnected}
  />
</div>
