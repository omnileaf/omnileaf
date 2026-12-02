<script lang="ts">
  import type { LibraryGrouping } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { NATIVE_TOP_BAR } from "#lib/page/top-bar.ts";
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

  const width = new WindowWidth();
  const countLook = $derived([
    width.current === "compact" ? NATIVE_TOP_BAR.countLine : "text-small",
    "text-muted in-toolbar:truncate",
  ]);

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
  <p aria-hidden="true" data-slot="series-count" class={countLook}>&nbsp;</p>
{:else}
  <p data-slot="series-count" class={countLook}>
    {NAMED_GROUPINGS[groupBy]?.({ series: shown }) ?? shown}
  </p>
{/if}
