<script lang="ts">
  import {
    ChevronLeft,
    CircleAlert,
    FolderSearch,
    Library,
    RefreshCw,
  } from "@lucide/svelte";
  import { onMount, tick } from "svelte";

  import { invalidate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { cn } from "#lib/components/cn.ts";
  import { buttonClasses } from "#lib/components/ui/button/looks.ts";
  import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbPage,
    BreadcrumbSeparator,
  } from "#lib/components/ui/breadcrumb/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { DEFAULT_LIBRARY_VIEW, type Platform } from "#lib/ipc/bindings.ts";
  import { coverLook } from "#lib/library/cover-look.ts";
  import CoverImage from "#lib/library/CoverImage.svelte";
  import { coverTileLook } from "#lib/library/cover-tile.ts";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import { ANDROID_PLAIN_TILE } from "#lib/library/plain-tile-look.ts";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import {
    type ActionGroupLook,
    actionGroupLook,
    emptyPageWidth,
  } from "#lib/page/action-group.ts";
  import AndroidTopAppBar from "#lib/page/AndroidTopAppBar.svelte";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import {
    ANDROID_PHONE_EMPTY,
    EMPTY_ACTION_GAP,
    WORDS_ALONE_ON_ITS_SIDE,
  } from "#lib/page/empty-action.ts";
  import EmptyState from "#lib/page/EmptyState.svelte";
  import PageHeading from "#lib/page/PageHeading.svelte";
  import PageToolbar from "#lib/page/PageToolbar.svelte";
  import { hasTopTabBar, isPhone, phoneOf } from "#lib/page/platform.ts";
  import { problemLook } from "#lib/page/problem-look.ts";
  import { backIcon } from "#lib/page/top-bar.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { TODAYS_PROBLEM_ACTIONS } from "#lib/reader/problem-actions.ts";
  import ProblemHeading from "#lib/reader/ProblemHeading.svelte";
  import { PROBLEM_TEXT, problemLayout } from "#lib/reader/problem-heading.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { writerStandIn } from "#lib/screenshot-mode/stand-ins.ts";
  import { CREATOR_SERIES } from "#lib/series/creator-series.ts";
  import { IPHONE_COVERS_TRACK } from "#lib/series/iphone-covers.ts";
  import { rolesWording } from "#lib/series/creator-role.ts";
  import { barChip, SERIES_CHIP } from "#lib/series/series-chip.ts";
  import { SERIES_CONTROL } from "#lib/series/series-control.ts";

  import type { PageProps } from "./$types";

  const DESKTOPS: readonly Platform[] = ["linux", "macos", "windows"];
  const BACK_ICON_SIZE = 20;
  const ICON_SIZE = 16;
  const ANDROID_BUTTON_ICON_SIZE = 20;
  const LIBRARY_COVERS = coverLook(DEFAULT_LIBRARY_VIEW.coversPerRow);
  const TODAYS_ACTIONS: ActionGroupLook = {
    group: "flex flex-wrap justify-center gap-sm",
    main: "",
    other: SERIES_CONTROL,
  };

  let { data }: PageProps = $props();

  const screenshotMode = getScreenshotMode();
  const width = new WindowWidth();
  const isWide = $derived(width.current === "expanded");
  const platform = $derived(data.appInfo.platform);
  const phone = $derived(phoneOf(platform, width.current));
  const isAndroidPhone = $derived(phone === "android");
  const isAndroid = $derived(platform === "android");
  const isOnPhone = $derived(isPhone(platform, width.current));
  const hasTabsAtTop = $derived(hasTopTabBar(platform, width.current));
  const tile = $derived(coverTileLook(platform));
  const actions = $derived(
    actionGroupLook(
      platform,
      emptyPageWidth(platform, width.current),
      TODAYS_ACTIONS,
    ),
  );
  const problemActions = $derived(
    actionGroupLook(
      platform,
      emptyPageWidth(platform, width.current),
      TODAYS_PROBLEM_ACTIONS,
    ),
  );
  const hasToolbar = $derived(DESKTOPS.includes(platform) && isWide);
  const look = $derived(screenshotMode.isOn ? standInLook : realLook);
  const shownName = $derived(
    screenshotMode.isOn ? writerStandIn(data.name) : data.name,
  );
  const layout = $derived(
    problemLayout(platform, emptyPageWidth(platform, width.current)),
  );
  let isReadingAgain = $state(false);
  let attempts = $state(0);
  let tryAgainButton: HTMLButtonElement | null = $state(null);

  onMount(() =>
    listenForLibraryChanges(() => {
      invalidate(CREATOR_SERIES).catch(reportFailure);
    }, reportFailure),
  );

  async function readAgain(): Promise<void> {
    if (isReadingAgain) {
      return;
    }
    isReadingAgain = true;
    try {
      await invalidate(CREATOR_SERIES);
    } catch (error) {
      reportError(error);
    } finally {
      isReadingAgain = false;
    }
    attempts += 1;
    await tick();
    (data.series.kind === "failed"
      ? tryAgainButton
      : document.querySelector<HTMLElement>("main h1")
    )?.focus();
  }

  const back = $derived(
    data.from === undefined
      ? {
          href: resolve("/(app)"),
          label: m.series_back_label(),
        }
      : backToSeries(data.from),
  );

  function backToSeries(from: { id: string; title: string }) {
    const href = resolve("/(app)/series/[id]", { id: from.id });
    return screenshotMode.isOn
      ? {
          href,
          label: m.reader_back_to_the_series(),
        }
      : {
          href,
          label: m.creator_back_to({ title: from.title }),
        };
  }

  function countLine(found: readonly unknown[]): string {
    return found.length > 0
      ? m.creator_series_count({ count: found.length })
      : m.creator_no_series();
  }
</script>

{#if hasToolbar}
  <PageToolbar>
    <Breadcrumb
      aria-label={m.series_breadcrumb()}
      class="flex items-center text-small text-muted min-inline-none"
    >
      <BreadcrumbItem class="shrink-0">
        <a
          href={resolve("/(app)")}
          data-back-link={data.from === undefined || undefined}
          class="transition-control hover:text-foreground"
        >
          {m.series_back()}
        </a>
      </BreadcrumbItem>
      {#if data.from !== undefined}
        <BreadcrumbSeparator />
        <BreadcrumbItem class="min-inline-none">
          <a
            href={back.href}
            data-back-link
            class="block truncate transition-control max-inline-creator-crumb hover:text-foreground"
          >
            {screenshotMode.isOn ? m.series_back() : data.from.title}
          </a>
        </BreadcrumbItem>
      {/if}
      <BreadcrumbSeparator />
      <BreadcrumbItem>
        <BreadcrumbPage class="text-foreground">{shownName}</BreadcrumbPage>
      </BreadcrumbItem>
    </Breadcrumb>
  </PageToolbar>
{:else if isAndroid && data.series.kind === "read"}
  <AndroidTopAppBar
    title={shownName}
    back={{ href: back.href, label: back.label }}
    subtitle={countLine(data.series.series)}
  />
{:else}
  <header
    class={[
      "narrow-desktop:-mbs-md narrow-desktop:pbe-md",
      hasTabsAtTop
        ? "block-top-tab-bar-row flex items-center pbe-native-large-title-above"
        : "-ms-page-start -mbs-title-gap ps-series-bar-start pbe-xs ios:max-medium:ps-page-start",
    ]}
  >
    {#if isOnPhone || isAndroid}
      <a
        href={back.href}
        data-back-link
        aria-label={back.label}
        class={cn(
          buttonClasses("header-control", platform, {
            width: isAndroid ? "compact" : width.current,
          }),
          "android:m-xs",
        )}
      >
        <Icon name={backIcon(platform)} />
      </a>
    {:else}
      <a
        href={back.href}
        data-back-link
        aria-label={back.label}
        class={cn(
          "flex items-center justify-center rounded-full",
          hasTabsAtTop ? barChip(platform, width.current) : SERIES_CHIP,
        )}
      >
        {#if hasTabsAtTop}
          <Icon name={backIcon(platform)} class="rtl:-scale-x-100" />
        {:else}
          <ChevronLeft size={BACK_ICON_SIZE} aria-hidden="true" />
        {/if}
      </a>
    {/if}
  </header>
{/if}
{#if data.series.kind === "read"}
  {const found = $derived(data.series.series)}
  <div
    class={[
      "flex flex-1 flex-col",
      !isAndroid && "gap-lg expanded:gap-xl",
      hasToolbar && "pbs-xl",
    ]}
  >
    {#if !isAndroid}
      <div class="flex flex-col gap-2xs">
        {#if isOnPhone || hasTabsAtTop}
          <PageHeading title={shownName} size="large" />
        {:else}
          <h1
            tabindex="-1"
            class="text-page-title font-bold tracking-tight expanded:text-series-title"
          >
            {shownName}
          </h1>
        {/if}
        {#if found.length > 0}
          <p class="text-small text-muted">{countLine(found)}</p>
        {/if}
      </div>
    {/if}
    {#if found.length > 0}
      <ul
        aria-label={m.creator_series_list({ name: shownName })}
        class={[
          "grid",
          hasTabsAtTop
            ? ["grid-cols-covers-fit", LIBRARY_COVERS.gap]
            : [
                "grid-cols-3 gap-y-cover-row expanded:grid-cols-6 expanded:gap-x-xl expanded:gap-y-cover-row-wide",
                isAndroidPhone ? "gap-x-sm pbs-sm" : "gap-x-md",
              ],
        ]}
        style={phone === "ios" ? IPHONE_COVERS_TRACK : undefined}
      >
        {#each found as series (series.id)}
          {const shown = $derived(look(series))}
          {const role = $derived(rolesWording(series.roles))}
          <li class="min-inline-none">
            <a
              href={resolve("/(app)/series/[id]", { id: series.id })}
              class={cn(
                "flex flex-col gap-icon-gap expanded:gap-sm",
                isAndroidPhone && tile.captionedLink,
              )}
            >
              <span
                class={cn(
                  "relative aspect-cover overflow-hidden rounded-cover border border-cover-edge bg-chip",
                  ANDROID_PLAIN_TILE.cover,
                  tile.cover,
                )}
              >
                <CoverImage cover={shown.cover} {coverUrl} />
              </span>
              <span class="flex flex-col min-inline-none">
                <span
                  class={cn(
                    "line-clamp-2 text-small font-medium ios:max-medium:text-footnote ios:max-medium:font-native-tile-title",
                    ANDROID_PLAIN_TILE.title,
                    isAndroidPhone && tile.title,
                  )}
                >
                  {shown.title}
                </span>
                {#if role !== null}
                  <span
                    class={cn(
                      "text-caption text-muted",
                      ANDROID_PLAIN_TILE.line,
                      isAndroidPhone && tile.meta,
                    )}
                  >
                    {role}
                  </span>
                {/if}
              </span>
            </a>
          </li>
        {/each}
      </ul>
    {:else}
      <EmptyState
        icon={FolderSearch}
        iconName="folder-search"
        iosIcon="folder-search"
        title={m.creator_empty({ name: shownName })}
        body={m.creator_empty_body()}
        class={isAndroidPhone ? ANDROID_PHONE_EMPTY : WORDS_ALONE_ON_ITS_SIDE}
      >
        <div class={cn(actions.group, EMPTY_ACTION_GAP)}>
          <a href={resolve("/(app)")} class={actions.other}>
            {#if isAndroid}
              <Icon name="library" size={ANDROID_BUTTON_ICON_SIZE} />
            {:else}
              <Library size={ICON_SIZE} aria-hidden="true" />
            {/if}
            {m.series_back_label()}
          </a>
        </div>
      </EmptyState>
    {/if}
  </div>
{:else}
  <div
    class={[
      "flex flex-1 items-center justify-center pbe-empty-lift",
      hasToolbar && "pbs-xl",
    ]}
  >
    {#key attempts}
      <section
        role="alert"
        class="flex flex-col gap-lg inline-full max-inline-damaged-book"
      >
        <ProblemHeading
          icon={CircleAlert}
          {layout}
          look={problemLook(platform)}
        >
          {m.creator_failed({ name: shownName })}
        </ProblemHeading>
        <p class={["text-body expanded:text-small", PROBLEM_TEXT[layout]]}>
          {m.library_unchanged()}
        </p>
        <div class={problemActions.group}>
          <button
            bind:this={tryAgainButton}
            type="button"
            class={problemActions.main}
            aria-disabled={isReadingAgain}
            aria-busy={isReadingAgain}
            onclick={() => void readAgain()}
          >
            <RefreshCw size={ICON_SIZE} aria-hidden="true" />
            {m.library_try_again()}
          </button>
          <a href={resolve("/(app)")} class={problemActions.other}>
            <Library size={ICON_SIZE} aria-hidden="true" />
            {m.series_back_label()}
          </a>
        </div>
      </section>
    {/key}
  </div>
{/if}
