<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  import { Icon as NativeIcon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type { Glyph } from "#lib/page/glyph.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  const IOS_GLYPH_SIZE = 22;

  let {
    icon: Icon,
    iconName,
    size,
    tile,
  }: {
    icon: Glyph;
    iconName: IconName;
    size: number;
    /** The tile every platform but iOS draws around the glyph. */
    tile: ClassValue;
  } = $props();

  const isIos = currentPlatform() === "ios";
</script>

{#if isIos}
  <span
    aria-hidden="true"
    data-slot="item-media"
    class="flex shrink-0 items-center justify-center text-accent inline-native-row-lead"
  >
    <NativeIcon name={iconName} size={IOS_GLYPH_SIZE} />
  </span>
{:else}
  <span aria-hidden="true" class={tile}>
    <Icon {size} />
  </span>
{/if}
