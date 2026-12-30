<script lang="ts">
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { TAP_ZONE_ACTION_NAMES } from "./reader-names.ts";
  import {
    TAP_ZONE_POSITIONS,
    type TapZoneAction,
    type TapZoneMapping,
    type TapZonePosition,
  } from "./tap-zone-mapping.ts";
  import { followTilesFit } from "./tap-zone-tiles-fit.ts";

  const ICON_SIZE = 18;
  const TILES = {
    previous: {
      icon: "arrow-left",
      ink: "bg-native-accent-soft text-native-on-button-secondary",
    },
    controls: {
      icon: "sliders-horizontal",
      ink: "bg-android-container-highest ios:bg-native-button-secondary",
    },
    next: {
      icon: "arrow-right",
      ink: "bg-native-accent-soft text-native-on-button-secondary",
    },
  } satisfies Record<TapZoneAction, { icon: IconName; ink: string }>;

  let {
    actions,
    positionNames,
  }: {
    actions: TapZoneMapping | undefined;
    positionNames: Readonly<Record<TapZonePosition, () => string>>;
  } = $props();

  const TILE =
    "flex items-center justify-center gap-x-icon-gap p-xs text-detail tracking-normal";
  let tiles: HTMLElement | undefined = $state();
  let ruler: HTMLElement | undefined = $state();
  let areIconsBeside = $state(true);

  $effect(() => {
    if (actions === undefined || tiles === undefined || ruler === undefined) {
      return;
    }
    return followTilesFit(tiles, ruler, (doFit) => {
      areIconsBeside = doFit;
    });
  });
</script>

<div class="relative mbs-sm ios:mx-list-row ios:mbe-xs">
  <ul
    bind:this={tiles}
    dir="ltr"
    aria-label={m.reader_tap_zones_preview()}
    class="flex flex-wrap gap-xs"
  >
    {#if actions !== undefined}
      {#each TAP_ZONE_POSITIONS as position (position)}
        {const action = $derived(actions[position])}
        <li
          class={[
            TILE,
            "flex-1 basis-sheet-tile-stacks rounded-card text-center max-inline-full min-block-native-target min-inline-none",
            !areIconsBeside && "flex-col",
            TILES[action].ink,
          ]}
        >
          <Icon name={TILES[action].icon} size={ICON_SIZE} class="shrink-0" />
          <span dir="auto" class="sr-only">{positionNames[position]()}</span>
          <span
            data-words
            dir="auto"
            class="wrap-anywhere max-inline-full min-inline-none"
          >
            {TAP_ZONE_ACTION_NAMES[action]()}
          </span>
        </li>
      {/each}
    {/if}
  </ul>
  {#if actions !== undefined}
    <div
      bind:this={ruler}
      aria-hidden="true"
      class="invisible absolute inset-x-none inset-bs-none flex overflow-hidden block-none"
    >
      {#each TAP_ZONE_POSITIONS as position (position)}
        <span class="{TILE} flex-none whitespace-nowrap">
          <Icon name="arrow-left" size={ICON_SIZE} class="shrink-0" />
          <span
            data-label={TAP_ZONE_ACTION_NAMES[actions[position]]()}
            class="measured-lines"
          ></span>
        </span>
      {/each}
    </div>
  {/if}
</div>
