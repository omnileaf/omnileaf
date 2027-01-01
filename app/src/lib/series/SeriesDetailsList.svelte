<script lang="ts">
  import type { Snippet } from "svelte";

  import type {
    SeriesCreator,
    SeriesDetailSources,
    SeriesOverview,
  } from "#lib/ipc/bindings.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";

  import { roleWordsWording } from "./creator-role.ts";
  import CreatorNames from "./CreatorNames.svelte";
  import { creatorsByJointWords, creatorsByWord } from "./credits.ts";
  import { detailedChapters, detailedVolumes } from "./detail-numbering.ts";
  import { type SourceLine, sourceLine } from "./detail-source.ts";

  let {
    overview,
    creators,
    usesStandIns,
    sources,
    hasOrderLineAbove,
    ref = $bindable(),
  }: {
    overview: SeriesOverview;
    creators: readonly SeriesCreator[];
    usesStandIns: boolean;
    sources?: SeriesDetailSources | undefined;
    hasOrderLineAbove: boolean;
    ref?: HTMLElement | undefined;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const phone = $derived(phoneOf(platform, width.current));
  const isAndroidPhone = $derived(phone === "android");

  const hasOneLineFacts = platform === "linux";
  const credits = $derived(
    hasOneLineFacts
      ? creatorsByJointWords(creators)
      : creatorsByWord(creators).map(({ word, creators: people }) => ({
          words: word === null ? [] : [word],
          creators: people,
        })),
  );
  const titleSource = $derived(sourceLine(sources?.title));
  const peopleSource = $derived(sourceLine(sources?.creators));
  const yearSource = $derived(sourceLine(sources?.year));
  const volumesSource = $derived(sourceLine(sources?.volumes));
  const chaptersSource = $derived(sourceLine(sources?.chapters));
  const formatSource = $derived(sourceLine(sources?.format));

  const volumes = $derived(
    isAndroidPhone
      ? detailedVolumes(overview.numbering?.volumes, overview.missingVolumes)
      : undefined,
  );
  const chapters = $derived(
    isAndroidPhone
      ? detailedChapters(overview.numbering?.looseChapters, overview.lastVolume)
      : undefined,
  );

  const SOURCE_ICON_SIZE = 14;
  const ROW =
    "contents ios:flex ios:flex-col ios:justify-center ios:py-native-row-block ios:ps-native-row-start ios:pe-native-row-end ios:min-block-native-row-two android:max-medium:flex android:max-medium:flex-col android:max-medium:justify-center android:max-medium:py-native-row-block android:max-medium:ps-native-row-start android:max-medium:pe-native-row-end android:max-medium:min-block-native-row-two";
  const TERM =
    "text-muted android:max-medium:text-native-row-title/native-row-title android:max-medium:font-native-row-title android:max-medium:tracking-native-row-title android:max-medium:text-foreground ios:text-native-row-subtitle";
  const VALUE =
    "android:max-medium:text-native-row-subtitle android:max-medium:tracking-native-row-subtitle android:max-medium:text-muted ios:text-native-row-title/native-row-title ios:font-native-row-title ios:tracking-native-row-title";
</script>

{#snippet source(line: SourceLine)}
  <span
    class="block text-caption text-muted android:text-native-group-footer/native-group-footer android:tracking-native-group-footer android:max-medium:mbs-2xs android:max-medium:flex android:max-medium:items-center android:max-medium:gap-xs"
  >
    {#if isAndroidPhone}
      <Icon name={line.icon} size={SOURCE_ICON_SIZE} />
    {/if}
    {line.words}
  </span>
{/snippet}

{#snippet sourced(line: SourceLine | undefined, fact: Snippet)}
  {#if line === undefined}
    {@render fact()}
  {:else if hasOneLineFacts}
    <Tooltip label={line.words} align="start">
      {#snippet child({ props })}
        <span {...props} tabindex="-1">{@render fact()}</span>
      {/snippet}
    </Tooltip>
    <span class="sr-only">{line.words}</span>
  {:else}
    {@render fact()}
    {@render source(line)}
  {/if}
{/snippet}

{#snippet yearRow()}
  {#if overview.year !== null}
    <div class={ROW}>
      <dt class={TERM}>{m.series_detail_year()}</dt>
      <dd class={VALUE}>
        {#snippet year()}{overview.year}{/snippet}
        {@render sourced(yearSource, year)}
      </dd>
    </div>
  {/if}
{/snippet}

<div
  bind:this={ref}
  tabindex="-1"
  class="outline-none linux:@container linux:text-small"
>
  {#if hasOrderLineAbove}
    <p
      class="ps-native-row-start pe-native-row-start pbe-sm text-native-row-subtitle tracking-native-row-subtitle text-muted"
    >
      {m.series_detail_order()}
    </p>
  {/if}
  <dl
    class="grid grid-cols-details items-baseline gap-x-md gap-y-sm text-small ios:row-rules ios:flex ios:flex-col ios:items-stretch ios:gap-none android:max-medium:flex android:max-medium:flex-col android:max-medium:items-stretch android:max-medium:gap-none linux:facts-stacked:grid-cols-1 linux:facts-stacked:gap-y-2xs"
  >
    <div class={ROW}>
      <dt class={TERM}>{m.series_detail_title()}</dt>
      <dd class={["wrap-anywhere", VALUE]}>
        {#snippet title()}{overview.title}{/snippet}
        {@render sourced(titleSource, title)}
      </dd>
    </div>
    {#if isAndroidPhone}
      {@render yearRow()}
    {/if}
    {#each credits as { words, creators: people } (words.join())}
      <div class={ROW}>
        <dt class={TERM}>
          {words.length === 0 ? m.series_detail_by() : roleWordsWording(words)}
        </dt>
        <dd class={["wrap-anywhere", VALUE]}>
          {#snippet names()}
            <CreatorNames
              creators={people}
              from={overview.id}
              {usesStandIns}
              isPlain={platform === "ios"}
            />
          {/snippet}
          {@render sourced(peopleSource, names)}
        </dd>
      </div>
    {/each}
    {#if !isAndroidPhone}
      {@render yearRow()}
    {/if}
    {#if volumes !== undefined}
      <div class={ROW}>
        <dt class={TERM}>{m.series_section_volumes()}</dt>
        <dd class={["wrap-anywhere", VALUE]}>
          {volumes}
          {#if volumesSource !== undefined}
            {@render source(volumesSource)}
          {/if}
        </dd>
      </div>
    {/if}
    {#if chapters !== undefined}
      <div class={ROW}>
        <dt class={TERM}>{m.series_section_chapters()}</dt>
        <dd class={["wrap-anywhere", VALUE]}>
          {chapters}
          {#if chaptersSource !== undefined}
            {@render source(chaptersSource)}
          {/if}
        </dd>
      </div>
    {/if}
    {#if overview.format !== null}
      <div class={ROW}>
        <dt class={TERM}>{m.series_detail_format()}</dt>
        <dd class={["wrap-anywhere", VALUE]}>
          {#snippet format()}{overview.format}{/snippet}
          {@render sourced(formatSource, format)}
        </dd>
      </div>
    {/if}
  </dl>
</div>
