<script lang="ts">
  import { ArrowDown, ArrowDownUp, ArrowUp } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { LibrarySort } from "#lib/ipc/bindings.ts";

  import { directionWording } from "./sort-labels";

  const LOOKS = {
    pill: "min-block-sort-direction rounded-full border-accent px-pill-inline text-detail text-accent",
    field: "block-panel-field px-pill-inline text-detail font-medium",
    material:
      "relative justify-center rounded-full border-native-button-outline-edge bg-transparent text-muted native-target block-native-button inline-native-button",
    icon: "justify-center block-panel-field inline-panel-field touch:block-touch-target touch:inline-touch-target android:rounded-full",
  } as const;

  const ICON_SIZE = 14;
  const INSPECTOR_ICON_SIZE = 13;

  let {
    sort,
    look,
    onReverse,
  }: {
    sort: LibrarySort;
    look: keyof typeof LOOKS | "inspector";
    onReverse: () => void;
  } = $props();

  const wording = $derived(directionWording(sort));
</script>

{#if look === "inspector"}
  <Button
    type="button"
    variant="secondary"
    iconOnly
    label={wording.change()}
    onclick={onReverse}
  >
    <ArrowDownUp size={INSPECTOR_ICON_SIZE} aria-hidden="true" />
  </Button>
{:else}
  <Button
    type="button"
    look="outline"
    aria-label={look === "material" ? wording.order() : wording.change()}
    class={["flex shrink-0 items-center gap-xs", LOOKS[look]]}
    onclick={onReverse}
  >
    <span
      class={look === "icon" || look === "material" ? "sr-only" : undefined}
    >
      {wording.label()}
    </span>
    {#if look === "material"}
      <Icon name="arrow-down-up" />
    {:else if sort.direction === "ascending"}
      <ArrowUp size={ICON_SIZE} aria-hidden="true" />
    {:else}
      <ArrowDown size={ICON_SIZE} aria-hidden="true" />
    {/if}
  </Button>
{/if}
