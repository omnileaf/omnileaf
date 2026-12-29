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
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { PLATED_LIST } from "#lib/page/plates.ts";

  import { FLUSH_LIST } from "./android-flush-look.ts";
  import { settingsHref } from "./settings-href.ts";

  let { entries }: { readonly entries: readonly SettingsEntry[] } = $props();

  const ICON_SIZE = 18;
  const CHEVRON_SIZE = 18;

  const android = androidListLook();
  const phone = new AndroidPhone();
</script>

{#if android.isOn}
  <ul data-settings-group class={FLUSH_LIST}>
    {#each entries as entry (entry.route)}
      <li>
        <Item look="row">
          {#snippet child({ props })}
            <a href={settingsHref(entry.route)} {...props}>
              <Icon
                name={entry.iconName}
                class={["shrink-0", phone.isOn && "text-muted"]}
              />
              <ItemContent>
                <ItemTitle>{entry.label}</ItemTitle>
                {#if entry.summary !== undefined}
                  <ItemDescription>{entry.summary}</ItemDescription>
                {/if}
              </ItemContent>
              {#if phone.isOn && entry.hasChevron === true}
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
      <li>
        <a
          href={settingsHref(entry.route)}
          class={[
            "group flex items-center gap-md py-xs ps-lg pe-md transition-control min-block-phone-row hover:bg-hover active:bg-pressed",
            "touch:medium:py-none touch:medium:ps-list-row touch:medium:min-block-touch-target",
            "desktop:py-md desktop:ps-list-row desktop:min-block-settings-row",
          ]}
        >
          <span
            aria-hidden="true"
            class="flex shrink-0 items-center justify-center rounded-tile border border-border bg-card block-entry-tile inline-entry-tile"
          >
            <entry.icon size={ICON_SIZE} />
          </span>
          <span
            class="flex flex-1 flex-col gap-2xs min-inline-none desktop:gap-xs"
          >
            <span
              class={[
                "font-semibold desktop:text-label desktop:font-medium",
                IOS_ROW_TITLE_TYPE,
              ]}
            >
              {entry.label}
            </span>
            {#if entry.summary !== undefined}
              <span
                class={[
                  "text-detail text-muted group-hover:text-foreground desktop:text-label",
                  IOS_ROW_SUBTITLE_TYPE,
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
