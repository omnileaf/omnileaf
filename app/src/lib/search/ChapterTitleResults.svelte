<script lang="ts">
  import { untrack } from "svelte";

  import { resolve } from "$app/paths";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { AdultTreatment, ChapterHit } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import type { CoverUrl } from "#lib/library/cover-url.ts";
  import ListCover from "#lib/library/ListCover.svelte";
  import NotConnectedTag from "#lib/library/NotConnectedTag.svelte";
  import RowActionButton from "#lib/library/RowActionButton.svelte";
  import { realLook, standInLook } from "#lib/library/series-look.ts";

  import type { ChapterCount } from "./chapter-count";
  import { matchedWords } from "./matched-words";
  import { chapterBookLine } from "./chapter-book-line";
  import { ANDROID_SEARCH_LOOK, MACOS_SEARCH_LOOK } from "./search-look";

  const PREVIEW = 5;
  const MATCH_WEIGHT = "font-medium";
  const PHONE_BLEED = "-ms-page-start -me-page-end";
  const WIDE_BLEED = "-mx-lg";

  let {
    hits,
    count,
    isComplete,
    hasFailed,
    isCurrent = true,
    startsExpanded = false,
    onShowAll,
    onNotConnected,
    onFind,
    words,
    coverUrl,
    usesStandIns,
    adultTreatment,
  }: {
    hits: readonly ChapterHit[];
    count: ChapterCount;
    isComplete: boolean;
    hasFailed: boolean;
    isCurrent?: boolean;
    startsExpanded?: boolean;
    onShowAll: () => void;
    onNotConnected: (hit: ChapterHit) => void;
    onFind: (hit: ChapterHit, opener: HTMLButtonElement) => void;
    words: string;
    coverUrl: CoverUrl;
    usesStandIns: boolean;
    adultTreatment: AdultTreatment;
  } = $props();

  const isAndroid = currentPlatform() === "android";
  const androidPhone = new AndroidPhone();
  const look = isAndroid ? ANDROID_SEARCH_LOOK : MACOS_SEARCH_LOOK;
  const rowLook = [
    "flex flex-1 items-center rounded-control min-inline-none hover:bg-hover focus-visible:focus-ring",
    isAndroid ? "gap-lg ps-lg pe-xl py-sm" : "px-sm py-xs",
  ];
  const lookOf = $derived(usesStandIns ? standInLook : realLook);
  const headingId = $props.id();
  const numbers = new Intl.NumberFormat(getLocale());
  let isExpanded = $state(untrack(() => startsExpanded));
  const shown = $derived(isExpanded ? hits : hits.slice(0, PREVIEW));
  const hasMore = $derived(
    hasFailed || (!isExpanded && (hits.length > PREVIEW || !isComplete)),
  );
</script>

{#snippet chapter(hit: ChapterHit, away: typeof look.notConnected)}
  {#if isAndroid}
    <ListCover
      cover={lookOf(
        {
          id: hit.series,
          localNumber: hit.seriesNumber,
          title: hit.seriesTitle,
          cover: hit.cover,
        },
        `book:${hit.book}`,
      ).cover}
      {coverUrl}
      isBlurred={adultTreatment !== "show" && hit.isAdult}
      class={[look.cover, away?.cover]}
    />
  {/if}
  <span class="flex flex-1 flex-col min-inline-none">
    <span class={[look.title, away?.title]}>
      {#each matchedWords(hit.title, words) as part, index (index)}
        <span class={[part.isMatch && isAndroid && [MATCH_WEIGHT, away?.mark]]}>
          {part.text}
        </span>
      {/each}
    </span>
    <span data-chapter-book class={[look.line, away?.line]}>
      {chapterBookLine(hit.seriesTitle, hit.volume)}
      {#if away !== undefined}
        <NotConnectedTag class={away.tag} />
      {/if}
    </span>
  </span>
{/snippet}

<section aria-labelledby={headingId} class={look.section}>
  <div class="flex items-baseline justify-between">
    <h2 id={headingId} class={look.heading}>
      {count.isAtLeast
        ? m.search_chapters_heading_at_least({
            count: numbers.format(count.value),
          })
        : m.search_chapters_heading({ count: numbers.format(count.value) })}
    </h2>
    {#if hasMore}
      <Button
        type="button"
        variant="link"
        size="small"
        onclick={() => {
          if (isCurrent) {
            isExpanded = true;
            onShowAll();
          }
        }}
      >
        {m.search_show_all()}
      </Button>
    {/if}
  </div>
  {#if hasFailed}
    <p class="text-body text-muted">{m.search_failed()}</p>
  {/if}
  <ul
    class={[
      "flex flex-col",
      isAndroid && (androidPhone.isOn ? PHONE_BLEED : WIDE_BLEED),
    ]}
  >
    {#each shown as hit (hit.book)}
      {const away = $derived(
        hit.file.kind === "notConnected" ? look.notConnected : undefined,
      )}
      <li class={["flex items-center", away?.chapterItem]}>
        {#if away === undefined}
          <a href={resolve("/read/[book]", { book: hit.book })} class={rowLook}>
            {@render chapter(hit, away)}
          </a>
        {:else}
          <button
            type="button"
            class={[rowLook, "text-start"]}
            onclick={() => {
              onNotConnected(hit);
            }}
          >
            {@render chapter(hit, away)}
          </button>
          <RowActionButton
            label={m.missing_find_folder_for({ title: hit.seriesTitle })}
            tooltip={m.missing_find_folder()}
            class={away.chapterFind}
            onclick={(
              event: MouseEvent & { currentTarget: HTMLButtonElement },
            ) => {
              onFind(hit, event.currentTarget);
            }}
          >
            <Icon name="folder-search" />
          </RowActionButton>
        {/if}
      </li>
    {/each}
  </ul>
</section>
