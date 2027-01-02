<script lang="ts">
  import { ChevronRight } from "@lucide/svelte";

  import { resolve } from "$app/paths";
  import { OffersBackups } from "#lib/backups/offers-backups.svelte.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    Item,
    ItemContent,
    ItemDescription,
    ItemMedia,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import { cn } from "#lib/components/cn.ts";
  import { ITEM_LOOKS, ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { currentPlatform, isPointer } from "#lib/page/platform.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { GROUP_PLATE } from "#lib/page/plates.ts";
  import { m } from "#lib/paraglide/messages.js";
  import ComingSoon from "#lib/reader/ComingSoon.svelte";

  import { FLUSH_LIST, FLUSH_LIST_HEADING } from "./android-flush-look.ts";
  import {
    type SectionChip,
    type SettingsGroup,
    type SectionSummary,
    type SettingsRoute,
    SETTINGS_GROUPS,
    sectionsShown,
  } from "./sections";

  let {
    summaries,
  }: {
    summaries: Partial<Record<SettingsRoute, SectionSummary>>;
  } = $props();

  const ICON_SIZE = 18;
  const CHEVRON_SIZE = 18;
  const IOS_CHIPS = {
    grey: "ios:bg-ios-chip-grey",
    blue: "ios:bg-ios-chip-blue",
    green: "ios:bg-ios-chip-green",
    orange: "ios:bg-ios-chip-orange",
  } satisfies Record<SectionChip, string>;
  const platform = currentPlatform();
  const isTouch = !isPointer(platform);
  const headingId = $props.id();
  const android = androidListLook();
  const textScale = new TextScale();
  const offersBackups = new OffersBackups();
  const TODAYS_HEADING =
    "px-lg text-small font-semibold text-muted ios:text-native-row-title/native-row-title ios:font-native-tile-title ios:tracking-native-row-title android:font-medium android:text-accent";
  const TODAYS_LIST =
    "divide-y divide-border overflow-hidden rounded-list border border-border bg-card ios:divide-y-0 linux:border-0 linux:shadow-card-rest";

  function headingOf(group: SettingsGroup): (() => string) | undefined {
    return android.isOn
      ? (group.heading ?? group.androidHeading)
      : group.heading;
  }
</script>

<div class={["flex flex-col", !android.isOn && "gap-xl"]}>
  {#each SETTINGS_GROUPS as group, index (index)}
    {const heading = $derived(headingOf(group))}
    <section
      data-settings-group
      class={["flex flex-col", !android.isOn && "gap-sm"]}
    >
      {#if heading !== undefined}
        <h2
          id="{headingId}-{index}"
          class={android.isOn ? FLUSH_LIST_HEADING : TODAYS_HEADING}
        >
          {heading()}
        </h2>
      {/if}
      <ul
        aria-labelledby={heading === undefined
          ? undefined
          : `${headingId}-${String(index)}`}
        class={android.isOn ? FLUSH_LIST : [TODAYS_LIST, GROUP_PLATE]}
      >
        {#each sectionsShown(group.sections, isTouch, offersBackups.isOn) as section (section.route)}
          {const summary = $derived(summaries[section.route])}
          <li
            class="relative ios:not-last:after:absolute ios:not-last:after:inset-s-ios-separator ios:not-last:after:inset-e-none ios:not-last:after:inset-be-none ios:not-last:after:border-be ios:not-last:after:border-ios-separator"
          >
            <Item
              look={android.isOn ? "row" : "settings-section"}
              class="ios:max-medium:min-block-native-row"
            >
              {#snippet child({ props })}
                <a href={resolve(section.route)} {...props}>
                  {#if android.isOn}
                    {#if section.iconName !== undefined}
                      <Icon
                        name={section.iconName}
                        class="shrink-0 text-muted"
                      />
                    {/if}
                  {:else}
                    <ItemMedia
                      class={[
                        "rounded-tile bg-accent-soft text-accent block-tile inline-tile ios:rounded-settings-chip-ios ios:text-reader-white ios:block-settings-chip-ios ios:inline-settings-chip-ios android:rounded-full android:bg-accent-soft android:text-accent android:block-settings-chip android:inline-settings-chip desktop:text-foreground linux:desktop:bg-accent/12 linux:desktop:text-accent",
                        IOS_CHIPS[section.chip],
                      ]}
                    >
                      {#if platform === "android" && section.iconName !== undefined}
                        <Icon name={section.iconName} />
                      {:else}
                        <section.icon size={ICON_SIZE} />
                      {/if}
                    </ItemMedia>
                  {/if}
                  <ItemContent
                    class="ios:flex-row ios:flex-wrap ios:items-center ios:gap-x-sm"
                  >
                    <ItemTitle
                      class={[
                        "text-body ios:font-regular ios:min-inline-none android:font-regular desktop:text-callout desktop:font-medium",
                        textScale.isLarge && "ios:flex-auto",
                      ]}
                    >
                      {section.label()}
                    </ItemTitle>
                    {#if summary !== undefined}
                      <ItemDescription
                        lang={summary.lang}
                        class={[
                          "text-footnote ios:text-body android:text-native-row-subtitle",
                          textScale.isLarge
                            ? "ios:wrap-anywhere"
                            : "ios:flex-1 ios:truncate ios:text-end ios:min-inline-settings-value",
                          summary.isWarning === true && "text-danger",
                        ]}
                      >
                        {summary.text}
                      </ItemDescription>
                    {/if}
                  </ItemContent>
                  <ChevronRight
                    size={CHEVRON_SIZE}
                    class="shrink-0 text-muted rtl:-scale-x-100 android:hidden"
                  />
                </a>
              {/snippet}
            </Item>
          </li>
        {/each}
        {#if android.isOn}
          {#each group.comingSoon ?? [] as soon (soon.label())}
            <li>
              <ComingSoon
                label={soon.label()}
                name="{soon.label()} {m.settings_coming_soon()}"
                class={cn(ITEM_LOOKS.row, ROW_FOCUS_RING, "text-muted")}
              >
                <Icon name={soon.iconName} class="shrink-0" />
                <ItemContent>
                  <ItemTitle>{soon.label()}</ItemTitle>
                  <ItemDescription>{m.settings_coming_soon()}</ItemDescription>
                </ItemContent>
              </ComingSoon>
            </li>
          {/each}
        {/if}
      </ul>
    </section>
  {/each}
</div>
