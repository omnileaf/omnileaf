<script lang="ts">
  import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbPage,
    BreadcrumbSeparator,
  } from "#lib/components/ui/breadcrumb/index.ts";
  import type { BookPlace, Platform } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { isPhone } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { floatsReaderBars, foregroundBackLook } from "./reader-bar.ts";
  import { onPlainClick } from "./reader-origin.ts";
  import { leadsBackToSeries, type ReaderWayBack } from "./reader-way-back.ts";
  import ReaderBackArrow from "./ReaderBackArrow.svelte";

  const SERIES_NAME = "truncate text-small text-muted expanded:hidden";
  const ANDROID_BAR_TITLE =
    "truncate ps-xs pe-sm text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title text-foreground";

  let {
    place,
    platform,
    wayBack,
    onBack,
  }: {
    place: BookPlace | null;
    platform: Platform;
    wayBack: ReaderWayBack;
    onBack: () => Promise<void>;
  } = $props();

  const goToSeries = $derived(
    leadsBackToSeries(wayBack)
      ? onPlainClick(() => {
          void onBack();
        })
      : undefined,
  );
  const width = new WindowWidth();
  const isOnPhone = $derived(isPhone(platform, width.current));
  const isOnAndroidPhone = $derived(isOnPhone && platform === "android");
  const namesSeries = $derived(!(isOnPhone && platform === "ios"));
  const seriesName = $derived(
    isOnAndroidPhone ? ANDROID_BAR_TITLE : SERIES_NAME,
  );
  const inLibraryPlace = $derived(
    place !== null && place.isInLibrary ? place : null,
  );
</script>

<nav
  aria-label={m.reader_breadcrumb()}
  class={[
    "flex items-center gap-xs self-start max-inline-full min-inline-none expanded:ps-reader-side-start expanded:pe-reader-side-end expanded:pbs-md ios:gap-md android:expanded:pbs-reader-bar-top-wide",
    isOnAndroidPhone
      ? "ps-series-bar-start pe-series-bar-end pbs-safe-top"
      : "ps-reader-bar-start pe-reader-bar-end pbs-reader-bar-top",
  ]}
>
  <a
    href={wayBack.href}
    aria-label={wayBack.label}
    onclick={(event) => {
      event.preventDefault();
      void onBack();
    }}
    class={foregroundBackLook(platform, width.current)}
  >
    <ReaderBackArrow
      {platform}
      isKit={isOnPhone || floatsReaderBars(platform)}
    />
  </a>
  {#if inLibraryPlace !== null && namesSeries}
    <a
      href={wayBack.fallbackHref}
      onclick={goToSeries}
      aria-hidden="true"
      tabindex="-1"
      class={seriesName}
    >
      {inLibraryPlace.seriesTitle}
    </a>
    <Breadcrumb class="hidden text-small expanded:block">
      <BreadcrumbItem class="min-inline-none">
        <a
          href={wayBack.fallbackHref}
          onclick={goToSeries}
          class="block truncate text-muted transition-control max-inline-reader-crumb-series hover:text-foreground"
        >
          {inLibraryPlace.seriesTitle}
        </a>
      </BreadcrumbItem>
      <BreadcrumbSeparator class="text-muted" />
      <BreadcrumbItem class="min-inline-none">
        <BreadcrumbPage class="block truncate max-inline-reader-crumb-book">
          {inLibraryPlace.title}
        </BreadcrumbPage>
      </BreadcrumbItem>
    </Breadcrumb>
  {/if}
</nav>
