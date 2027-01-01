<script lang="ts">
  import {
    IOS_ROW_TITLE_TYPE,
    IOS_ROW_SUBTITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import type { Snippet } from "svelte";

  import {
    ItemContent,
    ItemDescription,
    ItemMedia,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import { Icon as MaterialIcon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import RowLead from "#lib/settings/RowLead.svelte";
  import {
    LINUX_SETTING_LINE,
    LINUX_SETTING_NAME,
  } from "#lib/settings/setting-row-look.ts";
  import type { Glyph } from "#lib/page/glyph.ts";

  import { type AboutLook, type HintKind, ROW_ICON_SIZES } from "./look";

  const PANE_LABEL = "desktop:text-callout";

  let {
    icon: Icon,
    iconName,
    label,
    hint,
    hintKind = "prose",
    look,
    leading,
  }: {
    icon: Glyph;
    iconName: IconName;
    label: string;
    hint?: string | undefined;
    hintKind?: HintKind | undefined;
    look: AboutLook;
    leading?: Snippet | undefined;
  } = $props();

  const isIos = currentPlatform() === "ios";
  const isAddress = $derived(hintKind === "address");
</script>

{#if leading !== undefined}
  {@render leading()}
{:else if isIos}
  <RowLead icon={Icon} {iconName} size={ROW_ICON_SIZES[look]} tile="shrink-0" />
{:else if look === "android"}
  <MaterialIcon name={iconName} class="shrink-0 text-muted" />
{:else}
  <ItemMedia
    aria-hidden="true"
    class="shrink-0 linux:items-center linux:justify-center linux:rounded-tile linux:border linux:border-border linux:bg-chip linux:block-entry-tile linux:inline-entry-tile"
  >
    <Icon size={ROW_ICON_SIZES[look]} />
  </ItemMedia>
{/if}
<ItemContent class="linux:gap-xs">
  <ItemTitle
    class={[
      look === "pane" && PANE_LABEL,
      LINUX_SETTING_NAME,
      IOS_ROW_TITLE_TYPE,
    ]}
  >
    {label}
  </ItemTitle>
  {#if hint !== undefined}
    <ItemDescription
      dir={isAddress ? "ltr" : undefined}
      translate={isAddress ? "no" : undefined}
      class={look === "android"
        ? "text-native-row-subtitle"
        : ["text-footnote", LINUX_SETTING_LINE, IOS_ROW_SUBTITLE_TYPE]}
    >
      {hint}
    </ItemDescription>
  {/if}
</ItemContent>
