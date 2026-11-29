<script lang="ts">
  import { ArrowLeft, ChevronLeft } from "@lucide/svelte";

  import { resolve } from "$app/paths";

  import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbPage,
    BreadcrumbSeparator,
  } from "#lib/components/ui/breadcrumb/index.ts";
  import { cn } from "#lib/components/cn.ts";
  import { variantClasses } from "#lib/components/ui/button/looks.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import PageNoticeSlot from "#lib/notices/PageNoticeSlot.svelte";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import {
    currentPlatform,
    hasTopTabBar,
    isPhone,
  } from "#lib/page/platform.ts";
  import { watchScrolled } from "#lib/page/scrolled.ts";
  import { watchTitleUnderBar } from "#lib/page/title-under-bar.ts";
  import {
    ANDROID_PINNED_BAR,
    backIcon,
    NATIVE_TOP_BAR,
  } from "#lib/page/top-bar.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { barChip } from "#lib/series/series-chip.ts";

  import { showsSectionsBeside } from "./panes.ts";
  import type { AndroidTitle, ParentPage } from "./sections";

  let {
    title,
    parent = { route: "/(app)/settings", title: m.settings_title() },
    androidTitle = "large",
  }: {
    title: string;
    parent?: ParentPage;
    androidTitle?: AndroidTitle;
  } = $props();

  const ARROW_SIZE = 24;
  const PHONE_CHEVRON_SIZE = 22;
  const POINTER_CHEVRON_SIZE = 16;

  const SETTINGS_ROUTE = "/(app)/settings";
  const CRUMB_LINK =
    "block truncate text-muted transition-control min-inline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-accent";

  const BAR =
    "hidden items-center gap-sm desktop:two-pane:-mx-pane desktop:two-pane:-mbs-page-top desktop:two-pane:flex";
  const TODAYS_BAR = `${BAR} border-be border-border desktop:two-pane:mbe-xl desktop:two-pane:px-pane desktop:two-pane:min-block-toolbar`;
  const TITLE_BAR = `${BAR} bg-native-top-bar-scrolled shadow-native-titlebar-rule desktop:two-pane:pe-pane desktop:two-pane:ps-native-titlebar-start desktop:two-pane:min-block-native-titlebar`;

  const TODAYS_TITLE =
    "text-bar-title font-bold tracking-tight touch:medium:max-expanded:text-page-title";
  const PHONE_TITLE = `${NATIVE_TOP_BAR.largeTitle} ios:ps-xs android:mbs-none`;
  const ANDROID_PHONE_TITLE = `${NATIVE_TOP_BAR.largeTitle} mbs-xs`;

  const platform = currentPlatform();
  const width = new WindowWidth();
  const titleLook = $derived(
    isPhone(platform, width.current) ? PHONE_TITLE : TODAYS_TITLE,
  );

  const isIpad = $derived(
    platform === "ios" && hasTopTabBar(platform, width.current),
  );
  const isIosPhone = $derived(
    platform === "ios" && isPhone(platform, width.current),
  );
  const hasAndroidTopBar = $derived(
    platform === "android" && !showsSectionsBeside(width.current),
  );
  const isTitleInBar = $derived(androidTitle === "in-bar");
  let barHeight = $state(0);
  let isTitleUnderBar = $state(false);

  $effect(() => {
    if (!hasAndroidTopBar || barHeight === 0) {
      return;
    }
    const main = document.querySelector("main");
    if (isTitleInBar && main !== null) {
      return watchScrolled(main, (isScrolled) => {
        isTitleUnderBar = isScrolled;
      });
    }
    return watchTitleUnderBar(barHeight, (isUnder) => {
      isTitleUnderBar = isUnder;
    });
  });

  const backLabel = $derived(m.back_to({ page: parent.title }));
  const isNested = $derived(parent.route !== SETTINGS_ROUTE);
  const hasTitleBar = $derived(
    platform === "macos" && showsSectionsBeside(width.current),
  );
</script>

<div class={hasTitleBar ? TITLE_BAR : TODAYS_BAR}>
  {#if isNested}
    <Tooltip label={backLabel}>
      {#snippet child({ props })}
        <a
          {...props}
          href={resolve(parent.route)}
          data-crumb-back
          aria-label={backLabel}
          class={hasTitleBar
            ? variantClasses("plain", "regular", true, "macos")
            : "flex shrink-0 items-center justify-center rounded-shadcn-control text-foreground transition-control block-reader-dense inline-reader-dense hover:bg-hover active:bg-pressed"}
        >
          {#if hasTitleBar}
            <Icon name={backIcon("macos")} class="rtl:-scale-x-100" />
          {:else}
            <ArrowLeft size={POINTER_CHEVRON_SIZE} class="rtl:-scale-x-100" />
          {/if}
        </a>
      {/snippet}
    </Tooltip>
  {/if}
  {#if hasTitleBar}
    <h1
      tabindex="-1"
      class="truncate text-native-title-bar-title/native-title-bar-title font-native-title-bar-title tracking-native-title-bar-title text-foreground macos:inactive:text-muted"
    >
      {title}
    </h1>
  {:else}
    <Breadcrumb aria-label={m.settings_breadcrumb()} class="text-small">
      <BreadcrumbItem>
        <a href={resolve(SETTINGS_ROUTE)} class={CRUMB_LINK}>
          {m.settings_title()}
        </a>
      </BreadcrumbItem>
      <BreadcrumbSeparator class="text-muted" />
      {#if isNested}
        <BreadcrumbItem>
          <a href={resolve(parent.route)} class={CRUMB_LINK}>{parent.title}</a>
        </BreadcrumbItem>
        <BreadcrumbSeparator class="text-muted" />
      {/if}
      <BreadcrumbItem class="min-inline-none">
        <BreadcrumbPage>{title}</BreadcrumbPage>
      </BreadcrumbItem>
    </Breadcrumb>
  {/if}
</div>

{#if isIosPhone}
  <header class="grid grid-cols-sheet-header items-center gap-sm">
    <a
      href={resolve(parent.route)}
      data-back-link
      aria-label={backLabel}
      class={cn(
        "col-start-1 row-start-1 flex items-center justify-center justify-self-start rounded-full",
        barChip(platform, width.current),
      )}
    >
      <Icon name={backIcon(platform)} class="shrink-0 rtl:-scale-x-100" />
    </a>
    <h1
      tabindex="-1"
      class="col-start-2 row-start-1 text-center text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title text-balance wrap-anywhere text-native-on-top-bar"
    >
      {title}
    </h1>
  </header>
{:else if isIpad}
  <header class="flex flex-col items-start">
    <div
      class={[
        "block-top-tab-bar-row flex items-center",
        !isNested && "two-pane:hidden",
      ]}
    >
      <a
        href={resolve(parent.route)}
        data-back-link
        aria-label={backLabel}
        class={cn(
          "flex items-center justify-center rounded-full",
          NATIVE_TOP_BAR.barButton,
        )}
      >
        <Icon name={backIcon(platform)} class="shrink-0 rtl:-scale-x-100" />
      </a>
    </div>
    <h1 tabindex="-1" class={["mbs-xs wrap-anywhere", titleLook]}>
      {title}
    </h1>
  </header>
{:else if hasAndroidTopBar}
  <header
    bind:clientHeight={barHeight}
    data-title-bar
    class={cn(
      ANDROID_PINNED_BAR,
      "ps-xs",
      NATIVE_TOP_BAR.edge,
      isTitleUnderBar ? NATIVE_TOP_BAR.scrolled : "border-transparent",
    )}
  >
    <Tooltip label={backLabel}>
      {#snippet child({ props })}
        <a
          {...props}
          href={resolve(parent.route)}
          data-back-link
          aria-label={backLabel}
          class="native-target mx-xs flex shrink-0 items-center justify-center rounded-full text-native-on-top-bar block-native-button inline-native-button hover:bg-hover active:bg-pressed"
        >
          <Icon name="arrow-left" size={ARROW_SIZE} class="rtl:-scale-x-100" />
        </a>
      {/snippet}
    </Tooltip>
    {#if isTitleInBar}
      <h1
        tabindex="-1"
        class={[
          "flex-1 truncate ps-xs pe-sm min-inline-none",
          NATIVE_TOP_BAR.barTitle,
        ]}
      >
        {title}
      </h1>
    {:else}
      <span
        aria-hidden="true"
        class={[
          "pointer-events-none flex-1 truncate ps-xs pe-sm min-inline-none motion-safe:transition-opacity motion-safe:duration-fade",
          NATIVE_TOP_BAR.barTitle,
          isTitleUnderBar ? "opacity-100" : "opacity-0",
        ]}
      >
        {title}
      </span>
    {/if}
  </header>
  {#if !isTitleInBar}
    <h1
      tabindex="-1"
      class={[
        "pbe-md wrap-anywhere",
        isPhone(platform, width.current) ? ANDROID_PHONE_TITLE : PHONE_TITLE,
      ]}
    >
      {title}
    </h1>
  {/if}
{:else if !hasTitleBar}
  <header
    class="flex flex-col items-start touch:max-medium:-mbs-sm touch:medium:max-expanded:-mbs-lg desktop:max-medium:-mbs-md"
  >
    <Tooltip label={backLabel}>
      {#snippet child({ props })}
        <a
          {...props}
          href={resolve(parent.route)}
          data-back-link
          aria-label={backLabel}
          class={[
            "flex shrink-0 items-center gap-2xs transition-control hover:bg-hover active:bg-pressed",
            !isNested && "two-pane:hidden",
            "desktop:two-pane:hidden",
            "desktop:-ms-xs desktop:rounded-row desktop:ps-2xs desktop:pe-sm desktop:text-label desktop:font-semibold desktop:text-accent desktop:block-2xl",
            "ios:max-medium:-ms-xs ios:max-medium:rounded-row ios:max-medium:px-sm ios:max-medium:text-back-link ios:max-medium:font-medium ios:max-medium:text-accent ios:max-medium:min-block-touch-target",
            "android:native-target android:justify-center android:rounded-full android:block-native-button android:inline-native-button",
            "ios:medium:justify-center ios:medium:rounded-full ios:medium:block-touch-target ios:medium:inline-touch-target",
            "android:medium:ms-xs! touch:medium:-ms-md",
          ]}
        >
          {#if platform === "android"}
            <Icon
              name="arrow-left"
              size={ARROW_SIZE}
              class="rtl:-scale-x-100"
            />
          {:else}
            <ArrowLeft
              size={ARROW_SIZE}
              class="hidden rtl:-scale-x-100 ios:medium:block"
            />
            <ChevronLeft
              size={PHONE_CHEVRON_SIZE}
              class="hidden rtl:-scale-x-100 ios:max-medium:block"
            />
            <ChevronLeft
              size={POINTER_CHEVRON_SIZE}
              class="hidden rtl:-scale-x-100 desktop:block"
            />
          {/if}
          <span class="ios:medium:hidden android:hidden">{parent.title}</span>
        </a>
      {/snippet}
    </Tooltip>
    <h1
      tabindex="-1"
      class={[
        "mbs-xs wrap-anywhere android:pbe-md android:font-regular android:tracking-normal two-pane:mbs-none",
        titleLook,
      ]}
    >
      {title}
    </h1>
  </header>
{/if}
<PageNoticeSlot />
