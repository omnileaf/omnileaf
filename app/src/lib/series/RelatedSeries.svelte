<script lang="ts">
  import { MediaQuery, SvelteSet } from "svelte/reactivity";

  import { resolve } from "$app/paths";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import type {
    AdultTreatment,
    RelatedReason,
    RelatedSeries,
  } from "#lib/ipc/bindings.ts";
  import AdultVeil, { VEIL_HOST } from "#lib/library/AdultVeil.svelte";
  import CoverImage from "#lib/library/CoverImage.svelte";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import { shownRelated } from "./related-shown.ts";

  const PHONE_HEADING =
    "android:max-medium:text-native-books-heading/native-books-heading android:max-medium:font-native-books-heading android:max-medium:tracking-native-books-heading";
  const PHONE_COVER =
    "android:max-medium:rounded-native-cover android:max-medium:border-none";
  const PHONE_TITLE =
    "android:max-medium:text-native-tile-title/native-tile-title android:max-medium:font-native-tile-title android:max-medium:tracking-native-tile-title";
  const PHONE_BADGE =
    "android:max-medium:bg-native-button-secondary android:max-medium:py-none android:max-medium:tracking-native-count-badge android:max-medium:text-native-on-button-secondary android:max-medium:block-xl";
  const PHONE_PROGRESS =
    "android:max-medium:text-native-tile-meta/native-tile-meta android:max-medium:font-native-tile-meta android:max-medium:tracking-native-tile-meta";

  let {
    related,
    usesStandIns,
    adultTreatment,
  }: {
    related: readonly RelatedSeries[];
    usesStandIns: boolean;
    adultTreatment: AdultTreatment;
  } = $props();

  const headingId = $props.id();
  const look = $derived(usesStandIns ? standInLook : realLook);
  const shown = $derived(
    shownRelated(related, { adultTreatment, usesStandIns }),
  );
  const canHover = new MediaQuery("(hover: hover)");
  const revealed = new SvelteSet<RelatedSeries["id"]>();

  function isVeiled(series: RelatedSeries): boolean {
    return (
      adultTreatment !== "show" && series.isAdult && !revealed.has(series.id)
    );
  }

  function revealing(series: RelatedSeries, title: string) {
    return isVeiled(series)
      ? {
          role: "button",
          "aria-label": m.library_show_adult_cover({ title }),
          onclick: (event: MouseEvent) => {
            event.preventDefault();
            revealed.add(series.id);
          },
        }
      : {};
  }
  const percent = $derived(
    new Intl.NumberFormat(getLocale(), {
      style: "percent",
      maximumFractionDigits: 0,
      roundingMode: "floor",
    }),
  );

  function why(reason: RelatedReason): string {
    switch (reason.kind) {
      case "sameWriter":
        return m.series_related_writer();
      case "sameArtist":
        return m.series_related_artist();
      case "sharedTag":
        return usesStandIns ? m.series_related_tag() : reason.tag;
    }
  }

  function howFar({ readCount, bookCount }: RelatedSeries): string {
    if (readCount === 0) {
      return m.series_related_not_started();
    }
    return readCount === bookCount
      ? m.series_book_read()
      : m.series_related_progress({
          percent: percent.format(readCount / bookCount),
        });
  }
</script>

{#if shown.length > 0}
  <section
    aria-labelledby={headingId}
    class="flex flex-col gap-md android:max-medium:mbs-sm"
  >
    <h2
      id={headingId}
      class={["text-group-title font-semibold", PHONE_HEADING]}
    >
      {m.series_related()}
    </h2>
    <ul
      class="grid grid-cols-3 gap-md expanded:flex expanded:flex-wrap expanded:gap-xl android:max-medium:gap-x-sm"
    >
      {#each shown as series (series.id)}
        {const named = $derived(look(series))}
        {const veiled = $derived(isVeiled(series))}
        <li class="@container min-inline-none expanded:inline-related-cover">
          <a
            href={resolve("/(app)/series/[id]", { id: series.id })}
            class="flex flex-col gap-icon-gap"
            {...revealing(series, named.title)}
          >
            <span
              class={[
                "relative aspect-cover overflow-hidden rounded-cover border border-cover-edge bg-chip",
                VEIL_HOST,
                PHONE_COVER,
              ]}
            >
              <CoverImage cover={named.cover} {coverUrl} isBlurred={veiled} />
              {#if veiled}
                <AdultVeil onPointer={canHover.current} />
              {/if}
            </span>
            <span class={["truncate text-small font-medium", PHONE_TITLE]}>
              {named.title}
            </span>
            <span
              class="flex flex-col items-start gap-xs expanded:flex-row expanded:items-center expanded:gap-sm"
            >
              <Badge look="secondary" class={["max-inline-full", PHONE_BADGE]}>
                <span class="truncate">{why(series.reason)}</span>
              </Badge>
              <span class={["text-caption text-muted", PHONE_PROGRESS]}>
                {howFar(series)}
              </span>
            </span>
          </a>
        </li>
      {/each}
    </ul>
  </section>
{/if}
