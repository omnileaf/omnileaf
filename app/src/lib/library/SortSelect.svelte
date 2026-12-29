<script lang="ts">
  import { SETTING_LABEL } from "#lib/reader/sheet-row-look.ts";
  import { ButtonGroup } from "#lib/components/ui/button-group/index.ts";
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { OutlinedSelect } from "#lib/components/ui/outlined-field/index.ts";
  import type { LibrarySort, LibrarySortBy } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { MAC_INSPECTOR } from "./filter-sheet-look";
  import { SORTS } from "./library-listing";
  import { SORT_LABELS } from "./sort-labels";
  import SortDirectionButton from "./SortDirectionButton.svelte";

  let {
    sort,
    isInspector = false,
    onSortBy,
    onReverse,
  }: {
    sort: LibrarySort;
    isInspector?: boolean;
    onSortBy: (by: LibrarySortBy) => void;
    onReverse: () => void;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  const labelId = $props.id();
  const footnoteId = `${labelId}-footnote`;
  const isTimedSort = $derived(sort.by === "timeLeft");

  const sortChoices = $derived(
    SORTS.map((by) => ({ value: by, label: SORT_LABELS[by]() })),
  );
</script>

{#if isAndroidPhone}
  <div class="flex items-center gap-sm py-sm ps-lg pe-xl">
    <OutlinedSelect
      label={m.library_sort_by()}
      labelClass="bg-native-sheet"
      class="flex-1"
      aria-describedby={isTimedSort ? footnoteId : undefined}
      choices={sortChoices}
      value={sort.by}
      menuNote={m.library_sort_time_left_footnote()}
      onChoose={onSortBy}
    />
    <SortDirectionButton {sort} look="material" {onReverse} />
  </div>
{:else}
  <div
    class={isInspector
      ? "flex flex-col gap-sm"
      : "grid grid-cols-setting-grid items-center gap-x-md py-setting-grid-pad min-block-setting-grid-row"}
  >
    <span
      id={labelId}
      class={isInspector ? MAC_INSPECTOR.label : SETTING_LABEL}
    >
      {m.library_sort_by()}
    </span>
    <ButtonGroup
      aria-labelledby={labelId}
      class={isInspector ? "gap-sm inline-full" : "inline-setting-control"}
    >
      <NativeSelect
        aria-labelledby={labelId}
        aria-describedby={isTimedSort ? footnoteId : undefined}
        value={sort.by}
        class="flex-1 min-inline-none"
        {...isInspector
          ? MAC_INSPECTOR.select
          : { fieldClass: "touch:text-body touch:block-touch-target" }}
        choices={sortChoices}
        onChoose={onSortBy}
      />
      <SortDirectionButton
        {sort}
        look={isInspector ? "inspector" : "icon"}
        {onReverse}
      />
    </ButtonGroup>
  </div>
{/if}
{#if isTimedSort}
  <p
    id={footnoteId}
    hidden={isAndroidPhone}
    class="pbe-setting-grid-pad text-detail text-muted"
  >
    {m.library_sort_time_left_footnote()}
  </p>
{/if}
