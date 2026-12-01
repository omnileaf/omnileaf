<script lang="ts">
  import type { LibraryGrouping } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";

  const NAMED_GROUPINGS: Partial<
    Record<LibraryGrouping, (inputs: { series: string }) => string>
  > = {
    creator: m.library_series_by_creator,
  };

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

  function countLine(known: number): string {
    return known === 0
      ? m.library_no_series()
      : m.library_series_count({ count: known });
  }

  const series = $derived(count === undefined ? "" : countLine(count));
  const shown = $derived(
    hidden === 0
      ? series
      : m.library_series_and_hidden({
          series,
          hidden: m.library_hidden_count({ count: hidden }),
        }),
  );
</script>

{#if count === undefined}
  <p aria-hidden="true" data-slot="series-count" class={COUNT_LINE}>&nbsp;</p>
{:else}
  <p data-slot="series-count" class={COUNT_LINE}>
    {NAMED_GROUPINGS[groupBy]?.({ series: shown }) ?? shown}
  </p>
{/if}
