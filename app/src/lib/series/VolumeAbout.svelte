<script lang="ts">
  import type { Snippet } from "svelte";

  import { resolve } from "$app/paths";
  import type { SeriesOverview, SeriesVolume } from "#lib/ipc/bindings.ts";
  import type { CoverUrl } from "#lib/library/cover-url.ts";
  import type { ShownCover } from "#lib/library/series-look.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import AboutCover from "./AboutCover.svelte";
  import {
    ABOUT_COLUMN,
    ABOUT_HEAD,
    ABOUT_HEAD_AND_CONTINUE,
    ABOUT_LINES,
    ABOUT_META,
    ABOUT_STACK,
    ABOUT_TITLE,
  } from "./series-about-layout.ts";
  import SeriesFolderLine from "./SeriesFolderLine.svelte";

  const SLOT = "\u0000";
  const SERIES_LINK =
    "rounded-link underline underline-offset-3 text-native-on-button-plain android:no-underline linux:text-foreground linux:decoration-foreground/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent touch:touch-target-around";

  let {
    title,
    series,
    volume,
    cover,
    coverUrl,
    underHead,
    actions,
  }: {
    title: string;
    series: SeriesOverview;
    volume: SeriesVolume;
    cover: ShownCover;
    coverUrl: CoverUrl;
    underHead?: Snippet | undefined;
    actions?: Snippet | undefined;
  } = $props();

  const platform = currentPlatform();
  const [beforeSeries = "", afterSeries = ""] =
    platform === "linux"
      ? m.series_volume_in({ series: SLOT }).split(SLOT)
      : [];

  const chapters = $derived(
    m.series_chapter_count({ count: volume.bookCount }),
  );
  const counts = $derived(
    volume.pageCount === null
      ? m.series_volume_counts({ chapters })
      : m.series_volume_counts_pages({
          chapters,
          pages: m.series_page_count({ count: volume.pageCount }),
        }),
  );
  const folderLine: readonly [string, ...string[]] | undefined = $derived.by(
    () => {
      if (series.folder === null) {
        return undefined;
      }
      const volumeFolder = volume.folder === null ? [] : [volume.folder];
      if (platform === "android" || platform === "linux") {
        return [series.folder, ...series.folderPath, ...volumeFolder];
      }
      return volume.folder === null
        ? [series.folder]
        : [
            m.series_volume_folder({
              series: series.folder,
              volume: volume.folder,
            }),
          ];
    },
  );
</script>

{#snippet head()}
  <div class={ABOUT_HEAD}>
    <AboutCover {title} {cover} {coverUrl} />
    <div class={ABOUT_LINES}>
      <h1 tabindex="-1" class={ABOUT_TITLE}>{title}</h1>
      <p class={ABOUT_META}>
        {beforeSeries}<a
          href={resolve("/(app)/series/[id]", { id: series.id })}
          class={SERIES_LINK}
        >
          {series.title}
        </a>{afterSeries}
      </p>
      <p class={ABOUT_META}>{counts}</p>
      {#if folderLine !== undefined}
        <SeriesFolderLine folders={folderLine} />
      {/if}
    </div>
  </div>
{/snippet}

<section
  aria-label={m.series_volume_about()}
  data-one-column
  class={platform === "ios" ? ABOUT_STACK : ABOUT_COLUMN}
>
  {#if underHead === undefined}
    {@render head()}
  {:else}
    <div class={ABOUT_HEAD_AND_CONTINUE}>
      {@render head()}
      {@render underHead()}
    </div>
  {/if}
  {@render actions?.()}
</section>
