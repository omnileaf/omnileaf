<script lang="ts">
  import { Eye, EyeOff, Tag } from "@lucide/svelte";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { variantClasses } from "#lib/components/ui/button/looks.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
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

  interface PhoneLayout {
    readonly row: string;
    readonly icon: string;
  }

  const PHONE_LAYOUTS: Readonly<Record<Platform, PhoneLayout | undefined>> = {
    ios: {
      row: "flex flex-wrap items-center justify-center gap-md",
      icon: "block-native-phone-action-icon inline-native-phone-action-icon",
    },
    android: {
      row: "flex items-center gap-sm",
      icon: "",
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
  const phoneLayout = PHONE_LAYOUTS[platform];
  const phoneActionLook = phoneAction(platform, "compact", "other");
  const phone =
    phoneLayout === undefined || phoneActionLook === undefined
      ? undefined
      : { ...phoneLayout, other: phoneActionLook.variant };
  const isNativeButton = !["ios", "linux"].includes(platform);
  const nativeVariant = platform === "android" ? "outline" : "secondary";
  const secondaryAction = isNativeButton
    ? ({ variant: nativeVariant, class: "@series-split:flex-1" } as const)
    : {
        look: "outline" as const,
        class: cn(
          SERIES_CONTROL,
          "inline-touch-target ios-grouped:rounded-full max-expanded:px-none expanded:inline-auto @series-split:flex-1",
        ),
      };
  const tagsLabel = $derived(
    isWide ? m.series_tags() : m.series_tags_for({ title: overview.title }),
  );
  const nativeControl = variantClasses(
    nativeVariant,
    "regular",
    false,
    platform,
  );
  const nativeComingSoon = cn(
    nativeControl,
    "text-native-on-button-disabled aria-disabled:pointer-events-auto",
  );
  const isAllRead = $derived(overview.readCount === overview.bookCount);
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
  {#if platform === "android"}
    <Icon name="tag" class={ICON} />
  {:else}
    <Tag aria-hidden="true" class={ICON} />
  {/if}
  {#if isWide}
    {m.series_tags()}
  {/if}
{/snippet}

{#if phone !== undefined && width.current === "compact"}
  <div class={phone.row}>
    {#if onLabel !== undefined}
      <Button
        type="button"
        variant={phone.other}
        iconOnly
        label={m.series_tags_for({ title: overview.title })}
        aria-haspopup="dialog"
        data-opens="labels"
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
  <div class="flex gap-sm ios:flex-wrap">
    {#if onLabel !== undefined}
      <Button
        type="button"
        {...secondaryAction}
        aria-label={tagsLabel}
        aria-haspopup="dialog"
        data-opens="labels"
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
      {#if platform === "android"}
        <Icon name={isAllRead ? "eye-off" : "eye"} class={ICON} />
      {:else if isAllRead}
        <EyeOff aria-hidden="true" class={ICON} />
      {:else}
        <Eye aria-hidden="true" class={ICON} />
      {/if}
      {#if isWide}
        {markLabel}
      {/if}
    </Button>
  </div>
{/if}
