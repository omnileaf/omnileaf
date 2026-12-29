<script lang="ts">
  import { m } from "#lib/paraglide/messages.js";
  import { READING_MODE_NAMES } from "#lib/reader/reader-names.ts";
  import {
    newSeriesReadingMode,
    READING_MODE_CHOICES,
    type ReadingModeChoice,
  } from "#lib/reader/reading-direction.svelte.ts";
  import ChoicePage from "#lib/settings/ChoicePage.svelte";

  const newSeries = newSeriesReadingMode();
  const labels = {
    automatic: READING_MODE_NAMES.automatic(),
    leftToRight: READING_MODE_NAMES.leftToRight(),
    rightToLeft: READING_MODE_NAMES.rightToLeft(),
    longStrip: READING_MODE_NAMES.longStrip(),
  } satisfies Record<ReadingModeChoice, string>;
</script>

<ChoicePage
  title={m.reading_mode_new_series()}
  parent={{ route: "/(app)/settings/reading", title: m.reading_title() }}
  options={READING_MODE_CHOICES}
  {labels}
  hints={{ automatic: m.reading_mode_automatic_hint() }}
  chosen={newSeries.choice}
  onChoose={(choice: ReadingModeChoice) => {
    newSeries.choose(choice);
  }}
/>
