<script lang="ts">
  import RowText from "#lib/about/RowText.svelte";
  import { Item } from "#lib/components/ui/item/index.ts";

  import type { IncludedSummaryProps } from "./report-row-props.ts";

  let { icon, iconName, label, hint, action, leading }: IncludedSummaryProps =
    $props();
</script>

<!-- At large text the row grows: its action moves under the words rather than squeeze them. -->
<Item look="row-static" class="@container text-native-row-title">
  <span
    class="flex items-center gap-native-row-gap inline-full @max-included-row:flex-col @max-included-row:items-stretch"
  >
    <span
      class="flex flex-1 items-center gap-native-row-gap wrap-break-word min-inline-none"
    >
      <RowText {icon} {iconName} {label} {hint} {leading} look="android" />
    </span>
    {#if action !== undefined}
      <span
        class="flex shrink-0 items-center gap-native-row-gap @max-included-row:self-end"
      >
        {@render action()}
      </span>
    {/if}
  </span>
</Item>
