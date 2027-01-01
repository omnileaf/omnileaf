<script lang="ts">
  import type { SeriesBook, SeriesOverview } from "#lib/ipc/bindings.ts";
  import type { ShownCover } from "#lib/library/series-look.ts";
  import {
    SmartFeatures,
    setSmartFeatures,
  } from "#lib/reader/smart-features.svelte.ts";

  import {
    type ContinuePlace,
    SERIES_CONTINUE_WORDS,
  } from "./continue-card.ts";
  import ContinueCard from "./ContinueCard.svelte";

  let {
    overview,
    onFind = () => undefined,
    place = "pageOfPages",
    cover = { kind: "none" },
    isWide = false,
  }: {
    overview: SeriesOverview;
    onFind?: (book: SeriesBook) => void;
    place?: ContinuePlace;
    cover?: ShownCover;
    isWide?: boolean;
  } = $props();

  setSmartFeatures(new SmartFeatures(undefined));
</script>

<ContinueCard
  progress={overview}
  words={SERIES_CONTINUE_WORDS}
  {cover}
  coverUrl={() => ""}
  {isWide}
  {onFind}
  {place}
/>
