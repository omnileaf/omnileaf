<script lang="ts">
  import {
    IOS_ROW_TITLE_TYPE,
    IOS_ROW_SUBTITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import {
    IOS_ROW,
    IOS_TWO_LINE_ROW,
    IOS_WRAPPING_ROW,
    IOS_WRAPPING_WORDS,
  } from "#lib/settings/ios-group-look.ts";
  import RowLead from "#lib/settings/RowLead.svelte";

  import type { IncludedSummaryProps } from "./report-row-props.ts";
  import { ICON_TILE, TILE_ICON_SIZE } from "./report-rows-look.ts";

  let {
    icon: Icon,
    iconName,
    label,
    hint,
    action,
    leading,
  }: IncludedSummaryProps = $props();
</script>

<div
  class={[
    "flex items-center gap-md px-lg py-md min-block-touch-target",
    IOS_ROW,
    IOS_WRAPPING_ROW,
    IOS_TWO_LINE_ROW,
  ]}
>
  {#if leading !== undefined}
    {@render leading()}
  {:else}
    <RowLead icon={Icon} {iconName} size={TILE_ICON_SIZE} tile={ICON_TILE} />
  {/if}
  <span
    class={[
      "flex flex-1 flex-col gap-2xs wrap-anywhere min-inline-none ios-grouped:gap-none",
      IOS_WRAPPING_WORDS,
    ]}
  >
    <span class={["font-medium expanded:font-semibold", IOS_ROW_TITLE_TYPE]}>
      {label}
    </span>
    <span class={["text-detail text-muted", IOS_ROW_SUBTITLE_TYPE]}>
      {hint}
    </span>
  </span>
  {@render action?.()}
</div>
