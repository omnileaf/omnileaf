<script lang="ts">
  import { ChevronLeft } from "@lucide/svelte";

  import { resolve } from "$app/paths";
  import {
    AnimationsSetting,
    getAnimationsSetting,
    hasAnimationsSetting,
  } from "#lib/appearance/animations.svelte.ts";
  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type { ReadMark, SeriesOverview } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { marksHeroBar } from "#lib/page/page-marks.ts";
  import { followTitleUnderBar } from "#lib/page/title-under-bar.ts";
  import {
    currentPlatform,
    hasTopTabBar,
    isPhone,
    phoneOf,
  } from "#lib/page/platform.ts";
  import {
    ANDROID_TOP_APP_BAR,
    backIcon,
    NATIVE_TOP_BAR,
    partlyFilledBar,
    UNDER_ANDROID_TOP_APP_BAR,
  } from "#lib/page/top-bar.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    type MarkAllWords,
    SERIES_MARK_ALL_WORDS,
  } from "./mark-all-words.ts";
  import {
    ANDROID_TOP_BAR_PRESS,
    backChip,
    type BarPlacement,
    menuChip,
  } from "./series-chip.ts";
  import SeriesMenu from "./SeriesMenu.svelte";
  import { showsTopBarTouchPress } from "./top-bar-press.ts";

  const BACK_ICON_SIZE = 20;

  let {
    title,
    isTitleUnderBar,
    isLoading = false,
    height = $bindable(0),
    onMarkAll,
    onLabel,
    onEditDetails,
    showFolder,
    backToSeries,
    restingPlacement = "band",
    markWords = SERIES_MARK_ALL_WORDS,
    isEveryBookRead,
  }: {
    title: string | undefined;
    isTitleUnderBar: boolean;
    isLoading?: boolean;
    height?: number;
    onMarkAll: ((mark: ReadMark) => Promise<void>) | undefined;
    onLabel: (() => void) | undefined;
    onEditDetails: (() => void) | undefined;
    showFolder: {
      readonly label: string;
      readonly onShow: (() => void) | undefined;
    };
    backToSeries?: Pick<SeriesOverview, "id" | "title"> | undefined;
    restingPlacement?: BarPlacement;
    markWords?: MarkAllWords;
    isEveryBookRead?: boolean | undefined;
  } = $props();

  const platform = currentPlatform();
  const back = $derived(
    backToSeries === undefined
      ? { href: resolve("/(app)"), label: m.series_back_label() }
      : {
          href: resolve("/(app)/series/[id]", { id: backToSeries.id }),
          label: m.back_to({ page: backToSeries.title }),
        },
  );
  const width = new WindowWidth();
  const isNative = $derived(isPhone(platform, width.current));
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  const placement = $derived(isTitleUnderBar ? "folded" : restingPlacement);
  const animations = hasAnimationsSetting()
    ? getAnimationsSetting()
    : new AnimationsSetting(undefined);
  let titleGoneUnder = $state(0);
  const titleShown = $derived.by(() => {
    if (isTitleUnderBar) {
      return 1;
    }
    return animations.moves("navigation") ? titleGoneUnder : 0;
  });

  function followTitle(bar: HTMLElement): (() => void) | undefined {
    if (!isAndroidPhone) {
      return undefined;
    }
    return followTitleUnderBar(bar, (shown) => {
      titleGoneUnder = shown;
    });
  }
  const hasTabsAtTop = $derived(hasTopTabBar(platform, width.current));
  const barBlock = $derived.by(() => {
    if (hasTabsAtTop) {
      return "block-top-tab-bar-row pbs-page-top pbe-sm";
    }
    return isAndroidPhone ? ANDROID_TOP_APP_BAR : "pbs-series-bar-top pbe-sm";
  });
  const TODAYS_SCROLLED =
    "border-border bg-background ios:border-ios-separator ios:bg-ios-material ios:backdrop-blur-ios";
  const TODAYS_TITLE = "text-body font-semibold";
</script>

{#snippet backLink(props: Record<string, unknown>)}
  <a
    {...props}
    href={back.href}
    data-back-link
    {@attach isAndroidPhone && showsTopBarTouchPress}
    aria-label={back.label}
    class={cn(
      "flex items-center justify-center gap-2xs rounded-full",
      backChip(platform, width.current, placement),
      isAndroidPhone && ANDROID_TOP_BAR_PRESS[placement],
      !isNative && "ios:ps-sm ios:pe-md ios:inline-auto",
    )}
  >
    {#if isNative}
      <Icon name={backIcon(platform)} class="shrink-0" />
    {:else}
      <ChevronLeft size={BACK_ICON_SIZE} aria-hidden="true" class="shrink-0" />
      <span class="hidden text-body ios:inline">{m.series_back()}</span>
    {/if}
  </a>
{/snippet}

<header
  bind:clientHeight={height}
  {@attach marksHeroBar}
  {@attach followTitle}
  class={[
    "sticky -inset-bs-page-top z-series-bar -ms-page-start -me-page-end flex items-center gap-sm ps-series-bar-start pe-series-bar-end while-picking:invisible",
    !isAndroidPhone &&
      "motion-safe:transition-colors motion-safe:duration-fade",
    barBlock,
    isNative ? NATIVE_TOP_BAR.edge : "border-be",
    (isAndroidPhone ? titleShown >= 1 : isTitleUnderBar)
      ? isNative
        ? NATIVE_TOP_BAR.scrolled
        : TODAYS_SCROLLED
      : "border-transparent",
  ]}
  style:background-color={isAndroidPhone
    ? partlyFilledBar(titleShown)
    : undefined}
>
  {#if isAndroidPhone}
    <Tooltip label={back.label} {...UNDER_ANDROID_TOP_APP_BAR}>
      {#snippet child({ props })}
        {@render backLink(props as Record<string, unknown>)}
      {/snippet}
    </Tooltip>
  {:else}
    {@render backLink({})}
  {/if}
  <span
    aria-hidden="true"
    class={[
      "flex-1 truncate ios:text-center",
      isNative ? NATIVE_TOP_BAR.barTitle : TODAYS_TITLE,
      isAndroidPhone
        ? undefined
        : [
            "motion-safe:transition-opacity motion-safe:duration-fade",
            isTitleUnderBar ? "opacity-100" : "opacity-0",
          ],
    ]}
    style:opacity={isAndroidPhone ? titleShown : undefined}
  >
    {title}
  </span>
  {#if title !== undefined && onMarkAll !== undefined}
    <SeriesMenu
      {title}
      {onMarkAll}
      {onLabel}
      {onEditDetails}
      {showFolder}
      {placement}
      {markWords}
      {isEveryBookRead}
    />
  {:else if isLoading && isAndroidPhone}
    <Button
      type="button"
      look="icon"
      disabled
      aria-label={m.series_book_more_short()}
      class={menuChip(platform, width.current, placement)}
    >
      <Icon name="ellipsis" />
    </Button>
  {/if}
</header>
