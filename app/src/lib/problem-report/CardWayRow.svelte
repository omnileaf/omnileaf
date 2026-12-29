<script lang="ts">
  import { ExternalLink } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    IOS_ROW_TITLE_TYPE,
    ROW_FOCUS_RING,
  } from "#lib/components/ui/item/looks.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { IOS_PRESSED_ROW, IOS_ROW } from "#lib/settings/ios-group-look.ts";
  import RowLead from "#lib/settings/RowLead.svelte";

  import type { WayRowProps } from "./report-row-props.ts";
  import { ICON_TILE, TILE_ICON_SIZE } from "./report-rows-look.ts";

  let {
    icon: Icon,
    iconName,
    label,
    opensBrowser,
    onPress,
  }: WayRowProps = $props();
</script>

<Button
  type="button"
  role={opensBrowser ? "link" : undefined}
  look="row"
  class={[
    "gap-md px-lg py-md inline-full min-block-touch-target",
    ROW_FOCUS_RING,
    IOS_ROW,
    IOS_PRESSED_ROW,
  ]}
  onclick={onPress}
>
  <RowLead icon={Icon} {iconName} size={TILE_ICON_SIZE} tile={ICON_TILE} />
  <span
    class={["flex-1 font-medium expanded:font-semibold", IOS_ROW_TITLE_TYPE]}
  >
    {label}
  </span>
  {#if opensBrowser}
    <ExternalLink
      role="img"
      aria-label={m.about_opens_in_browser()}
      size={TILE_ICON_SIZE}
      class="shrink-0 text-muted"
    />
  {/if}
</Button>
