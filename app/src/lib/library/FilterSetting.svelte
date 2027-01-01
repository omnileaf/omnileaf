<script lang="ts" generics="Option extends string">
  import { ROW_SUBTITLE_MUTED_TYPE } from "#lib/components/ui/item/looks.ts";
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";

  import { AndroidPhone } from "./android-phone.svelte.ts";
  import {
    ANDROID_PANEL_SEGMENTS,
    ANDROID_PANEL_TIGHT_SEGMENTS,
    FILTER_SETTING_LABEL_TYPE,
  } from "./filter-sheet-look";

  let {
    label,
    hint,
    options,
    labels,
    chosen,
    isRow = false,
    onChoose,
  }: {
    label: string;
    hint?: string;
    options: readonly Option[];
    labels: Record<Option, () => string>;
    chosen: Option;
    isRow?: boolean;
    onChoose: (option: Option) => void;
  } = $props();

  const LABEL_WEIGHTED_SEGMENTS = "*:flex-auto";

  /** The least room a tablet keeps for a hint beside its choice, below which the hint goes above. */
  const HINT_ROOM = "basis-setting-hint";

  const id = $props.id();
  const phone = new AndroidPhone();
  const size = $derived(isRow ? "small" : "regular");
</script>

<div
  class={[
    "flex gap-sm py-sm ps-lg pe-xl",
    isRow ? "flex-wrap items-center gap-x-lg" : "flex-col",
  ]}
>
  <div
    class={[
      "flex flex-1 flex-col gap-2xs min-inline-min",
      !phone.isOn && isRow && hint !== undefined && HINT_ROOM,
    ]}
  >
    <span id="{id}-label" class={FILTER_SETTING_LABEL_TYPE}>{label}</span>
    {#if hint !== undefined}
      <span class={ROW_SUBTITLE_MUTED_TYPE}>{hint}</span>
    {/if}
  </div>
  <SegmentedControl
    {options}
    {labels}
    {chosen}
    labelledBy="{id}-label"
    {size}
    segmentClass={phone.isOn ? "" : ANDROID_PANEL_SEGMENTS[size]}
    tightSegmentClass={phone.isOn || isRow
      ? undefined
      : ANDROID_PANEL_TIGHT_SEGMENTS}
    isFullWidth={!isRow}
    isAtRowEnd={isRow}
    class={isRow ? "" : LABEL_WEIGHTED_SEGMENTS}
    {onChoose}
  />
</div>
