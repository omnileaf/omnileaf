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
</script>

<ul
  dir="ltr"
  aria-label={m.reader_tap_zones_preview()}
  class="mbs-sm flex flex-wrap gap-xs ios:mx-list-row ios:mbe-xs"
>
  {#if actions !== undefined}
    {#each TAP_ZONE_POSITIONS as position (position)}
      {const action = $derived(actions[position])}
      <li
        class={[
          "flex flex-1 basis-sheet-tile-stacks flex-wrap items-center justify-center gap-x-icon-gap rounded-card p-xs text-center text-detail tracking-normal max-inline-full min-block-native-target min-inline-none",
          TILES[action].ink,
        ]}
      >
        <Icon name={TILES[action].icon} size={ICON_SIZE} class="shrink-0" />
        <span dir="auto" class="sr-only">{positionNames[position]()}</span>
        <span dir="auto" class="wrap-anywhere min-inline-none">
          {TAP_ZONE_ACTION_NAMES[action]()}
        </span>
      </li>
    {/each}
  {/if}
</ul>
