<script lang="ts">
  import type {
    SeriesCreator,
    SeriesDetails,
    SeriesOverview,
  } from "#lib/ipc/bindings.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { roleName } from "./creator-role.ts";
  import CreatorNames from "./CreatorNames.svelte";
  import { creatorsByRole } from "./credits.ts";
  import {
    type DetailNumbering,
    detailedChapters,
    detailedVolumes,
    hasDetailNumbering,
  } from "./detail-numbering.ts";
  import { type SourceLine, sourceLine } from "./detail-source.ts";

  let {
    overview,
    creators,
    usesStandIns,
    sourced,
    numbering,
    hasOrderLineAbove,
    ref = $bindable(),
  }: {
    overview: SeriesOverview;
    creators: readonly SeriesCreator[];
    usesStandIns: boolean;
    sourced?: SeriesDetails | undefined;
    numbering?: DetailNumbering | undefined;
    hasOrderLineAbove: boolean;
    ref?: HTMLElement | undefined;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );

  const credits = $derived(creatorsByRole(creators));
  const titleSource = $derived(
    sourced === undefined
      ? undefined
      : sourceLine(sourced.title.source, sourced.title.edited !== null),
  );
  const peopleSource = $derived(
    sourced === undefined
      ? undefined
      : sourceLine(
          sourced.people.fromFile.length > 0 ? "files" : null,
          sourced.people.edited !== null,
        ),
  );
  const year = $derived(
    sourced?.year?.fromFile ?? (isAndroidPhone ? overview.year : null),
  );
  const yearSource = $derived(
    sourced?.year == null ? undefined : sourceLine(sourced.year.source, false),
  );

  const volumes = $derived(
    detailedVolumes(numbering?.volumes, overview.missingVolumes),
  );
  const chapters = $derived(
    detailedChapters(numbering?.chapters, overview.lastVolume),
  );
  const isLoadingNumbering = $derived(
    numbering === undefined && hasDetailNumbering(overview),
  );
  const hasUnavailableNumbering = $derived(
    numbering !== undefined &&
      (numbering.volumes === undefined || numbering.chapters === undefined),
  );

  const SOURCE_ICON_SIZE = 14;
  const ROW =
    "contents android:max-medium:flex android:max-medium:flex-col android:max-medium:justify-center android:max-medium:py-native-row-block android:max-medium:ps-native-row-start android:max-medium:pe-native-row-end android:max-medium:min-block-native-row-two";
  const TERM =
    "text-muted android:max-medium:text-native-row-title/native-row-title android:max-medium:font-native-row-title android:max-medium:tracking-native-row-title android:max-medium:text-foreground";
  const VALUE =
    "android:max-medium:text-native-row-subtitle/native-row-subtitle android:max-medium:tracking-native-row-subtitle android:max-medium:text-muted";
</script>

{#snippet source(line: SourceLine)}
  <span
    class="block text-caption text-muted android:max-medium:mbs-2xs android:max-medium:flex android:max-medium:items-center android:max-medium:gap-xs android:max-medium:text-native-group-footer/native-group-footer android:max-medium:tracking-native-group-footer"
  >
    {#if isAndroidPhone}
      <Icon name={line.icon} size={SOURCE_ICON_SIZE} />
    {/if}
    {line.words}
  </span>
{/snippet}

{#snippet yearRow()}
  {#if year !== null}
    <div class={ROW}>
      <dt class={TERM}>{m.series_detail_year()}</dt>
      <dd class={VALUE}>
        {year}
        {#if yearSource !== undefined}
          {@render source(yearSource)}
        {/if}
      </dd>
    </div>
  {/if}
{/snippet}

<div bind:this={ref} tabindex="-1" class="outline-none">
  {#if hasOrderLineAbove}
    <p
      class="ps-native-row-start pe-native-row-start pbe-sm text-native-row-subtitle/native-row-subtitle tracking-native-row-subtitle text-muted"
    >
      {m.series_detail_order()}
    </p>
  {/if}
  <dl
    class="grid grid-cols-details items-baseline gap-x-md gap-y-sm text-small android:max-medium:flex android:max-medium:flex-col android:max-medium:items-stretch android:max-medium:gap-none"
  >
    <div class={ROW}>
      <dt class={TERM}>{m.series_detail_title()}</dt>
      <dd class={["wrap-anywhere", VALUE]}>
        {overview.title}
        {#if titleSource !== undefined}
          {@render source(titleSource)}
        {/if}
      </dd>
    </div>
    {#if isAndroidPhone}
      {@render yearRow()}
    {/if}
    {#each credits as { role, creators: people } (role)}
      <div class={ROW}>
        <dt class={TERM}>{roleName(role)}</dt>
        <dd class={["wrap-anywhere", VALUE]}>
          <CreatorNames creators={people} from={overview.id} {usesStandIns} />
          {#if peopleSource !== undefined}
            {@render source(peopleSource)}
          {/if}
        </dd>
      </div>
    {/each}
    {#if !isAndroidPhone}
      {@render yearRow()}
    {/if}
    {#if isAndroidPhone && volumes !== undefined}
      <div class={ROW}>
        <dt class={TERM}>{m.series_section_volumes()}</dt>
        <dd class={["wrap-anywhere", VALUE]}>{volumes}</dd>
      </div>
    {/if}
    {#if isAndroidPhone && chapters !== undefined}
      <div class={ROW}>
        <dt class={TERM}>{m.series_section_chapters()}</dt>
        <dd class={["wrap-anywhere", VALUE]}>{chapters}</dd>
      </div>
    {/if}
    {#if overview.format !== null}
      <div class={ROW}>
        <dt class={TERM}>{m.series_detail_format()}</dt>
        <dd class={["wrap-anywhere", VALUE]}>{overview.format}</dd>
      </div>
    {/if}
  </dl>
  {#if isAndroidPhone && (isLoadingNumbering || hasUnavailableNumbering)}
    <p
      class="ps-native-row-start pe-native-row-end text-native-row-subtitle text-muted"
      role="status"
    >
      {isLoadingNumbering
        ? m.series_detail_numbering_loading()
        : m.series_detail_numbering_failed()}
    </p>
  {/if}
</div>
