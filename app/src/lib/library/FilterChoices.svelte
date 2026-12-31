<script lang="ts">
  import { Plus } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import type {
    Inclusion,
    LibraryFilterChoices,
    LibraryListing,
    LibrarySortBy,
    SmartFilter,
  } from "#lib/ipc/bindings.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import type { NameOf } from "#lib/screenshot-mode/stand-ins.ts";
  import { drawAndroidListsWith } from "#lib/settings/android-list-look.svelte.ts";
  import SettingChoice from "#lib/reader/SettingChoice.svelte";

  import {
    FORMAT_LABELS,
    languageName,
    READ_STATE_LABELS,
  } from "./filter-labels";
  import {
    ANDROID_FILTER_HEADING,
    ANDROID_SIDE_SHEET_HEADING,
    ANDROID_SUGGESTION_CHIP,
    LINUX_FILTER,
    MAC_INSPECTOR,
    MAC_INSPECTOR_CHIP,
    MAC_INSPECTOR_SMART,
  } from "./filter-sheet-look";
  import { IosPhone } from "./ios-phone.svelte.ts";
  import FilterSetting from "./FilterSetting.svelte";
  import FilterToggles from "./FilterToggles.svelte";
  import {
    GROUPED_FOOTNOTE,
    type GroupLook,
    PLAIN_GROUP_LOOK,
  } from "./group-look";
  import {
    type ChosenFrom,
    type IncludedBy,
    type ReadState,
    READ_STATES,
    readStateOf,
    reversed,
    SORTS,
    selectedTags,
    sortedBy,
    toggledIn,
    toggledTag,
    withInclusion,
    withReadState,
  } from "./library-listing";
  import InspectorInclusionChoice from "./InspectorInclusionChoice.svelte";
  import SmartFilterRows from "./SmartFilterRows.svelte";
  import PickerRow from "./PickerRow.svelte";
  import ReadStateChoice from "./ReadStateChoice.svelte";
  import { directionWordings, SORT_LABELS } from "./sort-labels";
  import SortSelect from "./SortSelect.svelte";

  const TAGS_AT_FIRST = 3;
  const PLUS_SIZE = 14;
  const INCLUSION_LABELS = {
    any: m.library_filter_any,
    only: m.library_filter_only,
    hide: m.library_filter_hide,
  } satisfies Record<Inclusion, () => string>;

  const ADULT_INCLUSIONS: readonly Inclusion[] = ["any", "only", "hide"];
  const BOOKMARK_INCLUSIONS: readonly Inclusion[] = ["any", "only"];

  let {
    listing,
    choices,
    tagName,
    onChoose,
    groups,
    isInspector = false,
    isInSideSheet = false,
  }: {
    listing: LibraryListing;
    choices: LibraryFilterChoices;
    tagName: NameOf;
    onChoose: (listing: LibraryListing) => void;
    groups?: GroupLook | undefined;
    isInspector?: boolean;
    isInSideSheet?: boolean;
  } = $props();

  const platform = currentPlatform();
  const isAndroid = platform === "android";
  const isLinux = platform === "linux";
  drawAndroidListsWith({ isOn: isAndroid });
  const ios = new IosPhone();
  const look = $derived(groups ?? PLAIN_GROUP_LOOK);
  const isGrouped = $derived(groups !== undefined);
  const inclusionControl = $derived(
    look.itemRows || ios.isOn ? "pills" : "toggle",
  );

  const androidHeading = $derived(
    isInSideSheet ? ANDROID_SIDE_SHEET_HEADING : ANDROID_FILTER_HEADING,
  );

  function headingClassOf(): string {
    if (isAndroid) {
      return androidHeading;
    }
    if (isLinux) {
      return LINUX_FILTER.heading;
    }
    return isInspector ? MAC_INSPECTOR.heading : look.heading;
  }

  function sectionClassOf(isFilter: boolean): string | false {
    if (isInspector) {
      return MAC_INSPECTOR.section;
    }
    if (isGrouped) {
      return look.section;
    }
    return isFilter && !isAndroid && "pbs-lg";
  }

  function filterGroupClassOf(): string {
    if (isInspector) {
      return MAC_INSPECTOR.group;
    }
    return isAndroid ? "flex flex-col" : look.group;
  }

  function moreTagsClassOf(): string | string[] {
    if (isInspector) {
      return "px-native-inspector-chip-inline";
    }
    if (isAndroid) {
      return ANDROID_SUGGESTION_CHIP.chip;
    }
    if (isLinux) {
      return `flex items-center gap-xs px-md text-small font-medium block-search-chip ${LINUX_FILTER.moreChip}`;
    }
    return "flex items-center gap-xs rounded-control px-md text-small font-medium block-search-chip ios:rounded-full ios:border-0 ios:bg-native-button-outline ios:block-native-segment touch:touch-target-around";
  }

  function wordsAbout(hint: string) {
    return isLinux ? { isInline: true, explanation: hint } : { hint };
  }

  function plusSizeOf(): number {
    if (isInspector) {
      return MAC_INSPECTOR_CHIP.iconSize;
    }
    return isAndroid ? ANDROID_SUGGESTION_CHIP.plusSize : PLUS_SIZE;
  }

  const headingClass = $derived(headingClassOf());
  const sortByOptions = $derived(
    SORTS.map((by) => ({ value: by, label: SORT_LABELS[by]() })),
  );
  const directionOptions = $derived(
    (["ascending", "descending"] as const).map((direction, index) => ({
      value: direction,
      label: directionWordings(listing.sort.by)[index]?.label() ?? "",
    })),
  );
  const readStateOptions = $derived(
    READ_STATES.map((state) => ({
      value: state,
      label: READ_STATE_LABELS[state](),
    })),
  );
  const timeLeftNoteId = $props.id();

  let showsEveryTag = $state(false);

  const chosenTags = $derived([
    ...selectedTags(listing.filter.tags, choices.tagAliases).keys(),
  ]);
  const tagsShown = $derived(
    showsEveryTag
      ? choices.tags
      : choices.tags.filter(
          (tag, index) => index < TAGS_AT_FIRST || chosenTags.includes(tag),
        ),
  );

  function toggle(key: ChosenFrom, value: string): void {
    onChoose(toggledIn(listing, key, value));
  }

  function include(key: IncludedBy, inclusion: Inclusion): void {
    onChoose(withInclusion(listing, key, inclusion));
  }

  function inclusions(offered: readonly Inclusion[]) {
    return offered.map((inclusion) => ({
      value: inclusion,
      label: INCLUSION_LABELS[inclusion](),
    }));
  }
</script>

<section class={["flex flex-col", sectionClassOf(false)]}>
  <h3 class={headingClass}>{m.library_sort()}</h3>
  {#if isGrouped}
    <div class={look.group}>
      <PickerRow
        label={m.library_sort_by()}
        options={sortByOptions}
        describedBy={listing.sort.by === "timeLeft"
          ? timeLeftNoteId
          : undefined}
        value={listing.sort.by}
        onChoose={(value: string) => {
          const by = SORTS.find((sort) => sort === value);
          if (by !== undefined) {
            onChoose(sortedBy(listing, by));
          }
        }}
      />
      <PickerRow
        label={m.library_sort_order()}
        options={directionOptions}
        value={listing.sort.direction}
        onChoose={(value: string) => {
          if (value !== listing.sort.direction) {
            onChoose(reversed(listing));
          }
        }}
      />
    </div>
    {#if listing.sort.by === "timeLeft"}
      <p id={timeLeftNoteId} class={GROUPED_FOOTNOTE}>
        {m.library_sort_time_left_footnote()}
      </p>
    {/if}
  {:else}
    <SortSelect
      sort={listing.sort}
      {isInspector}
      onSortBy={(by: LibrarySortBy) => {
        onChoose(sortedBy(listing, by));
      }}
      onReverse={() => {
        onChoose(reversed(listing));
      }}
    />
  {/if}
</section>
<section class={["flex flex-col", sectionClassOf(true)]}>
  <h3 class={headingClass}>{m.library_filter()}</h3>
  <div class={filterGroupClassOf()}>
    {#if isGrouped}
      <PickerRow
        label={m.library_read_state()}
        options={readStateOptions}
        value={readStateOf(listing.filter)}
        onChoose={(value: string) => {
          const state = READ_STATES.find((candidate) => candidate === value);
          if (state !== undefined) {
            onChoose(withReadState(listing, state));
          }
        }}
      />
    {:else if isAndroid}
      <FilterSetting
        label={m.library_read_state()}
        options={READ_STATES}
        labels={READ_STATE_LABELS}
        chosen={readStateOf(listing.filter)}
        onChoose={(state: ReadState) => {
          onChoose(withReadState(listing, state));
        }}
      />
    {:else}
      <ReadStateChoice
        filter={listing.filter}
        {isInspector}
        onChoose={(state: ReadState) => {
          onChoose(withReadState(listing, state));
        }}
      />
    {/if}
    {#if choices.formats.length > 0}
      <FilterToggles
        label={m.library_filter_format()}
        options={choices.formats.map((format) => ({
          value: format,
          label: FORMAT_LABELS[format](),
        }))}
        chosen={listing.filter.formats}
        {isInspector}
        onToggle={(format: string) => {
          toggle("formats", format);
        }}
      />
    {/if}
    {#if choices.languages.length > 0}
      <FilterToggles
        label={m.library_filter_language()}
        options={choices.languages.map((language) => ({
          value: language,
          label: languageName(language),
        }))}
        chosen={listing.filter.languages}
        {isInspector}
        onToggle={(language: string) => {
          toggle("languages", language);
        }}
      />
    {/if}
    {#if choices.tags.length > 0}
      <FilterToggles
        label={m.library_filter_tags()}
        options={tagsShown.map((tag) => ({ value: tag, label: tagName(tag) }))}
        chosen={chosenTags}
        {isInspector}
        onToggle={(tag: string) => {
          onChoose(toggledTag(listing, tag, choices.tagAliases));
        }}
      >
        {#if tagsShown.length < choices.tags.length}
          <Button
            type="button"
            {...isInspector ? { variant: "secondary" } : { look: "outline" }}
            class={moreTagsClassOf()}
            onclick={() => {
              showsEveryTag = true;
            }}
          >
            <Plus
              size={plusSizeOf()}
              aria-hidden="true"
              class={isAndroid ? ANDROID_SUGGESTION_CHIP.plus : undefined}
            />
            {m.library_more_tags()}
          </Button>
        {/if}
      </FilterToggles>
    {/if}
    {#if choices.ratesAdult && isAndroid}
      <FilterSetting
        isRow
        label={m.library_filter_adult()}
        hint={m.library_filter_adult_hint()}
        options={ADULT_INCLUSIONS}
        labels={INCLUSION_LABELS}
        chosen={listing.filter.adult}
        onChoose={(inclusion: Inclusion) => {
          include("adult", inclusion);
        }}
      />
    {:else if choices.ratesAdult && isInspector}
      <InspectorInclusionChoice
        label={m.library_filter_adult()}
        hint={m.library_filter_adult_hint()}
        options={ADULT_INCLUSIONS}
        labels={INCLUSION_LABELS}
        chosen={listing.filter.adult}
        onChoose={(inclusion: Inclusion) => {
          include("adult", inclusion);
        }}
      />
    {:else if choices.ratesAdult}
      <SettingChoice
        control={inclusionControl}
        label={m.library_filter_adult()}
        {...wordsAbout(m.library_filter_adult_hint())}
        choices={inclusions(["any", "only", "hide"])}
        chosen={listing.filter.adult}
        onChoose={(inclusion: Inclusion) => {
          include("adult", inclusion);
        }}
      />
    {/if}
    {#if choices.keepsBookmarks && isAndroid}
      <FilterSetting
        isRow
        label={m.library_filter_bookmarked()}
        hint={m.library_filter_bookmarked_hint()}
        options={BOOKMARK_INCLUSIONS}
        labels={INCLUSION_LABELS}
        chosen={listing.filter.bookmarked}
        onChoose={(inclusion: Inclusion) => {
          include("bookmarked", inclusion);
        }}
      />
    {:else if choices.keepsBookmarks && isInspector}
      <InspectorInclusionChoice
        label={m.library_filter_bookmarked()}
        hint={m.library_filter_bookmarked_hint()}
        options={BOOKMARK_INCLUSIONS}
        labels={INCLUSION_LABELS}
        chosen={listing.filter.bookmarked}
        onChoose={(inclusion: Inclusion) => {
          include("bookmarked", inclusion);
        }}
      />
    {:else if choices.keepsBookmarks}
      <SettingChoice
        control={inclusionControl}
        label={m.library_filter_bookmarked()}
        {...wordsAbout(m.library_filter_bookmarked_hint())}
        choices={inclusions(["any", "only"])}
        chosen={listing.filter.bookmarked}
        onChoose={(inclusion: Inclusion) => {
          include("bookmarked", inclusion);
        }}
      />
    {/if}
    {#if isAndroid && choices.smart.length > 0}
      <div class="flex flex-col">
        <h3 class={androidHeading}>{m.library_smart_filters()}</h3>
        <p class="{ROW_SUBTITLE_TYPE} ps-lg pe-xl pbe-sm text-muted">
          {m.library_smart_filters_hint()}
        </p>
        <SmartFilterRows
          isMaterial
          offered={choices.smart}
          chosen={listing.filter.smart}
          onToggle={(smart: SmartFilter) => {
            toggle("smart", smart);
          }}
        />
        {#if !choices.smart.includes("readyToCleanUp")}
          <p class="{ROW_SUBTITLE_TYPE} ps-lg pe-xl pbs-sm pbe-lg text-muted">
            {m.library_smart_clean_up_waits()}
          </p>
        {/if}
      </div>
    {:else if !isGrouped && !isInspector && !isLinux && choices.smart.length > 0}
      <div class="flex flex-col">
        <div class="flex flex-col gap-2xs pbs-setting-grid-pad">
          <p class="text-small font-semibold">{m.library_smart_filters()}</p>
          <p class="text-detail text-muted">
            {m.library_smart_filters_hint()}
          </p>
        </div>
        <div class="flex flex-col divide-y divide-border">
          <SmartFilterRows
            offered={choices.smart}
            chosen={listing.filter.smart}
            onToggle={(smart: SmartFilter) => {
              toggle("smart", smart);
            }}
          />
        </div>
        {#if !choices.smart.includes("readyToCleanUp")}
          <p
            class="border-bs border-border py-setting-grid-pad text-detail text-muted"
          >
            {m.library_smart_clean_up_waits()}
          </p>
        {/if}
      </div>
    {/if}
  </div>
</section>
{#if isInspector && choices.smart.length > 0}
  <section class={["flex flex-col", MAC_INSPECTOR.section]}>
    <h3 class={headingClass}>{m.library_smart_filters()}</h3>
    <p class={MAC_INSPECTOR.note}>{m.library_smart_filters_hint()}</p>
    <div class={MAC_INSPECTOR_SMART.group}>
      <SmartFilterRows
        isInspector
        offered={choices.smart}
        chosen={listing.filter.smart}
        onToggle={(smart: SmartFilter) => {
          toggle("smart", smart);
        }}
      />
    </div>
    {#if !choices.smart.includes("readyToCleanUp")}
      <p class={MAC_INSPECTOR.note}>{m.library_smart_clean_up_waits()}</p>
    {/if}
  </section>
{/if}
{#if isLinux && choices.smart.length > 0}
  <section class={["flex flex-col", LINUX_FILTER.following]}>
    <h3 class={headingClass}>{m.library_smart_filters()}</h3>
    <div class="flex flex-col divide-y divide-border">
      <SmartFilterRows
        offered={choices.smart}
        chosen={listing.filter.smart}
        onToggle={(smart: SmartFilter) => {
          toggle("smart", smart);
        }}
      />
    </div>
    {#if !choices.smart.includes("readyToCleanUp")}
      <p
        class="border-bs border-border py-setting-grid-pad text-detail text-muted"
      >
        {m.library_smart_clean_up_waits()}
      </p>
    {/if}
  </section>
{/if}
{#if isGrouped && choices.smart.length > 0}
  <section class={["flex flex-col", look.section]}>
    <h3 class={look.heading}>{m.library_smart_filters()}</h3>
    <div class={look.group}>
      <SmartFilterRows
        offered={choices.smart}
        chosen={listing.filter.smart}
        onToggle={(smart: SmartFilter) => {
          toggle("smart", smart);
        }}
      />
    </div>
    <p class={GROUPED_FOOTNOTE}>{m.library_smart_filters_hint()}</p>
    {#if !choices.smart.includes("readyToCleanUp")}
      <p class={GROUPED_FOOTNOTE}>
        {m.library_smart_clean_up_waits()}
      </p>
    {/if}
  </section>
{/if}
