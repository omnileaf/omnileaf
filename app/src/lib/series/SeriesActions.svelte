<script lang="ts">
  import { BookOpen, ChevronDown, Eye, EyeOff, Tag } from "@lucide/svelte";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { variantClasses } from "#lib/components/ui/button/looks.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type {
    Platform,
    ReadMark,
    SeriesOverview,
  } from "#lib/ipc/bindings.ts";
  import { phoneAction } from "#lib/page/action-group.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import ComingSoonControl from "./ComingSoonControl.svelte";
  import { SERIES_CONTROL } from "./series-control.ts";

  const ICON = "shrink-0 block-native-series-icon inline-native-series-icon";
  const CHEVRON =
    "shrink-0 block-native-series-chevron inline-native-series-chevron";

  interface PhoneLayout {
    readonly row: string;
    readonly state: string;
    readonly stateChevron: IconName;
    readonly chevron: string;
    readonly icon: string;
    readonly chevronSize: string;
  }

  const PHONE_LAYOUTS: Readonly<Record<Platform, PhoneLayout | undefined>> = {
    ios: {
      row: "flex flex-wrap items-center justify-center gap-md",
      state: "min-inline-none max-inline-full",
      stateChevron: "chevrons-up-down",
      chevron: "",
      icon: "block-native-phone-action-icon inline-native-phone-action-icon",
      chevronSize:
        "block-native-phone-action-chevron inline-native-phone-action-chevron",
    },
    android: {
      row: "flex items-center gap-sm",
      state: "flex-1 justify-start min-inline-none",
      stateChevron: "chevron-down",
      chevron: "ms-auto",
      icon: "",
      chevronSize: "",
    },
    linux: undefined,
    macos: undefined,
    windows: undefined,
  };

  let {
    overview,
    isWide,
    onMarkAll,
    onLabel,
  }: {
    overview: SeriesOverview;
    isWide: boolean;
    onMarkAll: (mark: ReadMark) => Promise<void>;
    onLabel?: (() => void) | undefined;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const phone = $derived.by(() => {
    const other = phoneAction(platform, width.current, "other");
    const layout = PHONE_LAYOUTS[platform];
    return other === undefined || layout === undefined
      ? undefined
      : { ...layout, other: other.variant };
  });
  const isNativeButton = platform === "macos" || platform === "windows";
  const secondaryAction = isNativeButton
    ? { variant: "secondary" as const, class: "@series-split:flex-1" }
    : {
        look: "outline" as const,
        class: cn(
          SERIES_CONTROL,
          "inline-touch-target max-expanded:px-none expanded:inline-auto @series-split:flex-1",
        ),
      };
  const tagsLabel = $derived(
    isWide ? m.series_tags() : m.series_tags_for({ title: overview.title }),
  );
  const nativeControl = variantClasses("secondary", "regular", false, platform);
  const nativeComingSoon = cn(
    nativeControl,
    "text-native-on-button-disabled aria-disabled:pointer-events-auto",
  );
  const isAllRead = $derived(overview.readCount === overview.bookCount);
  const state = $derived.by(() => {
    if (isAllRead) {
      return m.series_state_read();
    }
    return overview.readCount > 0 ||
      overview.upNext?.reading.state === "started"
      ? m.series_state_reading()
      : m.series_state_unread();
  });
  const markLabel = $derived.by(() => {
    if (isWide) {
      return isAllRead ? m.series_mark_unread() : m.series_mark_read();
    }
    const title = overview.title;
    return isAllRead
      ? m.series_mark_series_unread({ title })
      : m.series_mark_series_read({ title });
  });
</script>

{#snippet tagsContent()}
  <Tag aria-hidden="true" class={ICON} />
  {#if isWide}
    {m.series_tags()}
  {/if}
{/snippet}

{#if phone !== undefined}
  <div class={phone.row}>
    <ComingSoonControl
      label={m.series_reading_state({ state })}
      explanation={m.series_reading_state_trackers()}
      class={cn(
        variantClasses("secondary", "regular", false, platform),
        phone.state,
      )}
    >
      <Icon name="book-open" class={cn("shrink-0", phone.icon)} />
      <span class="truncate min-inline-none">{state}</span>
      <Icon
        name={phone.stateChevron}
        class={cn("shrink-0", phone.chevron, phone.chevronSize)}
      />
    </ComingSoonControl>
    {#if onLabel !== undefined}
      <Button
        type="button"
        variant={phone.other}
        iconOnly
        label={m.series_tags_for({ title: overview.title })}
        aria-haspopup="dialog"
        onclick={onLabel}
      >
        <Icon name="tag" class={phone.icon} />
      </Button>
    {:else}
      <ComingSoonControl
        label={m.series_tags_for({ title: overview.title })}
        class={variantClasses(phone.other, "regular", true, platform)}
      >
        <Icon name="tag" class={phone.icon} />
      </ComingSoonControl>
    {/if}
    <Button
      type="button"
      variant={phone.other}
      iconOnly
      label={markLabel}
      onClickPromise={() => onMarkAll(isAllRead ? "unread" : "read")}
    >
      <Icon name={isAllRead ? "eye-off" : "eye"} class={phone.icon} />
    </Button>
  </div>
{:else}
  <div
    class="flex gap-sm @series-split:flex-col @series-split:gap-native-series-actions-gap"
  >
    <ComingSoonControl
      label={m.series_reading_state({ state })}
      explanation={m.series_reading_state_trackers()}
      class={isNativeButton
        ? cn(
            nativeComingSoon,
            "flex-1 justify-between gap-sm ps-md pe-sm min-inline-none",
          )
        : cn(
            SERIES_CONTROL,
            "flex-1 justify-between rounded-shadcn-control font-regular text-foreground min-inline-none",
          )}
    >
      <span
        class="flex items-center gap-native-series-select-gap min-inline-none"
      >
        <BookOpen aria-hidden="true" class={ICON} />
        <span class="truncate">{state}</span>
      </span>
      {#if platform === "macos"}
        <Icon name="chevrons-up-down" class={CHEVRON} />
      {:else if platform === "windows"}
        <ChevronDown aria-hidden="true" class={CHEVRON} />
      {:else}
        <ChevronDown aria-hidden="true" class={cn(CHEVRON, "opacity-50")} />
      {/if}
    </ComingSoonControl>
    <div class="flex gap-sm">
      {#if onLabel !== undefined}
        <Button
          type="button"
          {...secondaryAction}
          aria-label={tagsLabel}
          aria-haspopup="dialog"
          onclick={onLabel}
        >
          {@render tagsContent()}
        </Button>
      {:else}
        <ComingSoonControl
          label={tagsLabel}
          class={isNativeButton
            ? cn(nativeComingSoon, secondaryAction.class)
            : secondaryAction.class}
        >
          {@render tagsContent()}
        </ComingSoonControl>
      {/if}
      <Button
        type="button"
        {...secondaryAction}
        aria-label={markLabel}
        onClickPromise={() => onMarkAll(isAllRead ? "unread" : "read")}
      >
        {#if isAllRead}
          <EyeOff aria-hidden="true" class={ICON} />
        {:else}
          <Eye aria-hidden="true" class={ICON} />
        {/if}
        {#if isWide}
          {markLabel}
        {/if}
      </Button>
    </div>
  </div>
{/if}
