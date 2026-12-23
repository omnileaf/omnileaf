<script lang="ts">
  import { type Snippet, tick, untrack } from "svelte";

  import {
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
  } from "#lib/components/ui/tabs/index.ts";
  import type {
    BookSection,
    NumberRange,
    ReadMark,
    SeriesBook,
    SeriesBookListing,
    SeriesSection,
    SortDirection,
    VolumesRead,
  } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import type { ListState } from "#lib/paging/paged-list.svelte.ts";
  import BookSearchBar from "#lib/series/BookSearchBar.svelte";
  import type { PickedBookCommands } from "#lib/series/picked-books.svelte.ts";
  import {
    type BooksControls,
    OWN_CONTROLS,
  } from "#lib/series/books-controls.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    hasSectionHeading,
    type ListingChange,
    type SectionView,
    sectionTabs,
    sectionView,
    shownSection,
  } from "./section-listing";
  import type { ChapterVolumes } from "./chapter-volumes";
  import { holdScrollPlace } from "./scroll-place";
  import { numberedSections, sectionHeading } from "./section-heading";
  import { tabWords } from "./section-names";
  import { showsSectionNotes } from "./section-note";
  import SectionHeading from "./SectionHeading.svelte";
  import type { ListedBooks } from "./listed-books";
  import SectionListingChoices from "./SectionListingChoices.svelte";
  import SectionPanel from "./SectionPanel.svelte";
  import { sectionTabsLook } from "./section-tabs-look";
  import SeriesSortSheet from "./SeriesSortSheet.svelte";

  let {
    sections,
    missingVolumes,
    lastVolume,
    volumesRead,
    readCount,
    chapterVolumes,
    listing,
    onListing,
    shownDirection,
    books,
    justRead,
    usesStandIns,
    onMark,
    bookCommands,
    onNotConnected,
    onPickedCount,
    children,
  }: {
    sections: readonly SeriesSection[];
    missingVolumes: readonly NumberRange[];
    lastVolume: number | null;
    volumesRead: VolumesRead | null;
    readCount: number;
    chapterVolumes: ChapterVolumes;
    listing: SeriesBookListing;
    onListing: (change: ListingChange) => void;
    shownDirection: SortDirection | undefined;
    books: ListedBooks | undefined;
    justRead?: SeriesBook["id"] | undefined;
    usesStandIns: boolean;
    onMark: (picked: SeriesBook["id"][], read: ReadMark) => Promise<boolean>;
    bookCommands: PickedBookCommands;
    onNotConnected: (book: SeriesBook) => void;
    onPickedCount?: ((count: number | undefined) => void) | undefined;
    children: Snippet<[BooksControls]>;
  } = $props();

  const kinds = $derived(sections.map(({ section }) => section));
  const width = new WindowWidth();
  const screen = $derived({
    platform: currentPlatform(),
    width: width.current,
  });
  const tabsLook = $derived(sectionTabsLook(screen.platform, screen.width));
  const hasHeading = $derived(hasSectionHeading(kinds, screen));
  const headingId = $props.id();
  const findFieldId = `${headingId}-find`;
  const headed = $derived({
    sections,
    missingVolumes,
    lastVolume,
    volumesRead,
    readCount,
  });
  const tabs = $derived(
    sectionTabs(hasHeading ? numberedSections(headed) : sections, screen),
  );
  const section = $derived(shownSection(listing, kinds));
  const view = $derived(sectionView(listing, kinds, screen));
  let search = $state("");
  let panelArea = $state<HTMLElement | null>(null);
  let heldPanel = $state<number | undefined>();
  let heldTabsHeight = $state<number | undefined>();
  const heldPanelSize = $derived(
    heldPanel === undefined ? undefined : `${String(heldPanel)}px`,
  );
  let tabsArea = $state<HTMLElement | null>(null);
  let releaseScrollPlace: (() => void) | undefined;
  const heldTabsSize = $derived(
    heldTabsHeight === undefined
      ? undefined
      : `min-block-size: ${String(heldTabsHeight)}px`,
  );
  let isFinding = $state(false);
  let isSorting = $state(false);
  let findField = $state<HTMLInputElement | null>(null);
  let findButton = $state<HTMLButtonElement | null>(null);
  const headedSection = $derived(
    sections.find((shown) => shown.section === section),
  );
  let staleList = $state.raw<ListState<SeriesBook>>();
  let readFor: string | undefined;

  function readKey(shown: BookSection | undefined, shownView: SectionView) {
    return `${shown ?? "every"}:${shownView}`;
  }

  function readAfresh(change: ListingChange, key: string): void {
    staleList = books?.list;
    readFor = key;
    onListing(change);
  }

  $effect(() => () => {
    releaseScrollPlace?.();
  });

  $effect(() => {
    if (heldTabsHeight === undefined) {
      return undefined;
    }
    const list = books?.list;
    if (list === undefined || list === staleList || list.kind === "loading") {
      return undefined;
    }
    return afterNextPaint(() => {
      releaseScrollPlace?.();
      releaseScrollPlace = undefined;
      heldTabsHeight = undefined;
    });
  });

  $effect(() => {
    const key = readKey(section, view);
    untrack(() => {
      if (readFor === undefined) {
        readFor = key;
      } else if (key !== readFor) {
        readAfresh({}, key);
      }
    });
  });
  const choices = $derived({
    direction: listing.direction,
    onDirection: (direction: SortDirection) => {
      onListing({ direction });
    },
    search,
    onSearch: (typed: string) => {
      holdPanelWhileSearching(typed);
      search = typed;
      if (books?.list.kind === "loaded" && !books.list.isComplete) {
        void books.loadAll();
      }
    },
  });
  const booksControls = $derived<BooksControls>(
    hasHeading
      ? { kind: "above", headingId, search, onSearch: choices.onSearch }
      : OWN_CONTROLS,
  );

  let wasHeadingShown: boolean | undefined;

  $effect(() => {
    const isHeadingShown = hasHeading;
    untrack(() => {
      if (wasHeadingShown !== undefined && wasHeadingShown !== isHeadingShown) {
        closeFinding();
        isSorting = false;
      }
      wasHeadingShown = isHeadingShown;
    });
  });
  const panel = $derived({
    section,
    noted:
      showsSectionNotes(screen.platform) &&
      (tabs.length > 0 || view === "covers")
        ? section
        : undefined,
    view,
    series: { sections: kinds, missingVolumes, lastVolume },
    chapterVolumes,
    direction: shownDirection ?? listing.direction,
    shown: listing.shown,
    search,
    books: books?.list === staleList ? undefined : books,
    justRead,
    usesStandIns,
    onMark,
    bookCommands,
    onNotConnected,
    onPickedCount,
    children: booksWithControls,
    phone: phoneOf(screen.platform, screen.width),
    onClearSearch: () => {
      search = "";
      heldPanel = undefined;
    },
    onShowAll: () => {
      onListing({ shown: "all" });
    },
  });

  function closeFinding(): void {
    isFinding = false;
    search = "";
    heldPanel = undefined;
  }

  function holdPanelWhileSearching(typed: string): void {
    if (typed === "" || !hasHeading) {
      heldPanel = undefined;
    } else if (search === "" && panelArea !== null) {
      heldPanel = Math.min(panelArea.offsetHeight, window.innerHeight);
    }
  }

  async function closeSearch(): Promise<void> {
    closeFinding();
    await tick();
    findButton?.focus();
  }

  async function toggleFinding(): Promise<void> {
    if (isFinding) {
      closeFinding();
      return;
    }
    isFinding = true;
    await tick();
    findField?.focus();
  }

  function afterNextPaint(then: () => void): () => void {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(then);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }

  function holdTabsThroughTabChange(): void {
    if (tabsArea !== null) {
      releaseScrollPlace?.();
      releaseScrollPlace = holdScrollPlace(tabsArea);
      heldTabsHeight = tabsArea.offsetHeight;
    }
  }

  function isTab(value: string): value is BookSection {
    return tabs.some((tab) => tab.section === value);
  }
</script>

{#snippet booksWithControls()}
  {@render children(booksControls)}
{/snippet}

{#snippet headingRow(shown: SeriesSection)}
  <SectionHeading
    bind:findButton
    id={headingId}
    fieldId={findFieldId}
    heading={sectionHeading(shown.section, headed)}
    {isFinding}
    {isSorting}
    onFind={() => {
      void toggleFinding();
    }}
    onSortAndFilter={() => {
      isSorting = true;
    }}
  />
{/snippet}

{#snippet findingField()}
  <div class="flex">
    <BookSearchBar
      bind:field={findField}
      id={findFieldId}
      search={choices.search}
      onSearch={choices.onSearch}
      onClose={() => {
        void closeSearch();
      }}
    />
  </div>
{/snippet}

{#if tabs.length > 0 && section !== undefined}
  <Tabs
    bind:ref={tabsArea}
    style={heldTabsSize}
    value={section}
    onValueChange={(chosen: string) => {
      if (isTab(chosen)) {
        holdTabsThroughTabChange();
        search = "";
        heldPanel = undefined;
        const chosenView = sectionView(
          { ...listing, section: chosen },
          kinds,
          screen,
        );
        readAfresh({ section: chosen }, readKey(chosen, chosenView));
      }
    }}
    class={tabsLook.stack}
  >
    <div class={tabsLook.row}>
      {#if hasHeading && headedSection !== undefined}
        {@render headingRow(headedSection)}
      {:else if tabsLook.controls === "choicesFirst" && view === "covers"}
        <SectionListingChoices {...choices} />
      {/if}
      <TabsList aria-label={m.series_sections()} class={tabsLook.list}>
        {#each tabs as tab (tab.section)}
          {@const words = tabWords(tab)}
          <TabsTrigger
            value={tab.section}
            data-label={words.text}
            aria-label={words.label}
          >
            {words.text}
          </TabsTrigger>
        {/each}
      </TabsList>
      {#if tabsLook.controls === "choicesAfter" && view === "covers"}
        <SectionListingChoices {...choices} />
      {:else if hasHeading && isFinding}
        {@render findingField()}
      {/if}
    </div>
    <TabsContent
      bind:ref={panelArea}
      value={section}
      class={tabsLook.stack}
      style={heldPanelSize === undefined
        ? undefined
        : `min-block-size: ${heldPanelSize}`}
    >
      <SectionPanel {...panel} />
    </TabsContent>
  </Tabs>
{:else if hasHeading && headedSection !== undefined}
  <div
    bind:this={panelArea}
    class={tabsLook.stack}
    style:min-block-size={heldPanelSize}
  >
    <div class={tabsLook.row}>
      {@render headingRow(headedSection)}
      {#if isFinding}
        {@render findingField()}
      {/if}
    </div>
    <SectionPanel {...panel} />
  </div>
{:else}
  {#if view === "covers"}
    <SectionListingChoices {...choices} />
  {/if}
  <SectionPanel {...panel} />
{/if}
{#if hasHeading}
  <SeriesSortSheet
    {listing}
    isOpen={isSorting}
    onChoose={onListing}
    onClose={() => {
      isSorting = false;
    }}
  />
{/if}
