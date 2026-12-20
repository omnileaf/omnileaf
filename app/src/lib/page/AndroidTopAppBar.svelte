<script lang="ts">
  import type { ResolvedPathname } from "$app/types";

  import { cn } from "#lib/components/cn.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";

  import { WindowWidth } from "./breakpoints";
  import { currentPlatform, isPhone } from "./platform";
  import { watchScrolled } from "./scrolled";
  import { watchTitleUnderBar } from "./title-under-bar";
  import {
    ANDROID_BAR_TITLE_INSET,
    ANDROID_PHONE_BACK_PRESS,
    ANDROID_PINNED_BAR,
    NATIVE_TOP_BAR,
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
  let barHeight = $state(0);
  let isTitleUnderBar = $state(false);

  $effect(() => {
    if (barHeight === 0) {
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
</script>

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
