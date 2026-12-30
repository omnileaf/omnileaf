<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";

  import { resolve } from "$app/paths";
  import { cn } from "#lib/components/cn.ts";
  import { ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
  import type {
    AdultTreatment,
    FoundSeries,
    LibrarySeries,
    LibraryView,
  } from "#lib/ipc/bindings.ts";
  import type { CoverUrl } from "#lib/library/cover-url.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import ListCover from "#lib/library/ListCover.svelte";
  import NotConnectedTag from "#lib/library/NotConnectedTag.svelte";
  import RowActionButton from "#lib/library/RowActionButton.svelte";
  import { SCREEN_SIZES } from "#lib/library/library-view.ts";
  import { seriesCountLine } from "#lib/library/series-count-line.ts";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import { LARGE_QUERY, WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import type { Reveal } from "#lib/virtual-grid/grid-keys.ts";
  import VirtualGrid from "#lib/virtual-grid/VirtualGrid.svelte";

  import type { TitlePart } from "./matched-words";
  import { matchedWords } from "./matched-words";
  import { countAndPlace, matchedLine, resultName } from "./result-lines";
  import { type NotConnectedResultLook, searchLook } from "./search-look";

  let {
    found,
    count,
    isComplete,
    onNearEnd,
    coverUrl,
    usesStandIns,
    listId,
    activeKey,
    onRevealReady,
    onActiveOptionChange,
    onOpen,
    onSelect,
    onFind,
    onResultKey,
    words,
    view,
    adultTreatment,
  }: {
    found: readonly FoundSeries[];
    count: number | undefined;
    isComplete: boolean;
    onNearEnd: () => void;
    coverUrl: CoverUrl;
    usesStandIns: boolean;
    listId: string;
    activeKey: string | undefined;
    onActiveOptionChange?: ((id: string | undefined) => void) | undefined;
    onRevealReady?: ((reveal: Reveal) => void) | undefined;
    onOpen: (series: LibrarySeries) => void;
    onSelect: (series: LibrarySeries) => void;
    onFind: (series: LibrarySeries, opener: HTMLButtonElement) => void;
    onResultKey?:
      ((event: KeyboardEvent, series: LibrarySeries) => void) | undefined;
    words: string;
    view: LibraryView | undefined;
    adultTreatment: AdultTreatment;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const isLarge = new MediaQuery(LARGE_QUERY);
  const look = $derived(searchLook(platform, width.current, isLarge.current));
  const listbox = $derived(
    !look.isListbox
      ? undefined
      : look.selectsOnClick
        ? {
            id: listId,
            activeKey,
            onChoose: (one: FoundSeries) => {
              onSelect(one.series);
            },
            onActivate: (one: FoundSeries) => {
              onOpen(one.series);
            },
          }
        : {
            id: listId,
            activeKey,
            onChoose: (one: FoundSeries) => {
              onOpen(one.series);
            },
          },
  );
  const lookOf = $derived(usesStandIns ? standInLook : realLook);
  const showsPlace = platform === "ios" || platform === "android";
  const textScale = new TextScale();
  const whyFits = $derived(textScale.isLarge ? "line-clamp-2" : "truncate");

  function countLineOf(one: FoundSeries): string {
    return countAndPlace(
      seriesCountLine(one.series, platform),
      one.place,
      showsPlace,
      usesStandIns,
    );
  }

  function nameOf(one: FoundSeries): string {
    return resultName(
      lookOf(one.series).title,
      one,
      countLineOf(one),
      words,
      usesStandIns,
    );
  }

  const headingId = $props.id();
  const locale = getLocale();
  const numbers = $derived(new Intl.NumberFormat(locale));
  const coversTrack = $derived(
    view === undefined || view.fitsCoversToWidth
      ? look.coversFit
      : look.coversPerRow,
  );
  const coversPerRow = $derived(
    view === undefined
      ? undefined
      : SCREEN_SIZES.map(
          (size) =>
            `--${size}-covers-per-row: ${String(view.coversPerRow[size])}`,
        ).join("; "),
  );
</script>

{#snippet marked(
  parts: readonly TitlePart[],
  away: NotConnectedResultLook | undefined,
)}
  {#each parts as part, index (index)}
    {#if part.isMatch}
      <mark class={cn(look.mark, away?.mark)}>{part.text}</mark>
    {:else}
      {part.text}
    {/if}
  {/each}
{/snippet}

{#snippet coverAndWords(
  found: FoundSeries,
  away: NotConnectedResultLook | undefined,
  isInButton = false,
)}
  {const one = $derived(found.series)}
  {const block = $derived(isInButton ? "span" : "div")}
  {const line = $derived(isInButton ? "span" : "p")}
  {const shown = $derived(lookOf(one))}
  {const isChosen = $derived(one.id === activeKey)}
  {const why = $derived(matchedLine(found.matched, words, usesStandIns))}
  <ListCover
    cover={shown.cover}
    {coverUrl}
    isBlurred={adultTreatment !== "show" && one.isAdult}
    class={[look.cover, isChosen && look.selectedCover, away?.cover]}
  />
  <svelte:element
    this={block}
    class={["flex flex-1 flex-col min-inline-none", look.words]}
  >
    <svelte:element
      this={line}
      class={[
        isInButton && "block",
        look.title,
        isChosen && look.selectedTitle,
        away?.title,
      ]}
    >
      {@render marked(matchedWords(shown.title, words), away)}
    </svelte:element>
    {#if why.length > 0}
      <svelte:element
        this={line}
        data-matched-in
        class={[
          isInButton && !textScale.isLarge && "block",
          whyFits,
          look.line,
        ]}
      >
        {#each why as { parts, isName }, index (index)}
          {#if isName}
            <bdi>{@render marked(parts, away)}</bdi>
          {:else}
            {@render marked(parts, away)}
          {/if}
        {/each}
      </svelte:element>
    {/if}
    <svelte:element
      this={line}
      data-count-line
      class={[isInButton && "block", look.line, away?.line]}
    >
      {countLineOf(found)}
      {#if away !== undefined}
        <NotConnectedTag class={away.tag} />
      {/if}
    </svelte:element>
  </svelte:element>
{/snippet}

{#snippet listed(found: FoundSeries, away: NotConnectedResultLook | undefined)}
  {const one = $derived(found.series)}
  {const isPicked = $derived(look.keepsPick && one.id === activeKey)}
  {const onkeydown = $derived(
    onResultKey === undefined
      ? undefined
      : (event: KeyboardEvent) => {
          onResultKey(event, one);
        },
  )}
  {#if away === undefined}
    <a
      href={resolve("/(app)/series/[id]", { id: one.id })}
      aria-label={nameOf(found)}
      data-picked={isPicked || undefined}
      class={look.opens}
      {onkeydown}
      onclick={(event) => {
        event.preventDefault();
        onOpen(one);
      }}
    >
      {@render coverAndWords(found, away)}
    </a>
  {:else}
    <button
      type="button"
      aria-label={`${nameOf(found)}, ${m.library_not_connected()}`}
      data-picked={isPicked || undefined}
      class={[away.opens, "text-start active:bg-accent-soft", ROW_FOCUS_RING]}
      {onkeydown}
      onclick={() => {
        onOpen(one);
      }}
    >
      {@render coverAndWords(found, away, true)}
    </button>
    <RowActionButton
      label={m.missing_find_folder_for({ title: lookOf(one).title })}
      tooltip={m.missing_find_folder()}
      class={away.findButton}
      onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
        onFind(one, event.currentTarget);
      }}
    >
      <Icon name="folder-search" />
    </RowActionButton>
  {/if}
{/snippet}

{#snippet result(found: FoundSeries)}
  {const one = $derived(found.series)}
  {const away = $derived(one.isConnected ? undefined : look.notConnected)}
  {#if !look.isListbox}
    {@render listed(found, away)}
  {:else}
    {@render coverAndWords(found, away)}
  {/if}
{/snippet}

<section aria-labelledby={headingId} class={look.section}>
  <h2 id={headingId} class={look.heading}>
    {count === undefined
      ? m.search_series_heading_uncounted()
      : m.search_series_heading({ count: numbers.format(count) })}
  </h2>
  <VirtualGrid
    {onRevealReady}
    {onActiveOptionChange}
    id={listId}
    items={found}
    key={(one: FoundSeries) => one.series.id}
    label={m.search_results()}
    {isComplete}
    {onNearEnd}
    class={[look.grid, coversTrack]}
    {...coversPerRow === undefined ? {} : { style: coversPerRow }}
    itemClass={look.result}
    trailingGap={platform === "android" ? "dropped" : "kept"}
    cell={result}
    {listbox}
  />
</section>
