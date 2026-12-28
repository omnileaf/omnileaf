<script lang="ts">
  import RowText from "#lib/about/RowText.svelte";
  import { Item } from "#lib/components/ui/item/index.ts";

  import type { IncludedSummaryProps } from "./report-row-props.ts";

  let { icon, iconName, label, hint, action, leading }: IncludedSummaryProps =
    $props();
</script>

<Item look="row-static" class="flex-wrap text-native-row-title">
  <span class="flex flex-1 items-center gap-native-row-gap max-inline-full">
    <RowText {icon} {iconName} {label} {hint} {leading} look="android" />
  </span>
  {#if action !== undefined}
    <span class="ms-auto flex items-center gap-native-row-gap">
      {@render action()}
    </span>
  {/if}
</Item>
