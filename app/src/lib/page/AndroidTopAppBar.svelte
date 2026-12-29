<script lang="ts">
  import type { ResolvedPathname } from "$app/types";

  import { cn } from "#lib/components/cn.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";

  import { WindowWidth } from "./breakpoints";
  import { currentPlatform, isPhone } from "./platform";
  import { watchScrolled } from "./scrolled";
  import { TitleFold } from "./title-fold.svelte";
  import {
    ANDROID_BAR_TITLE_INSET,
    ANDROID_PHONE_BACK_PRESS,
    ANDROID_PINNED_BAR,
    NATIVE_TOP_BAR,
    partlyFilledBar,
    TOP_BAR_FADE,
    UNDER_ANDROID_TOP_APP_BAR,
  } from "./top-bar";

  type Props = {
    title: string;
    back: { href: ResolvedPathname; label: string };
  } & (
    | { size?: "medium" | undefined; subtitle?: string | undefined }
    | { size: "small"; subtitle?: never }
  );

  let { title, back, subtitle, size = "medium" }: Props = $props();

  const ARROW_SIZE = 24;

  const platform = currentPlatform();
  const width = new WindowWidth();
  const isTitleInBar = $derived(size === "small");
  const isOnPhone = $derived(isPhone(platform, width.current));
  const titleFold = new TitleFold();
  let isScrolled = $state(false);
  const isFilled = $derived(isTitleInBar ? isScrolled : titleFold.shown >= 1);

  function followScroll(bar: HTMLElement): (() => void) | undefined {
    if (!isTitleInBar) {
      return titleFold.follow(bar);
    }
    const main = bar.closest("main");
    return main === null
      ? undefined
      : watchScrolled(main, (hasScrolled) => {
          isScrolled = hasScrolled;
        });
  }
</script>

<header
  {@attach followScroll}
  data-title-bar
  class={cn(
    ANDROID_PINNED_BAR,
    "ps-xs",
    isTitleInBar && TOP_BAR_FADE.colors,
    NATIVE_TOP_BAR.edge,
    isFilled ? NATIVE_TOP_BAR.scrolled : "border-transparent",
  )}
  style:background-color={isTitleInBar
    ? undefined
    : partlyFilledBar(titleFold.shown)}
>
  <Tooltip label={back.label} {...isOnPhone ? UNDER_ANDROID_TOP_APP_BAR : {}}>
    {#snippet child({ props })}
      <a
        {...props}
        href={back.href}
        data-back-link
        aria-label={back.label}
        class={[
          "native-target mx-xs flex shrink-0 items-center justify-center rounded-full text-native-on-top-bar block-native-button inline-native-button hover:bg-hover active:bg-pressed",
          isOnPhone && ANDROID_PHONE_BACK_PRESS,
        ]}
      >
        <Icon name="arrow-left" size={ARROW_SIZE} class="rtl:-scale-x-100" />
      </a>
    {/snippet}
  </Tooltip>
  {#if isTitleInBar}
    <h1
      tabindex="-1"
      class={[
        "flex-1 truncate min-inline-none",
        ANDROID_BAR_TITLE_INSET,
        NATIVE_TOP_BAR.barTitle,
      ]}
    >
      {title}
    </h1>
  {:else}
    <span
      aria-hidden="true"
      class={[
        "pointer-events-none flex-1 truncate ps-xs pe-sm min-inline-none",
        NATIVE_TOP_BAR.barTitle,
      ]}
      style:opacity={titleFold.shown}
    >
      {title}
    </span>
  {/if}
</header>
{#if !isTitleInBar}
  <h1
    tabindex="-1"
    class={[
      "wrap-anywhere",
      NATIVE_TOP_BAR.largeTitle,
      isOnPhone && "mbs-medium-title-slack",
      subtitle === undefined && "pbe-md",
    ]}
  >
    {title}
  </h1>
  {#if subtitle !== undefined}
    <p class={[NATIVE_TOP_BAR.countLine, "mbe-lg text-muted"]}>{subtitle}</p>
  {/if}
{/if}
