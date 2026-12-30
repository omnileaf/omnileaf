<script lang="ts">
  import { ROW_SUBTITLE_MUTED_TYPE } from "#lib/components/ui/item/looks.ts";
  import type { LibraryGrouping } from "#lib/ipc/bindings.ts";
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";
  import { m } from "#lib/paraglide/messages.js";

  import { AndroidPhone } from "./android-phone.svelte";

  import {
    ANDROID_VIEW_SETTING,
    FILTER_SETTING_LABEL_TYPE,
  } from "./filter-sheet-look";

  const GROUPINGS: readonly LibraryGrouping[] = [
    "none",
    "category",
    "folder",
    "creator",
  ];

  const LABELS = {
    none: m.library_group_none,
    category: m.library_group_category,
    folder: m.library_group_folder,
    creator: m.library_group_creator,
  } satisfies Record<LibraryGrouping, () => string>;

  let {
    chosen,
    onChoose,
    labelClass,
    footnoteClass,
  }: {
    chosen: LibraryGrouping;
    onChoose: (grouping: LibraryGrouping) => void;
    labelClass?: string | undefined;
    footnoteClass?: string | undefined;
  } = $props();

  const id = $props.id();
  const labelId = `${id}-label`;
  const hintId = `${id}-hint`;
  const android = new AndroidPhone();
  const explainsCreator = $derived(chosen === "creator");
  const hintClass = $derived(
    footnoteClass === undefined
      ? "mbs-xs text-small text-muted ios:max-large:text-native-row-subtitle large:text-caption"
      : ["mbs-sm", footnoteClass],
  );
</script>

<div class={android.isOn ? ANDROID_VIEW_SETTING.stacked : ""}>
  <p
    id={labelId}
    class={android.isOn
      ? FILTER_SETTING_LABEL_TYPE
      : (labelClass ??
        "text-body font-medium large:text-small ios:max-large:font-regular")}
  >
    {m.library_group_by()}
  </p>
  {#if android.isOn && explainsCreator}
    {@render hint()}
  {/if}
  <SegmentedControl
    options={GROUPINGS}
    labels={LABELS}
    {chosen}
    labelledBy={labelId}
    describedBy={explainsCreator ? hintId : undefined}
    size="small"
    hasWindowsLook
    hasEqualColumns
    {onChoose}
    isFullWidth={android.isOn}
    class={android.isOn ? "mbs-sm" : "mbs-sm large:mbs-icon-gap"}
  />
  {#if !android.isOn && explainsCreator}
    {@render hint()}
  {/if}
</div>

{#snippet hint()}
  <p
    id={hintId}
    class={android.isOn ? [ROW_SUBTITLE_MUTED_TYPE, "mbs-2xs"] : hintClass}
  >
    {m.library_group_creator_hint()}
  </p>
{/snippet}
