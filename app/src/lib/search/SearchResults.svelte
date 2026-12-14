<script lang="ts">
  import { resolve } from "$app/paths";
  import { cn } from "#lib/components/cn.ts";
  import { ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
  import type {
    AdultTreatment,
    LibrarySeries,
    LibraryView,
  } from "#lib/ipc/bindings.ts";
  import type { CoverUrl } from "#lib/library/cover-url.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import ListCover from "#lib/library/ListCover.svelte";
  import NotConnectedTag from "#lib/library/NotConnectedTag.svelte";
  import RowActionButton from "#lib/library/RowActionButton.svelte";
  import { SCREEN_SIZES } from "#lib/library/library-view.ts";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import type { Reveal } from "#lib/virtual-grid/grid-keys.ts";
  import VirtualGrid from "#lib/virtual-grid/VirtualGrid.svelte";

  import { matchedWords } from "./matched-words";
  import { type NotConnectedResultLook, searchLook } from "./search-look";

  let {
    series,
    count,
    isComplete,
    onNearEnd,
    coverUrl,
    usesStandIns,
    listId,
    activeKey,
    onRevealReady,
    onOpen,
    onSelect,
    onFind,
    onResultKey,
    words,
    view,
    adultTreatment,
  }: {
    series: readonly LibrarySeries[];
    count: number | undefined;
    isComplete: boolean;
    onNearEnd: () => void;
    coverUrl: CoverUrl;
    usesStandIns: boolean;
    listId: string;
    activeKey: string | undefined;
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
  const phone = $derived(phoneOf(platform, width.current));
  const look = $derived(searchLook(platform, phone));
  const listbox = $derived(
    !look.isListbox
      ? undefined
      : look.selectsOnClick
        ? { id: listId, activeKey, onChoose: onSelect, onActivate: onOpen }
        : { id: listId, activeKey, onChoose: onOpen },
  );
  const lookOf = $derived(usesStandIns ? standInLook : realLook);

  const headingId = $props.id();
  const locale = getLocale();
  const numbers = $derived(new Intl.NumberFormat(locale));
  const hasWords = $derived(words.trim() !== "");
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

{#snippet coverAndWords(
  one: LibrarySeries,
  away: NotConnectedResultLook | undefined,
  isInButton = false,
)}
  {@const block = isInButton ? "span" : "div"}
  {@const line = isInButton ? "span" : "p"}
  {@const shown = lookOf(one)}
  {@const isChosen = one.id === activeKey}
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
      {#each matchedWords(shown.title, words) as part, index (index)}
        {#if part.isMatch}
          <mark class={cn(look.mark, away?.mark)}>{part.text}</mark>
        {:else}
          {part.text}
        {/if}
      {/each}
    </svelte:element>
    {#if hasWords}
      <svelte:element this={line} class={[isInButton && "block", look.line]}>
        {m.search_matched_title()}
      </svelte:element>
    {/if}
    <svelte:element
      this={line}
      class={[isInButton && "block", look.line, away?.line]}
    >
      {m.library_series_books({ count: one.bookCount })}
      {#if away !== undefined}
        <NotConnectedTag class={away.tag} />
      {/if}
    </svelte:element>
  </svelte:element>
{/snippet}

{#snippet listed(one: LibrarySeries, away: NotConnectedResultLook | undefined)}
  {@const onkeydown =
    onResultKey === undefined
      ? undefined
      : (event: KeyboardEvent) => {
          onResultKey(event, one);
        }}
  {#if away === undefined}
    <a
      href={resolve("/(app)/series/[id]", { id: one.id })}
      class={look.opens}
      {onkeydown}
      onclick={(event) => {
        event.preventDefault();
        onOpen(one);
      }}
    >
      {@render coverAndWords(one, away)}
    </a>
  {:else}
    <button
      type="button"
      class={[away.opens, "text-start active:bg-accent-soft", ROW_FOCUS_RING]}
      {onkeydown}
      onclick={() => {
        onOpen(one);
      }}
    >
      {@render coverAndWords(one, away, true)}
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

{#snippet found(one: LibrarySeries)}
  {@const away = one.isConnected ? undefined : look.notConnected}
  {#if !look.isListbox}
    {@render listed(one, away)}
  {:else}
    {@render coverAndWords(one, away)}
  {/if}
{/snippet}

<section aria-labelledby={headingId} class={look.section}>
  <h2 id={headingId} class={look.heading}>
    {count === undefined
      ? m.quick_open_series()
      : m.search_series_heading({ count: numbers.format(count) })}
  </h2>
  <VirtualGrid
    {onRevealReady}
    id={listId}
    items={series}
    key={(one: LibrarySeries) => one.id}
    label={m.search_results()}
    {isComplete}
    {onNearEnd}
    class={[look.grid, coversTrack]}
    {...coversPerRow === undefined ? {} : { style: coversPerRow }}
    itemClass={look.result}
    cell={found}
    {listbox}
  />
</section>
