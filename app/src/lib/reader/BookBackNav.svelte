<script lang="ts">
  import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbPage,
    BreadcrumbSeparator,
  } from "#lib/components/ui/breadcrumb/index.ts";
  import type { BookPlace, Platform } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { isPhone, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { foregroundBackLook } from "./reader-bar.ts";
  import type { ReaderWayBack } from "./reader-way-back.ts";
  import ReaderBackArrow from "./ReaderBackArrow.svelte";

  const NAV =
    "flex items-center gap-xs self-start px-reader-bar-inline pbs-reader-bar-top min-inline-none expanded:px-lg expanded:pbs-md";
  const SERIES_NAME = "truncate text-small text-muted expanded:hidden";
  const ANDROID_NAV =
    "box-content flex items-center self-start ps-xs pbs-safe-top min-inline-none min-block-native-top-bar";
  const ANDROID_BACK =
    "native-target mx-xs flex shrink-0 items-center justify-center rounded-full text-foreground block-native-button inline-native-button hover:bg-hover active:bg-pressed focus-visible:focus-ring";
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

  const width = new WindowWidth();
  const isOnPhone = $derived(isPhone(platform, width.current));
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  const namesSeries = $derived(!(isOnPhone && platform === "ios"));
  const seriesName = $derived(isAndroidPhone ? ANDROID_BAR_TITLE : SERIES_NAME);
  const inLibraryPlace = $derived(
    place !== null && place.isInLibrary ? place : null,
  );
</script>

<nav
  aria-label={m.reader_breadcrumb()}
  class={isAndroidPhone ? ANDROID_NAV : NAV}
>
  <a
    href={wayBack.href}
    aria-label={wayBack.label}
    onclick={(event) => {
      event.preventDefault();
      void onBack();
    }}
    class={isAndroidPhone
      ? ANDROID_BACK
      : foregroundBackLook(platform, width.current)}
  >
    <ReaderBackArrow {platform} {isOnPhone} />
  </a>
  {#if inLibraryPlace !== null && namesSeries}
    <a
      href={wayBack.fallbackHref}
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
