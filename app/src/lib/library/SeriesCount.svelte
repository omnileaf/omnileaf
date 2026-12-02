<script lang="ts">
  import type { LibraryGrouping } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { NATIVE_TOP_BAR } from "#lib/page/top-bar.ts";

  import { seriesCountText } from "./series-count-text.ts";

  let {
    count,
    hidden = 0,
    groupBy = "none",
  }: {
    count: number | undefined;
    hidden?: number;
    groupBy?: LibraryGrouping;
  } = $props();

  const width = new WindowWidth();
  const countLook = $derived([
    width.current === "compact" ? NATIVE_TOP_BAR.countLine : "text-small",
    "text-muted in-toolbar:truncate",
  ]);
</script>

{#if count === undefined}
  <p aria-hidden="true" data-slot="series-count" class={countLook}>&nbsp;</p>
{:else}
  <p data-slot="series-count" class={countLook}>
    {seriesCountText({ count, hidden, groupBy })}
  </p>
{/if}
