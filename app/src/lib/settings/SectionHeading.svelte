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
  import { watchTabBarReach } from "#lib/navigation/tab-bar-reach.ts";
  import PageNoticeSlot from "#lib/notices/PageNoticeSlot.svelte";
  import AndroidTopAppBar from "#lib/page/AndroidTopAppBar.svelte";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import {
    currentPlatform,
    hasTopTabBar,
    isPhone,
  } from "#lib/page/platform.ts";
  import { watchScrolled } from "#lib/page/scrolled.ts";
  import { backIcon, NATIVE_TOP_BAR } from "#lib/page/top-bar.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { barChip } from "#lib/series/series-chip.ts";

  import { showsSectionsBeside } from "./panes.ts";
  import { settingsHref } from "./settings-href.ts";
  import type { ParentPage } from "./sections";

  let {
    title,
    parent = { route: "/(app)/settings", title: m.settings_title() },
  }: {
    title: string;
    parent?: ParentPage;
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
  /** Linux's trail reaches further to both sides than the page's words under it. */
  const LINUX_TRAIL =
    "linux:desktop:two-pane:*:first:ms-[calc(var(--spacing-lg)-var(--spacing-pane))] linux:desktop:two-pane:*:last:me-[calc(var(--spacing-lg)-var(--spacing-pane))]";
  const TITLE_BAR = `${BAR} bg-native-top-bar-scrolled shadow-native-titlebar-rule desktop:two-pane:pe-pane desktop:two-pane:ps-native-titlebar-start desktop:two-pane:min-block-native-titlebar`;

  const TODAYS_TITLE =
    "text-bar-title font-bold tracking-tight touch:medium:max-expanded:text-page-title";
  const IPAD_TITLE = `mbs-native-large-title-above wrap-anywhere ${NATIVE_TOP_BAR.largeTitle}`;
  const PHONE_TITLE = `${NATIVE_TOP_BAR.largeTitle} ios:ps-xs android:mbs-none`;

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
  let isScrolled = $state(false);
  let isUnderTabBar = $state(false);

  function followScroll(bar: HTMLElement): (() => void) | undefined {
    const screen = bar.closest("main");
    return screen === null
      ? undefined
      : watchScrolled(screen, (is) => {
          isScrolled = is;
        });
  }

  function followTabBar(back: HTMLElement): (() => void) | undefined {
    return watchTabBarReach(back, (is) => {
      isUnderTabBar = is;
    });
  }

  const backLabel = $derived(m.back_to({ page: parent.title }));
  const isNested = $derived(parent.route !== SETTINGS_ROUTE);
  const hasTitleBar = $derived(
    platform === "macos" && showsSectionsBeside(width.current),
  );
</script>

<div class={hasTitleBar ? TITLE_BAR : [TODAYS_BAR, LINUX_TRAIL]}>
  {#if isNested}
    <Tooltip label={backLabel}>
      {#snippet child({ props })}
        <a
          {...props}
          href={settingsHref(parent.route)}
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
          <a href={settingsHref(parent.route)} class={CRUMB_LINK}>
            {parent.title}
          </a>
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
  <header
    {@attach followScroll}
    class={[
      "sticky -inset-bs-page-top z-series-bar -ms-page-start -me-page-end -mbs-page-top grid grid-cols-sheet-header items-center gap-sm ps-page-start pe-page-end pbs-page-top",
      isScrolled && NATIVE_TOP_BAR.scrolled,
    ]}
  >
    <a
      href={settingsHref(parent.route)}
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
        isUnderTabBar && "mbs-top-tab-bar-row",
      ]}
    >
      <a
        {@attach followTabBar}
        href={settingsHref(parent.route)}
        data-back-link
        aria-label={backLabel}
        class={cn(
          "flex items-center justify-center rounded-full",
          NATIVE_TOP_BAR.barButton,
          !isNested && "two-pane:hidden",
        )}
      >
        <Icon name={backIcon(platform)} class="shrink-0 rtl:-scale-x-100" />
      </a>
    </div>
    <h1 tabindex="-1" class={IPAD_TITLE}>
      {title}
    </h1>
  </header>
{:else if hasAndroidTopBar}
  <AndroidTopAppBar
    {title}
    back={{ href: settingsHref(parent.route), label: backLabel }}
    size="medium"
  />
{:else if !hasTitleBar}
  <header
    class="flex flex-col items-start touch:max-medium:-mbs-sm touch:medium:max-expanded:-mbs-lg desktop:max-medium:-mbs-md android:two-pane:@container"
  >
    <Tooltip label={backLabel}>
      {#snippet child({ props })}
        <a
          {...props}
          href={settingsHref(parent.route)}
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
        "mbs-xs wrap-anywhere android:pbe-md android:font-regular android:tracking-normal two-pane:mbs-none android:two-pane:text-pane-title",
        titleLook,
      ]}
    >
      {title}
    </h1>
  </header>
{/if}
<PageNoticeSlot />
