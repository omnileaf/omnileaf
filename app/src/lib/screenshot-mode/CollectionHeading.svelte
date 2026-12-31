<script lang="ts">
  import type { Snippet } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import { keepsPhoneForm, WindowWidth } from "#lib/page/breakpoints.ts";
  import { FoldingBar } from "#lib/page/folding-bar.svelte.ts";
  import PageHeading from "#lib/page/PageHeading.svelte";
  import { hasTopTabBar, isPhone } from "#lib/page/platform.ts";
  import PageToolbar from "#lib/page/PageToolbar.svelte";
  import { TitleFold } from "#lib/page/title-fold.svelte.ts";
  import { watchHeadingUnderBar } from "#lib/page/title-under-bar.ts";
  import {
    ANDROID_PINNED_HEAD,
    foldingBarLook,
    hasLargeTitle as hasLargeTitleOn,
    IPAD_PINNED_HEAD,
    NATIVE_TOP_BAR,
    partlyFilledBar,
    type PinnedRow,
    TOP_BAR_FADE,
  } from "#lib/page/top-bar.ts";

  import ScreenshotModeLabel from "./ScreenshotModeLabel.svelte";

  interface Props {
    readonly title: string;
    readonly showsLabel: boolean;
    readonly count?: Snippet | undefined;
    readonly attention?: Snippet | undefined;
    readonly leading?: Snippet | undefined;
    readonly actions?: Snippet | undefined;
    readonly platform: Platform;
    readonly largeTitle?: boolean | undefined;
    readonly stacksCount?: boolean | undefined;
    readonly foldedCount?: string | undefined;
    readonly folding?: FoldingBar | undefined;
    readonly pinnedRow?: PinnedRow | undefined;
    readonly hidesListUnderBar?: boolean | undefined;
  }

  let {
    title,
    showsLabel,
    count,
    attention,
    leading,
    actions,
    platform,
    largeTitle,
    stacksCount = false,
    foldedCount,
    folding = new FoldingBar(),
    pinnedRow,
    hidesListUnderBar = false,
  }: Props = $props();

  const width = new WindowWidth();
  const foldingBar = $derived(foldingBarLook(platform));
  const hasLargeTitle = $derived(
    (largeTitle ?? hasLargeTitleOn(platform, width.current)) &&
      actions !== undefined,
  );
  const setsTitleBesideButtons = $derived(
    hasLargeTitle && platform === "ios" && keepsPhoneForm(),
  );
  let bar = $state<HTMLElement | null>(null);
  const stacksUnderTitle = $derived(
    stacksCount && platform === "android" && isPhone(platform, width.current),
  );
  const hasTabsAtTop = $derived(hasTopTabBar(platform, width.current));
  const isTitleFoldedIntoBar = $derived(folding.isTitleUnder && !hasTabsAtTop);
  const isAndroid = $derived(platform === "android");
  const centresFoldedTitle = $derived(
    leading !== undefined || (platform === "ios" && !hasTabsAtTop),
  );
  const titleFold = new TitleFold();
  const isBarFilled = $derived(
    isAndroid ? titleFold.shown >= 1 : isTitleFoldedIntoBar,
  );
  const foldedSubtitle = $derived(stacksUnderTitle ? foldedCount : undefined);

  $effect(() => {
    const heading = header?.querySelector("h1");
    if (!hasLargeTitle || bar === null || heading == null) {
      return;
    }
    const { top, bottom } = bar.getBoundingClientRect();
    return watchHeadingUnderBar(
      heading,
      setsTitleBesideButtons ? (top + bottom) / 2 : bottom,
      (isUnder) => {
        folding.isTitleUnder = isUnder;
      },
    );
  });

  function followTitle(followed: HTMLElement): (() => void) | undefined {
    return isAndroid ? titleFold.follow(followed) : undefined;
  }

  const TWO_ROW_START_INSET =
    "heading-two-rows:ios:medium:ps-xs android:medium:heading-two-rows:ps-xs";
  const FITS = ["roomy", "crowded", "stacked"] as const;

  let header: HTMLElement | undefined = $state();
  let buttons = $state<HTMLElement | null>(null);
  let fitIndex = $state(0);
  const roomNeeded: number[] = [];
  let fittedButtons = 0;

  const fitting = $derived(FITS[fitIndex]);

  function widthPastEnd(row: HTMLElement | null): number {
    return row === null ? 0 : row.scrollWidth - row.clientWidth;
  }

  function refit(heading: HTMLElement): boolean {
    const fitted = fitIndex;
    const buttonCount = buttons?.childElementCount ?? 0;
    if (buttonCount !== fittedButtons) {
      fittedButtons = buttonCount;
      roomNeeded.length = 0;
      fitIndex = 0;
    }
    if (getComputedStyle(heading).display !== "grid") {
      fitIndex = 0;
      return fitIndex !== fitted;
    }
    const drawnWidth = heading.scrollWidth - widthPastEnd(buttons);
    const overflows = drawnWidth > heading.clientWidth;
    const regained = roomNeeded[fitIndex - 1] ?? Number.POSITIVE_INFINITY;
    if (overflows && fitIndex < FITS.length - 1) {
      roomNeeded[fitIndex] = drawnWidth;
      fitIndex += 1;
    } else if (fitIndex > 0 && heading.clientWidth >= regained) {
      fitIndex -= 1;
    }
    return fitIndex !== fitted;
  }

  $effect(() => {
    if (header === undefined) {
      return;
    }
    const heading = header;
    let pendingFit: number | undefined;
    const fitSoon = (): void => {
      pendingFit ??= requestAnimationFrame(() => {
        pendingFit = undefined;
        if (refit(heading)) {
          fitSoon();
        }
      });
    };
    const observer = new ResizeObserver(fitSoon);
    observer.observe(heading);
    if (buttons !== null) {
      observer.observe(buttons);
    }
    return () => {
      if (pendingFit !== undefined) {
        cancelAnimationFrame(pendingFit);
      }
      observer.disconnect();
    };
  });
</script>

{#if hasLargeTitle && actions !== undefined}
  <div
    bind:this={bar}
    bind:offsetHeight={folding.height}
    {@attach followTitle}
    data-title-bar
    class={cn(
      "sticky -inset-bs-page-top z-series-bar -ms-page-start -me-page-end -mbs-page-top flex shrink-0 items-center pe-page-end pbs-page-top pbe-xs",
      !isAndroid && TOP_BAR_FADE.colors,
      NATIVE_TOP_BAR.edge,
      foldingBar.row,
      hasTabsAtTop && "pbe-folded-name",
      centresFoldedTitle && "grid grid-cols-folding-bar-leading ps-page-start",
      pinnedRow === undefined && isBarFilled
        ? NATIVE_TOP_BAR.scrolled
        : "border-transparent",
      pinnedRow !== undefined && ANDROID_PINNED_HEAD.surface[pinnedRow],
      hasTabsAtTop && hidesListUnderBar && IPAD_PINNED_HEAD.ground,
    )}
    style:background-color={isAndroid && pinnedRow === undefined
      ? partlyFilledBar(titleFold.shown)
      : undefined}
  >
    {#if centresFoldedTitle}
      <div class="flex items-center justify-self-start">
        {@render leading?.()}
      </div>
    {/if}
    <span
      aria-hidden="true"
      class={[
        "pointer-events-none truncate min-inline-none",
        !centresFoldedTitle && "flex-1",
        foldingBar.title,
        NATIVE_TOP_BAR.barTitle,
        hasTabsAtTop && "absolute inset-x-none inset-be-xs",
        !isAndroid && [
          TOP_BAR_FADE.opacity,
          isTitleFoldedIntoBar || (hasTabsAtTop && folding.isTitleUnder)
            ? "opacity-100"
            : "opacity-0",
        ],
      ]}
      style:opacity={isAndroid ? titleFold.shown : undefined}
    >
      {#if foldedSubtitle === undefined}
        {title}
      {:else}
        <span class="block truncate">{title}</span>
        <span class={NATIVE_TOP_BAR.barSubtitle}>{foldedSubtitle}</span>
      {/if}
    </span>
    <div
      class={[
        NATIVE_TOP_BAR.barButtonRow,
        centresFoldedTitle && "justify-self-end",
        hasTabsAtTop && "ms-auto min-block-native-target",
      ]}
    >
      {@render actions()}
    </div>
  </div>
{/if}
{#if hasTabsAtTop && !hasLargeTitle}
  <div
    aria-hidden="true"
    class="block-top-tab-bar-row shrink-0 pbe-folded-name"
  ></div>
{/if}
<PageToolbar
  class={cn(
    "@container text-body",
    isPhone(platform, width.current) && !hasLargeTitle && NATIVE_TOP_BAR.lift,
    setsTitleBesideButtons && "-mbs-bar-button-row",
  )}
>
  <header
    bind:this={header}
    data-crowded={fitting !== "roomy" || undefined}
    data-stacked={fitting === "stacked" || undefined}
    class={[
      "grid grid-cols-collection-heading items-center heading-two-rows:flex heading-two-rows:flex-wrap heading-two-rows:gap-x-title-count in-toolbar:flex in-toolbar:flex-1 in-toolbar:gap-sm in-toolbar:min-inline-none",
      stacksUnderTitle
        ? [
            "content-end heading-two-rows:gap-y-none",
            count === undefined
              ? "pbe-md min-block-medium-bar-title-alone"
              : "pbe-lg min-block-medium-bar-title",
          ]
        : [
            "heading-two-rows:gap-y-2xs",
            hasLargeTitle && "ios:max-medium:heading-two-rows:gap-y-xs",
            count === undefined &&
              !showsLabel &&
              "android:max-medium:heading-two-rows:gap-y-none",
          ],
      hasLargeTitle &&
        !setsTitleBesideButtons &&
        "ios:max-medium:pbs-large-title-room",
      setsTitleBesideButtons && [
        "content-center items-baseline pe-bar-buttons min-block-native-target",
        leading !== undefined && "ps-bar-button",
      ],
    ]}
  >
    <div
      class="col-start-1 row-start-1 flex flex-wrap items-baseline gap-x-title-count heading-two-rows:contents in-toolbar:flex-nowrap in-toolbar:min-inline-none in-toolbar:max-medium:flex in-toolbar:max-medium:flex-col in-toolbar:max-medium:items-start in-toolbar:max-medium:gap-none"
    >
      <div
        class={[
          "heading-two-rows:order-1 heading-stacked:basis-full in-toolbar:min-inline-none in-toolbar:max-medium:max-inline-full",
          attention !== undefined && "flex items-center",
        ]}
      >
        <PageHeading
          {title}
          size={hasLargeTitle || hasTabsAtTop ? "large" : "page"}
        />
        {@render attention?.()}
      </div>
      {#if count !== undefined}
        <div
          class={[
            "heading-two-rows:order-4 heading-crowded:basis-full in-toolbar:min-inline-none in-toolbar:max-medium:max-inline-full",
            !stacksUnderTitle && TWO_ROW_START_INSET,
          ]}
        >
          {@render count()}
        </div>
      {/if}
    </div>
    <div
      aria-hidden="true"
      class={[
        "hidden heading-two-rows:order-3 heading-two-rows:basis-full in-toolbar:max-medium:hidden",
        !setsTitleBesideButtons && "heading-two-rows:block",
      ]}
    ></div>
    {#if showsLabel}
      <div
        class={[
          "flex justify-self-start text-nowrap heading-one-row:col-span-full heading-one-row:row-start-2 heading-one-row:mbs-md heading-two-rows:order-5 heading-label-inline:col-start-2 heading-label-inline:row-start-1 heading-label-inline:ms-title-count heading-label-inline:ps-xs heading-label-below:col-span-full heading-label-below:row-start-2 heading-label-below:mbs-md heading-crowded:col-span-full heading-crowded:col-start-1 heading-crowded:row-start-2 heading-crowded:ms-none heading-crowded:mbs-md heading-crowded:ps-none in-toolbar:shrink-0",
          count === undefined && TWO_ROW_START_INSET,
          stacksUnderTitle && "heading-two-rows:mbs-xs",
        ]}
      >
        <ScreenshotModeLabel />
      </div>
    {/if}
    {#if actions !== undefined && !hasLargeTitle}
      <div
        bind:this={buttons}
        class="col-start-4 row-start-1 ms-title-count flex items-center justify-self-end *:native-target medium:gap-sm android:max-large:gap-none android:max-large:*:mx-xs android:max-large:*:block-native-button android:max-large:*:inline-native-button android:max-medium:*:text-native-on-icon-button-plain heading-two-rows:order-2 heading-two-rows:ms-auto heading-stacked:order-6 heading-stacked:col-span-full heading-stacked:col-start-1 heading-stacked:row-start-auto heading-stacked:mbs-sm heading-stacked:basis-full heading-stacked:justify-end in-toolbar:ms-auto in-toolbar:shrink-0"
      >
        {@render actions()}
      </div>
    {/if}
  </header>
</PageToolbar>
