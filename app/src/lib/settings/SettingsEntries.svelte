<script lang="ts" module>
  import type { IconName } from "#lib/icons/names.ts";
  import type { Glyph } from "#lib/page/glyph.ts";

  import type { SettingsPage } from "./sections";

  export interface SettingsEntry {
    readonly route: SettingsPage;
    readonly icon: Glyph;
    readonly iconName: IconName;
    readonly label: string;
    readonly summary?: string;
    readonly hasChevron?: boolean;
    /** Whether iOS sets the summary at the row's end, as a value. */
    readonly isValue?: boolean;
  }
</script>

<script lang="ts">
  import {
    IOS_ROW_TITLE_TYPE,
    IOS_ROW_SUBTITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { ChevronRight } from "@lucide/svelte";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    Item,
    ItemChevron,
    ItemContent,
    ItemDescription,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { PLATED_LIST } from "#lib/page/plates.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { FLUSH_LIST } from "./android-flush-look.ts";
  import {
    IOS_PRESSED_ROW,
    IOS_ROW,
    IOS_TWO_LINE_ROW,
  } from "./ios-group-look.ts";
  import RowLead from "./RowLead.svelte";
  import { settingsHref } from "./settings-href.ts";

  let {
    entries,
    bleeds = true,
  }: {
    readonly entries: readonly SettingsEntry[];
    /** Whether the Android list reaches the page's edges on its own, where nothing around it does. */
    readonly bleeds?: boolean;
  } = $props();

  const ICON_SIZE = currentPlatform() === "linux" ? 16 : 18;
  const CHEVRON_SIZE = 18;

  const android = androidListLook();
  const isIos = currentPlatform() === "ios";
</script>

{#if android.isOn}
  <ul data-settings-group class={bleeds ? FLUSH_LIST : "flex flex-col"}>
    {#each entries as entry (entry.route)}
      <li>
        <Item look="row">
          {#snippet child({ props })}
            <a href={settingsHref(entry.route)} {...props}>
              <Icon name={entry.iconName} class="shrink-0 text-muted" />
              <ItemContent>
                <ItemTitle>{entry.label}</ItemTitle>
                {#if entry.summary !== undefined}
                  <ItemDescription>{entry.summary}</ItemDescription>
                {/if}
              </ItemContent>
              {#if entry.hasChevron === true}
                <ItemChevron shownOn="everywhere" />
              {/if}
            </a>
          {/snippet}
        </Item>
      </li>
    {/each}
  </ul>
{:else}
  <ul class={["rounded-list", PLATED_LIST]}>
    {#each entries as entry (entry.route)}
      {const isValue = $derived(isIos && entry.isValue === true)}
      <li>
        <a
          href={settingsHref(entry.route)}
          class={[
            "group flex items-center gap-md py-xs ps-lg pe-md transition-control min-block-phone-row hover:bg-hover active:bg-pressed",
            "touch:medium:py-none touch:medium:ps-list-row touch:medium:min-block-touch-target",
            "linux:pe-lg desktop:py-md desktop:ps-list-row desktop:min-block-settings-row",
            IOS_ROW,
            IOS_PRESSED_ROW,
            entry.summary !== undefined && !isValue && IOS_TWO_LINE_ROW,
          ]}
        >
          <RowLead
            icon={entry.icon}
            iconName={entry.iconName}
            size={ICON_SIZE}
            tile="flex shrink-0 items-center justify-center rounded-tile border border-border bg-card linux:bg-chip block-entry-tile inline-entry-tile"
          />
          <span
            class={[
              "flex flex-1 min-inline-none",
              isValue
                ? "flex-wrap items-center justify-between gap-x-sm"
                : "flex-col gap-2xs desktop:gap-xs ios-grouped:gap-none",
            ]}
          >
            <span
              class={[
                "font-semibold desktop:text-label desktop:font-medium",
                IOS_ROW_TITLE_TYPE,
                isValue && "wrap-break-word max-inline-full",
              ]}
            >
              {entry.label}
            </span>
            {#if entry.summary !== undefined}
              <span
                class={[
                  "text-detail text-muted group-hover:text-foreground desktop:text-label",
                  isValue ? IOS_ROW_TITLE_TYPE : IOS_ROW_SUBTITLE_TYPE,
                ]}
              >
                {entry.summary}
              </span>
            {/if}
          </span>
          <ChevronRight
            size={CHEVRON_SIZE}
            aria-hidden="true"
            class="shrink-0 text-muted rtl:-scale-x-100"
          />
        </a>
      </li>
    {/each}
  </ul>
{/if}
