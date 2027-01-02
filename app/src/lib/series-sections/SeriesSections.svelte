<script lang="ts">
  import { type Snippet, tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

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
  import {
    ANDROID_TABLET_QUERY,
    isIpad,
    WindowWidth,
  } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import type { ListState } from "#lib/paging/paged-list.svelte.ts";
  import BookSearchBar from "#lib/series/BookSearchBar.svelte";
  import { countsByKind } from "#lib/series/books-by-kind.ts";
  import { countLineOf } from "#lib/series/books-heading.ts";
  import BooksTools from "#lib/series/BooksTools.svelte";
  import { SeriesView } from "#lib/series/series-view.svelte.ts";
  import type { CoverBookCommands } from "#lib/series/picked-books.svelte.ts";
  import { type BooksControls } from "#lib/series/books-controls.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    hasSectionHeading,
    type ListingChange,
    type SectionView,
    sectionTabs,
    sectionView,
    shownSection,
  } from "./section-listing";
  import { type ChapterVolumes, foldsChapterVolumes } from "./chapter-volumes";
  import { holdScrollPlace } from "./scroll-place";
  import {
    numberedSections,
    sectionHeading,
    sectionsInFolder,
    tabHeading,
  } from "./section-heading";
  import { tabWords } from "./section-names";
  import { sectionNote, showsSectionNotes } from "./section-note";
  import SectionCountLine from "./SectionCountLine.svelte";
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
    view: pageView = new SeriesView(),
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
    bookCommands: CoverBookCommands;
    onNotConnected: (book: SeriesBook) => void;
    onPickedCount?: ((count: number | undefined) => void) | undefined;
    view?: SeriesView;
    children: Snippet<[BooksControls]>;
  } = $props();

  const kinds = $derived(sections.map(({ section }) => section));
  const width = new WindowWidth();
  const isTablet = new MediaQuery(ANDROID_TABLET_QUERY);
  const screen = $derived({
    platform: currentPlatform(),
    width: width.current,
    isTablet: isTablet.current,
    isIpad: isIpad(),
    holdsChapterVolumes: chapterVolumes.counts.length > 0,
  });
  const tabsLook = $derived(
    sectionTabsLook(screen.platform, screen.width, screen.isTablet),
  );
  const hasHeading = $derived(hasSectionHeading(kinds, screen));
  const countsOverCovers = $derived(tabsLook.controls === "countLine");
  const hasToolsBeside = $derived(tabsLook.controls === "toolsBeside");
  const headingId = $props.id();
  const findFieldId = `${headingId}-find`;
  const namedLastVolume = $derived(usesStandIns ? null : lastVolume);
  const headed = $derived({
    sections,
    missingVolumes,
    lastVolume: namedLastVolume,
    volumesRead,
    readCount,
  });
  const countedSections = $derived.by(() => {
    if (screen.isIpad) {
      return sectionsInFolder(headed);
    }
    return hasHeading ||
      countsOverCovers ||
      countsByKind(screen.platform, screen.width)
      ? numberedSections(headed)
      : sections;
  });
  const tabs = $derived(sectionTabs(countedSections, screen));
  const section = $derived(shownSection(listing, kinds));
  const view = $derived(sectionView(listing, kinds, screen));
  let panelArea = $state<HTMLElement | null>(null);
  let heldTabsHeight = $state<number | undefined>();
  const heldPanelSize = $derived(
    pageView.heldBooksHeight === undefined
      ? undefined
      : `${String(pageView.heldBooksHeight)}px`,
  );
  let tabsArea = $state<HTMLElement | null>(null);
  let releaseScrollPlace: (() => void) | undefined;
  const heldTabsSize = $derived(
    heldTabsHeight === undefined
      ? undefined
      : `min-block-size: ${String(heldTabsHeight)}px`,
  );
  let isSorting = $state(false);
  let findField = $state<HTMLInputElement | null>(null);
  let findButton = $state<HTMLButtonElement | null>(null);
  let tools = $state<{ closeSearch: () => Promise<void> }>();
  const notedSeries = $derived({
    sections: kinds,
    missingVolumes,
    lastVolume: namedLastVolume,
  });
  const headedSection = $derived(
    sections.find((shown) => shown.section === section),
  );
  const countedSection = $derived(
    countsOverCovers && view === "covers" ? headedSection : undefined,
  );
  const untabbedLook = $derived.by(() => {
    if (hasHeading && headedSection !== undefined) {
      return tabsLook.stack;
    }
    return countedSection === undefined ? "contents" : tabsLook.row;
  });
  const isFindingUnderCount = $derived(
    pageView.isFindingBooks || pageView.bookSearch !== "",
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
    search: pageView.bookSearch,
    onSearch: (typed: string) => {
      holdPanelWhileSearching(typed);
      pageView.isFindingBooks ||= countsOverCovers;
      pageView.bookSearch = typed;
      if (books?.list.kind === "loaded" && !books.list.isComplete) {
        void books.loadAll();
      }
    },
  });
  const noteOverTable = $derived(
    hasToolsBeside &&
      screen.width === "expanded" &&
      tabs.length === 0 &&
      section !== undefined
      ? sectionNote(section, notedSeries, usesStandIns, false)
      : undefined,
  );
  const headingByKind = $derived(
    hasToolsBeside && headedSection !== undefined
      ? sectionHeading(headedSection.section, headed)
      : undefined,
  );
  const booksControls = $derived.by<BooksControls>(() => {
    if (hasHeading) {
      return {
        kind: "above",
        headingId,
        search: pageView.bookSearch,
        onSearch: choices.onSearch,
      };
    }
    if (hasToolsBeside && tabs.length > 0) {
      return {
        kind: "beside",
        search: pageView.bookSearch,
        onClearSearch: () => {
          void tools?.closeSearch();
        },
        heading: headingByKind,
      };
    }
    return {
      kind: "own",
      note: noteOverTable,
      heading:
        screen.isIpad && tabs.length > 0 && headedSection !== undefined
          ? tabHeading(headedSection, headed)
          : undefined,
    };
  });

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
    series: notedSeries,
    chapterVolumes,
    direction: shownDirection ?? listing.direction,
    shown: listing.shown,
    search: pageView.bookSearch,
    books: books?.list === staleList ? undefined : books,
    justRead,
    usesStandIns,
    onMark,
    bookCommands,
    onNotConnected,
    onPickedCount,
    children: booksWithControls,
    foldsVolumes: foldsChapterVolumes(screen.platform, screen.width),
    emptyLook: hasHeading
      ? ("android" as const)
      : phoneOf(screen.platform, screen.width),
    onClearSearch: () => {
      if (countsOverCovers) {
        void closeSearch();
        return;
      }
      if (tools !== undefined) {
        void tools.closeSearch();
        return;
      }
      pageView.bookSearch = "";
      pageView.heldBooksHeight = undefined;
    },
    onShowAll: () => {
      onListing({ shown: "all" });
    },
  });

  function closeFinding(): void {
    pageView.isFindingBooks = false;
    pageView.bookSearch = "";
    pageView.heldBooksHeight = undefined;
  }

  function holdPanelWhileSearching(typed: string): void {
    if (typed === "" || !hasHeading) {
      pageView.heldBooksHeight = undefined;
    } else if (pageView.bookSearch === "" && panelArea !== null) {
      pageView.heldBooksHeight = Math.min(
        panelArea.offsetHeight,
        window.innerHeight,
      );
    }
  }

  async function closeSearch(): Promise<void> {
    closeFinding();
    await tick();
    findButton?.focus();
  }

  async function toggleFinding(): Promise<void> {
    if (pageView.isFindingBooks) {
      closeFinding();
      return;
    }
    pageView.isFindingBooks = true;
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
    isFinding={pageView.isFindingBooks}
    {isSorting}
    onFind={() => {
      void toggleFinding();
    }}
    onSortAndFilter={() => {
      isSorting = true;
    }}
  />
{/snippet}

{#snippet countLine(shown: SeriesSection)}
  <SectionCountLine
    bind:findButton
    bind:findField
    heading={sectionHeading(shown.section, headed)}
    {...choices}
    isFinding={isFindingUnderCount}
    onFind={() => {
      void (isFindingUnderCount ? closeSearch() : toggleFinding());
    }}
    onCloseSearch={() => {
      void closeSearch();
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

{#snippet tabList()}
  <TabsList aria-label={m.series_sections()} class={tabsLook.list}>
    {#each tabs as tab (tab.section)}
      {const words = $derived(tabWords(tab))}
      <TabsTrigger
        value={tab.section}
        data-label={words.text}
        aria-label={words.label}
      >
        {words.text}
      </TabsTrigger>
    {/each}
  </TabsList>
{/snippet}

{#if tabs.length > 0 && section !== undefined}
  <Tabs
    bind:ref={tabsArea}
    style={heldTabsSize}
    value={section}
    onValueChange={(chosen: string) => {
      if (isTab(chosen)) {
        holdTabsThroughTabChange();
        pageView.bookSearch = "";
        pageView.isFindingBooks &&= hasHeading;
        pageView.heldBooksHeight = undefined;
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
      {:else if countedSection !== undefined}
        {@render countLine(countedSection)}
      {/if}
      {#if hasToolsBeside}
        <BooksTools
          bind:this={tools}
          direction={choices.direction}
          search={choices.search}
          onSearch={choices.onSearch}
          onChoose={onListing}
          bind:isFinding={pageView.isFindingBooks}
          shownInMenu={view === "books" ? listing.shown : undefined}
        >
          {@render tabList()}
        </BooksTools>
      {:else}
        {@render tabList()}
      {/if}
      {#if tabsLook.controls === "choicesAfter" && view === "covers"}
        <SectionListingChoices {...choices} />
      {:else if hasHeading && pageView.isFindingBooks}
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
{:else}
  <div
    bind:this={panelArea}
    class={untabbedLook}
    style:min-block-size={hasHeading ? heldPanelSize : undefined}
  >
    {#if hasHeading && headedSection !== undefined}
      <div class={tabsLook.row}>
        {@render headingRow(headedSection)}
        {#if pageView.isFindingBooks}
          {@render findingField()}
        {/if}
      </div>
    {:else if countedSection !== undefined}
      {@render countLine(countedSection)}
    {:else if view === "covers" && headingByKind !== undefined}
      <BooksTools
        bind:this={tools}
        direction={choices.direction}
        search={choices.search}
        onSearch={choices.onSearch}
        onChoose={onListing}
        bind:isFinding={pageView.isFindingBooks}
      >
        <p class="text-small text-muted">{countLineOf(headingByKind)}</p>
      </BooksTools>
    {:else if view === "covers"}
      <SectionListingChoices {...choices} />
    {/if}
    <SectionPanel {...panel} />
  </div>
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
