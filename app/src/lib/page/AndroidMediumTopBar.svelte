<script lang="ts">
  import type { ResolvedPathname } from "$app/types";

  import { cn } from "#lib/components/cn.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";

  import { watchTitleUnderBar } from "./title-under-bar";
  import { ANDROID_PINNED_BAR, NATIVE_TOP_BAR } from "./top-bar";

  let {
    title,
    back,
    subtitle,
  }: {
    title: string;
    back: { href: ResolvedPathname; label: string };
    subtitle?: string | undefined;
  } = $props();

  const ARROW_SIZE = 24;
  const SUBTITLE =
    "text-native-collection-count/native-collection-count font-native-collection-count tracking-native-collection-count text-muted";

  let barHeight = $state(0);
  let isTitleUnderBar = $state(false);

  $effect(() => {
    if (barHeight === 0) {
      return;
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
  <Tooltip label={back.label}>
    {#snippet child({ props })}
      <a
        {...props}
        href={back.href}
        data-back-link
        aria-label={back.label}
        class="native-target mx-xs flex shrink-0 items-center justify-center rounded-full text-native-on-top-bar block-native-button inline-native-button hover:bg-hover active:bg-pressed"
      >
        <Icon name="arrow-left" size={ARROW_SIZE} class="rtl:-scale-x-100" />
      </a>
    {/snippet}
  </Tooltip>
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
</header>
<div
  class={["mbs-xs flex flex-col", subtitle === undefined ? "pbe-md" : "pbe-lg"]}
>
  <h1 tabindex="-1" class={[NATIVE_TOP_BAR.largeTitle, "wrap-anywhere"]}>
    {title}
  </h1>
  {#if subtitle !== undefined}
    <p class={SUBTITLE}>{subtitle}</p>
  {/if}
</div>
