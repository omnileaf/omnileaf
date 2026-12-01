<script lang="ts">
  import type { LibraryGrouping } from "#lib/ipc/bindings.ts";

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

  const COUNT_LINE =
    "text-small text-muted max-medium:text-native-collection-count/native-collection-count max-medium:font-native-collection-count max-medium:tracking-native-collection-count in-toolbar:truncate";
</script>

{#if count === undefined}
  <p aria-hidden="true" data-slot="series-count" class={COUNT_LINE}>&nbsp;</p>
{:else}
  <p data-slot="series-count" class={COUNT_LINE}>
    {seriesCountText({ count, hidden, groupBy })}
  </p>
{/if}
