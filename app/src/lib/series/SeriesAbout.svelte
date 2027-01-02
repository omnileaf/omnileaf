<script lang="ts">
  import { ChevronDown, ChevronUp, Info, Pencil } from "@lucide/svelte";
  import { type Snippet, tick } from "svelte";

  import { cn } from "#lib/components/cn.ts";

  import { resolve } from "$app/paths";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import {
    Card,
    CardAction,
    CardContent,
    CardHeader,
    CardTitle,
  } from "#lib/components/ui/card/index.ts";
  import {
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
  } from "#lib/components/ui/collapsible/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    Item,
    ItemContent,
    ItemMedia,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import { ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type {
    Platform,
    ReadMark,
    SeriesCreator,
    SeriesDetailSources,
    SeriesOverview,
  } from "#lib/ipc/bindings.ts";
  import type { CoverUrl } from "#lib/library/cover-url.ts";
  import { marksBooksNotConnected } from "#lib/library/not-connected.ts";
  import NotConnectedTag from "#lib/library/NotConnectedTag.svelte";
  import type { ShownCover } from "#lib/library/series-look.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import {
    currentPlatform,
    isPhone,
    isPointer,
    phoneOf,
  } from "#lib/page/platform.ts";
  import { WINDOWS_CARD_PLATE } from "#lib/page/plates.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";

  import AboutCover from "./AboutCover.svelte";
  import { booksByKind, countsByKind } from "./books-by-kind.ts";
  import ComingSoonControl from "./ComingSoonControl.svelte";
  import SeriesActions from "./SeriesActions.svelte";
  import { SERIES_CONTROL } from "./series-control.ts";
  import type { DetailEditing } from "#lib/screenshot-mode/name-editing.ts";
  import SeriesCredits from "./SeriesCredits.svelte";
  import SeriesDetailsList from "./SeriesDetailsList.svelte";
  import SeriesFolderLine from "./SeriesFolderLine.svelte";
  import SeriesSummary from "./SeriesSummary.svelte";
  import { SeriesView } from "./series-view.svelte.ts";
  import {
    ABOUT_COLUMN,
    ABOUT_DETAILS_CARD,
    ABOUT_HEAD,
    ABOUT_HEAD_AND_CONTINUE,
    ABOUT_LINES,
    ABOUT_META,
    NOT_CONNECTED_META,
    ABOUT_SUMMARY_AND_DETAILS,
    ABOUT_TAG,
    ABOUT_TAG_LINK,
    ABOUT_TITLE,
    ANDROID_SECTION_TITLE,
    ANDROID_WIDE_CARD,
  } from "./series-about-layout.ts";
  import { navigateTo } from "#lib/navigation/navigate-to.ts";

  const ICON_SIZE = 16;
  const EDIT_ICON_SIZE = currentPlatform() === "android" ? 24 : ICON_SIZE;
  const EDIT_CONTROL =
    "flex items-center justify-center rounded-shadcn-control block-pointer-target inline-pointer-target android:native-target android:rounded-full android:block-native-button android:inline-native-button";

  interface DetailsRow {
    readonly plate: string;
    readonly holdsDetails: boolean;
    readonly lead: string;
    readonly chevron: string;
    readonly closed: IconName;
    readonly open: IconName;
  }

  const DETAILS_ROWS: Readonly<Record<Platform, DetailsRow | undefined>> = {
    ios: {
      plate: "row-rules overflow-hidden rounded-native-group bg-native-group",
      holdsDetails: true,
      lead: "ios:max-medium:inline-native-row-lead",
      chevron:
        "text-muted ios:max-medium:block-ios-small-icon ios:max-medium:inline-ios-small-icon",
      closed: "chevron-right",
      open: "chevron-down",
    },
    android: {
      plate: "-ms-page-start -me-page-end medium:-ms-native-row-start",
      holdsDetails: false,
      lead: "text-muted",
      chevron: "",
      closed: "chevron-down",
      open: "chevron-up",
    },
    linux: undefined,
    macos: undefined,
    windows: undefined,
  };

  type OrderLinePlace = "aboveDetails";

  const ORDER_LINE_PLACES: Readonly<
    Record<Platform, OrderLinePlace | undefined>
  > = {
    android: "aboveDetails",
    ios: undefined,
    linux: undefined,
    macos: undefined,
    windows: undefined,
  };

  let {
    overview,
    creators,
    usesStandIns = false,
    sources,
    cover,
    coverUrl,
    isWide,
    onMarkAll,
    onLabel,
    editing,
    underHead,
    underActions,
    view = new SeriesView(),
    heading = $bindable(null),
  }: {
    overview: SeriesOverview;
    creators?: readonly SeriesCreator[];
    usesStandIns?: boolean;
    sources?: SeriesDetailSources | undefined;
    cover: ShownCover;
    coverUrl: CoverUrl;
    isWide: boolean;
    onMarkAll: (mark: ReadMark) => Promise<void>;
    onLabel?: (() => void) | undefined;
    editing: DetailEditing;
    underHead?: Snippet | undefined;
    underActions?: Snippet | undefined;
    view?: SeriesView;
    heading?: HTMLHeadingElement | null;
  } = $props();

  const credited = $derived(creators ?? overview.creators);
  const platform = currentPlatform();
  const width = new WindowWidth();
  const isNotConnected = $derived(
    marksBooksNotConnected(platform) &&
      overview.connection.kind === "notConnected",
  );
  const detailsRow = DETAILS_ROWS[platform];
  const orderLinePlace = $derived(
    isPointer(platform) || isPhone(platform, width.current)
      ? ORDER_LINE_PLACES[platform]
      : undefined,
  );

  let details: HTMLElement | undefined = $state();

  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  /** An Android phone builds the details once they are first opened, as the page is built again each time a book is left. */
  let areDetailsBuilt = $state(false);

  $effect.pre(() => {
    if (view.areDetailsOpen || !isAndroidPhone) {
      areDetailsBuilt = true;
    }
  });
  const folderLine: readonly [string, ...string[]] | undefined = $derived(
    overview.folder === null
      ? undefined
      : [
          overview.folder,
          ...(platform === "android" ? overview.folderPath : []),
        ],
  );
  const books = $derived(
    countsByKind(platform, width.current)
      ? booksByKind(overview)
      : m.library_series_books({ count: overview.bookCount }),
  );

  async function showAllCreators(): Promise<void> {
    view.areDetailsOpen = true;
    await tick();
    details?.scrollIntoView({ block: "nearest" });
    details?.focus({ preventScroll: true });
  }
</script>

{#snippet head()}
  <div class={ABOUT_HEAD}>
    <AboutCover
      title={overview.title}
      {cover}
      {coverUrl}
      isDimmed={isNotConnected}
      travelCover={usesStandIns || isNotConnected ? undefined : "heading"}
    />
    <div class={ABOUT_LINES}>
      <h1 bind:this={heading} tabindex="-1" class={ABOUT_TITLE}>
        {overview.title}
      </h1>
      <SeriesCredits
        creators={credited}
        {usesStandIns}
        from={overview.id}
        onShowAll={() => {
          void showAllCreators();
        }}
      />
      <p class={[ABOUT_META, isNotConnected && NOT_CONNECTED_META]}>
        {#if overview.bookCount === 0}
          {m.series_no_books_count()}
        {:else if overview.format === null}
          {books}
        {:else}
          {m.series_format_books({ format: overview.format, books })}
        {/if}
        {#if isNotConnected}
          <NotConnectedTag
            class="ms-xs align-middle android:max-medium:ms-none android:max-medium:mbe-2xs"
          />
        {/if}
      </p>
      {#if folderLine !== undefined}
        <SeriesFolderLine folders={folderLine} />
      {/if}
    </div>
  </div>
{/snippet}

{#snippet detailsList()}
  <SeriesDetailsList
    {overview}
    creators={credited}
    {usesStandIns}
    {sources}
    hasOrderLineAbove={orderLinePlace === "aboveDetails"}
    bind:ref={details}
  />
{/snippet}

<section aria-label={m.series_about()} class={ABOUT_COLUMN}>
  {#if underHead === undefined}
    {@render head()}
  {:else}
    <div class={ABOUT_HEAD_AND_CONTINUE}>
      {@render head()}
      {@render underHead()}
    </div>
  {/if}
  {#if overview.bookCount > 0}
    <SeriesActions {overview} {isWide} {onMarkAll} {onLabel} />
  {/if}
  {@render underActions?.()}
  {#if overview.bookCount > 0}
    <div class={ABOUT_SUMMARY_AND_DETAILS}>
      {#if overview.summary !== null}
        <SeriesSummary summary={overview.summary} {view} />
      {/if}
      {#if overview.tags.length > 0}
        <ul
          aria-label={m.series_tags()}
          class="flex flex-wrap gap-icon-gap android:gap-sm"
        >
          {#each overview.tags as tag, index (index)}
            <li>
              <a
                href={resolve("/(app)")}
                onclick={(event) => {
                  event.preventDefault();
                  void navigateTo(resolve("/(app)"), {
                    state: { libraryTag: tag },
                  });
                }}
                class={[
                  "rounded-full focus-visible:focus-ring",
                  ABOUT_TAG_LINK,
                ]}
              >
                <Badge
                  look="outline"
                  class={[
                    "windows:rounded-none windows:border-0 windows:bg-transparent windows:px-none windows:text-caption windows:text-muted",
                    ABOUT_TAG,
                  ]}
                >
                  {tag}
                </Badge>
              </a>
            </li>
          {/each}
        </ul>
      {/if}
      {#if isWide}
        <Card
          role="region"
          aria-label={m.series_details()}
          class={[
            "flex flex-col gap-md py-lg shadow-card-rest ios:gap-none ios:pbe-none",
            WINDOWS_CARD_PLATE,
            ANDROID_WIDE_CARD,
          ]}
        >
          <CardHeader class="px-lg android:items-center">
            <CardTitle class={["text-title", ANDROID_SECTION_TITLE]}>
              {m.series_details()}
            </CardTitle>
            <CardAction class="android:row-span-1 android:self-center">
              {#if editing.kind === "comingSoon"}
                <ComingSoonControl
                  label={m.series_edit_details()}
                  class={cn(EDIT_CONTROL, "text-muted")}
                >
                  <Pencil size={EDIT_ICON_SIZE} aria-hidden="true" />
                </ComingSoonControl>
              {:else if editing.kind === "offered"}
                <Tooltip
                  label={m.series_edit_details()}
                  type="button"
                  aria-label={m.series_edit_details()}
                  data-opens="edit-details"
                  class={cn(
                    EDIT_CONTROL,
                    "text-foreground transition-control hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent active:bg-pressed",
                  )}
                  onclick={editing.onEdit}
                >
                  <Pencil size={EDIT_ICON_SIZE} aria-hidden="true" />
                </Tooltip>
              {/if}
            </CardAction>
          </CardHeader>
          <CardContent class="px-lg ios:px-none">
            {@render detailsList()}
          </CardContent>
        </Card>
      {:else}
        <Collapsible
          bind:open={view.areDetailsOpen}
          class="flex flex-col gap-md"
        >
          {#if detailsRow === undefined}
            <CollapsibleTrigger
              class={cn(SERIES_CONTROL, "justify-between text-foreground")}
            >
              <span class="flex items-center gap-sm">
                <Info size={ICON_SIZE} aria-hidden="true" />
                {m.series_details()}
              </span>
              {#if view.areDetailsOpen}
                <ChevronUp size={ICON_SIZE} aria-hidden="true" />
              {:else}
                <ChevronDown size={ICON_SIZE} aria-hidden="true" />
              {/if}
            </CollapsibleTrigger>
          {:else}
            <div class={detailsRow.plate}>
              <Item look="row" class={ROW_FOCUS_RING}>
                {#snippet child({ props })}
                  <CollapsibleTrigger {...props}>
                    <ItemMedia class={detailsRow.lead}>
                      <Icon name="info" class="ios:max-medium:text-accent" />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle>{m.series_details()}</ItemTitle>
                    </ItemContent>
                    <Icon
                      name={view.areDetailsOpen
                        ? detailsRow.open
                        : detailsRow.closed}
                      class={["shrink-0", detailsRow.chevron]}
                    />
                  </CollapsibleTrigger>
                {/snippet}
              </Item>
              {#if detailsRow.holdsDetails}
                <CollapsibleContent>
                  {@render detailsList()}
                </CollapsibleContent>
              {/if}
            </div>
          {/if}
          {#if !detailsRow?.holdsDetails}
            <CollapsibleContent>
              {#if areDetailsBuilt}
                <Card
                  class={[
                    "p-lg shadow-card-rest",
                    WINDOWS_CARD_PLATE,
                    ANDROID_WIDE_CARD,
                    ABOUT_DETAILS_CARD,
                  ]}
                >
                  {@render detailsList()}
                  {#if isAndroidPhone && editing.kind === "offered"}
                    <div class="px-native-row-start pbs-sm">
                      <Button
                        variant="secondary"
                        class="inline-full"
                        onclick={editing.onEdit}
                      >
                        <Icon name="pencil" />
                        {m.series_edit_details()}
                      </Button>
                    </div>
                  {/if}
                </Card>
              {/if}
            </CollapsibleContent>
          {/if}
        </Collapsible>
      {/if}
    </div>
  {/if}
</section>
