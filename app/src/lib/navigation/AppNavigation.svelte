<script lang="ts">
  import { type Snippet, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import { afterNavigate, beforeNavigate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { navigating, page } from "$app/state";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import {
    isAndroidTabletUpright,
    keepOwnForm,
    NARROW_POINTER_QUERY,
    paneFoldQuery,
    WindowWidth,
  } from "#lib/page/breakpoints.ts";
  import { currentPlatform, isPointer } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { categorySource } from "#lib/library/category-source.svelte.ts";
  import { tabKey } from "#lib/library/library-tabs.ts";
  import {
    makesToastRoom,
    NAVIGATION_TOAST_ROOM,
  } from "#lib/notices/toast-room.ts";

  import type { OpenSearch } from "./bottom-search.svelte.ts";
  import { DESTINATIONS, SIDE_END_SECTION } from "./destinations";
  import NavigationIcon from "./NavigationIcon.svelte";
  import { pageShownLink } from "./page-shown-link.ts";
  import { paneArrowKeys } from "./pane-arrow-keys.ts";
  import PaneToggle from "./PaneToggle.svelte";
  import { type Section, SECTION_ROUTE_IDS } from "./sections";
  import { getSidebarSetting } from "./sidebar.svelte.ts";
  import type { BackGoesUp } from "./back-goes-up";
  import { TabPress } from "./tab-press.svelte.ts";
  import { COLLAPSED_TAB_BAR_LOOK, tabBarLook } from "./tab-bar.ts";

  const ICON_SIZE = 22;

  type HistoryMoves = Pick<BackGoesUp, "isPassingThrough" | "isMoving">;
  const STILL_HISTORY: HistoryMoves = {
    isPassingThrough: false,
    isMoving: false,
  };

  let {
    current,
    attention,
    isCollapsed = false,
    openSearch,
    isAbovePage = false,
    onOpenTabTap,
    historyMoves = STILL_HISTORY,
  }: {
    current: Section;
    attention?: Snippet<[{ isFolded: boolean }]> | undefined;
    isCollapsed?: boolean;
    openSearch?: OpenSearch | undefined;
    isAbovePage?: boolean;
    onOpenTabTap?: ((event: MouseEvent) => void) | undefined;
    historyMoves?: HistoryMoves;
  } = $props();

  const ownForm = keepOwnForm();
  const platform = currentPlatform();
  const width = new WindowWidth();
  const isNarrowWithPointer = new MediaQuery(NARROW_POINTER_QUERY);
  const isBottomBar = $derived(
    width.current === "compact" &&
      !(isPointer(platform) && isNarrowWithPointer.current),
  );
  const platformLook = $derived(tabBarLook(platform, isAndroidTabletUpright()));
  const look = $derived(isCollapsed ? COLLAPSED_TAB_BAR_LOOK : platformLook);
  const sidebar = getSidebarSetting();
  const isNarrowPane = new MediaQuery(paneFoldQuery(platform));
  const isFolded = $derived(sidebar.isHidden || isNarrowPane.current);

  const currentIndex = $derived(
    DESTINATIONS.findIndex(({ section }) => section === current),
  );

  let navigation: HTMLElement | undefined = $state();
  let arriving: Section | undefined = $state();
  let shownSection: Section | undefined = $state();
  const shown = $derived(shownSection ?? current);
  const waitsForThePagesFirstPaint = platform === "android";
  let aimedAt: Section | undefined;
  let showing: number | undefined;
  let settling: number | undefined;
  const press = new TabPress(
    {
      request: (callback) => requestAnimationFrame(callback),
      cancel: (handle) => {
        cancelAnimationFrame(handle);
      },
    },
    {
      start: (ms, callback) => window.setTimeout(callback, ms),
      stop: (handle) => {
        clearTimeout(handle);
      },
    },
  );

  /** Moves the chosen tab to the page's section, skipping the screens the app only passes through on its way. */
  function aimAt(next: Section): void {
    if (historyMoves.isPassingThrough || aimedAt === next) {
      return;
    }
    const isFirst = aimedAt === undefined;
    aimedAt = next;
    stopShowing();
    if (isFirst) {
      shownSection = next;
      return;
    }
    if (!waitsForThePagesFirstPaint) {
      shownSection = next;
      arriving = next;
      return;
    }
    showing = requestAnimationFrame(() => {
      showing = requestAnimationFrame(() => {
        showing = undefined;
        shownSection = next;
        arriving = next;
      });
    });
  }

  function stopShowing(): void {
    if (showing !== undefined) {
      cancelAnimationFrame(showing);
      showing = undefined;
    }
  }

  $effect(() => {
    const next = current;
    untrack(() => {
      aimAt(next);
    });
  });

  $effect(() => {
    if (arriving === undefined) {
      return;
    }
    const frame = requestAnimationFrame(endArrivalOnceStill);
    return () => {
      cancelAnimationFrame(frame);
    };
  });

  $effect(() => () => {
    press.stop();
    stopShowing();
    if (settling !== undefined) {
      cancelAnimationFrame(settling);
    }
  });

  beforeNavigate(({ complete }) => {
    complete.catch(() => {
      settling = requestAnimationFrame(settleUnlessStillMoving);
    });
  });

  afterNavigate(() => {
    if (!historyMoves.isPassingThrough) {
      aimAt(current);
      press.settled(current);
    }
  });

  function settleUnlessStillMoving(): void {
    settling = undefined;
    const isHistoryMoving =
      historyMoves.isMoving || historyMoves.isPassingThrough;
    if (navigating.to === null && !isHistoryMoving) {
      press.settled(current);
    }
  }

  function endArrivalOnceStill(): void {
    const isMoving = navigation
      ?.getAnimations({ subtree: true })
      .some((motion) => motion instanceof CSSAnimation);
    if (isMoving === true) {
      return;
    }
    if (arriving !== undefined) {
      press.arrived(arriving);
    }
    arriving = undefined;
  }

  const backLabel = $derived(openSearch?.backLabel ?? m.search_back);

  function closeSearch(event: MouseEvent): void {
    event.preventDefault();
    openSearch?.close();
  }

  function tapHandlerOf(
    isSelected: boolean,
    isWayBack: boolean,
  ): ((event: MouseEvent) => void) | undefined {
    if (isWayBack) {
      return openSearch === undefined ? undefined : closeSearch;
    }
    return isSelected ? onOpenTabTap : undefined;
  }

  function tabUnder(target: EventTarget | null): Section | undefined {
    const tab = target instanceof Element ? target.closest("[data-tab]") : null;
    if (tab === null || navigation?.contains(tab) !== true) {
      return undefined;
    }
    return DESTINATIONS.find(
      ({ section }) => section === tab.getAttribute("data-tab"),
    )?.section;
  }
</script>

<svelte:window
  onpointerdown={(event: PointerEvent) => {
    press.pointerWentDown(tabUnder(event.target));
  }}
  onclick={(event: MouseEvent) => {
    press.clicked(tabUnder(event.target), event.defaultPrevented, current);
  }}
/>

<nav
  data-app-navigation
  {...ownForm}
  bind:this={navigation}
  {@attach isBottomBar && makesToastRoom(NAVIGATION_TOAST_ROOM)}
  aria-label={m.navigation_label()}
  data-sidebar-hidden={sidebar.isHidden || undefined}
  onanimationend={endArrivalOnceStill}
  class={[
    "shrink-0 border-bs border-border ps-safe-start pbe-safe-bottom medium:flex medium:flex-col medium:border-bs-0 medium:pbs-safe-top medium:inline-rail expanded:inline-sidebar max-medium:while-phone-picks:hidden",
    "desktop-shell:flex desktop-shell:flex-col desktop-shell:border-e desktop-shell:border-bs-0 desktop-shell:border-sidebar-edge desktop-shell:bg-shell-ground desktop-shell:pbs-safe-top desktop-shell:inline-sidebar-desktop windows:desktop-shell:border-e-0 sidebar-hidden:inline-sidebar-hidden",
    look.ground,
    look.bar,
    isAbovePage && "z-tab-bar",
  ]}
>
  {#if platform === "windows"}
    <div
      class="hidden items-center px-xs block-pointer-target desktop-shell:flex"
    >
      <PaneToggle />
    </div>
  {:else}
    <p
      title={m.app_name()}
      class="hidden truncate px-xl pbs-xl pbe-xl text-brand font-bold tracking-tight expanded:block desktop-shell:flex desktop-shell:items-center desktop-shell:px-lg desktop-shell:pbs-none desktop-shell:pbe-none desktop-shell:text-body desktop-shell:font-semibold desktop-shell:tracking-normal desktop-shell:min-block-toolbar sidebar-hidden:hidden"
    >
      {m.app_name()}
    </p>
  {/if}
  <ul
    {@attach platform === "windows" && paneArrowKeys}
    class={[
      "flex p-sm medium:flex-1 medium:flex-col medium:gap-md expanded:gap-xs expanded:px-md expanded:pbs-none expanded:pbe-xl desktop-shell:flex-1 desktop-shell:flex-col desktop-shell:gap-xs desktop-shell:p-sm windows:desktop-shell:px-xs linux:desktop-shell:gap-2xs linux:desktop-shell:px-md linux:desktop-shell:pbe-md sidebar-hidden:pbs-sm linux:sidebar-hidden:px-sm",
      look.row,
    ]}
  >
    <li
      aria-hidden="true"
      style:--tab-index={currentIndex}
      style:--tab-count={DESTINATIONS.length}
      class={[
        "pointer-events-none absolute inset-s-none inset-bs-none inset-be-none hidden translate-to-tab rounded-full transition-transform inline-tab motion-navigation:duration-slide motion-navigation:ease-glass",
        look.glassPill,
      ]}
    ></li>
    {#each DESTINATIONS as destination (destination.section)}
      {const isSelected = $derived(destination.section === current)}
      {const isShown = $derived(destination.section === shown)}
      {const isWayBack = $derived(isCollapsed && isSelected)}
      {const isArriving = $derived(destination.section === arriving)}
      {const isAtSideEnd = $derived(destination.section === SIDE_END_SECTION)}
      {const href = $derived(resolve(SECTION_ROUTE_IDS[destination.section]))}
      {#if isAtSideEnd && attention !== undefined}
        <li class="hidden desktop-shell:mbs-auto desktop-shell:flex">
          {@render attention({ isFolded })}
        </li>
      {/if}
      <li
        class={[
          "flex-1 min-inline-none medium:flex-none desktop-shell:flex-none",
          look.cell,
          isCollapsed && !isSelected && "hidden",
          isAtSideEnd &&
            (attention === undefined
              ? "medium:mbs-auto desktop-shell:mbs-auto"
              : "medium:mbs-auto desktop-shell:mbs-none"),
        ]}
      >
        <Tooltip
          label={isFolded ? destination.label() : undefined}
          side={document.documentElement.dir === "rtl" ? "left" : "right"}
          onclick={tapHandlerOf(isSelected, isWayBack)}
          onpointerup={(event: PointerEvent) => {
            press.lifted(destination.section, event.button, current);
          }}
          onpointercancel={() => {
            press.longPressed();
          }}
          oncontextmenu={() => {
            press.longPressed();
          }}
        >
          {#snippet child({ props })}
            <a
              {...props}
              {...pageShownLink(href, page.url)}
              {href}
              aria-current={isSelected && !isWayBack ? "page" : undefined}
              aria-label={isWayBack ? backLabel() : undefined}
              data-back-link={(isWayBack && openSearch === undefined) ||
                undefined}
              data-tab={destination.section}
              class={[
                "group relative flex flex-col items-center gap-xs text-caption transition-control min-block-touch-target medium:py-2xs expanded:flex-row expanded:gap-md expanded:rounded-row expanded:px-md expanded:text-label windows:focus-visible:ring-1 windows:focus-visible:ring-native-focus-ring-inner windows:focus-visible:focus-ring desktop-shell:flex-row desktop-shell:gap-sidebar-row-gap desktop-shell:rounded-sidebar-row desktop-shell:px-sidebar-row-inline desktop-shell:py-none desktop-shell:block-sidebar-row desktop-shell:min-block-sidebar-row sidebar-hidden:justify-center sidebar-hidden:px-none",
                look.tab,
                isShown
                  ? "expanded:bg-accent-soft windows:before:absolute windows:before:inset-y-none windows:before:inset-s-none windows:before:my-auto windows:before:rounded-full windows:before:bg-native-nav-indicator windows:before:block-windows-indicator-length windows:before:inline-windows-indicator desktop-shell:bg-sidebar-selection desktop-shell:font-medium desktop-shell:text-on-sidebar-selection"
                  : "expanded:text-sidebar-ink expanded:hover:tint-hover expanded:active:tint-pressed desktop-shell:font-regular desktop-shell:hover:bg-sidebar-accent desktop-shell:hover:text-on-sidebar-accent windows:desktop-shell:active:bg-native-nav-item-pressed windows:desktop-shell:active:text-on-sidebar-accent",
                isShown ? look.currentTab : look.otherTab,
              ]}
            >
              <span
                class={[
                  "relative flex items-center justify-center rounded-full block-2xl inline-pill expanded:block-auto expanded:inline-auto desktop-shell:block-auto desktop-shell:inline-auto",
                  look.iconHolder,
                  !isSelected &&
                    "max-expanded:group-hover:tint-hover max-expanded:group-active:tint-pressed",
                  "android:max-medium:isolate android:max-expanded:motion-navigation:data-held-press:tint-pressed",
                ]}
                data-held-press={press.held === destination.section ||
                  undefined}
                data-ripple-part={platform === "android" || undefined}
              >
                <span
                  data-slot="navigation-pill"
                  class={[
                    "absolute inset-none rounded-full bg-accent-soft transition-opacity expanded:hidden desktop-shell:hidden motion-navigation:duration-fade motion-navigation:ease-out",
                    "android:motion-navigation:duration-grow android:motion-navigation:ease-emphasized android:max-medium:motion-navigation:duration-effects android:max-medium:motion-navigation:ease-effects",
                    look.tone,
                    !isShown && "opacity-0",
                    isArriving &&
                      "android:motion-navigation:animate-pill-grow android:max-medium:motion-navigation:animate-pill-spring",
                  ]}
                ></span>
                <NavigationIcon
                  section={destination.section}
                  isSelected={isShown}
                  {isArriving}
                  size={ICON_SIZE}
                  class={[
                    "relative android:max-medium:z-over-ripple macos:inactive:text-muted desktop-shell:block-sidebar-icon desktop-shell:inline-sidebar-icon",
                    look.icon,
                    isShown
                      ? "linux:desktop-shell:text-accent"
                      : "linux:desktop-shell:text-muted",
                    isShown && look.currentIcon,
                    isArriving &&
                      "ios:max-medium:motion-navigation:animate-nav-pop",
                  ]}
                />
              </span>
              <span
                data-label={destination.label()}
                class={[
                  "max-inline-full sidebar-hidden:sr-only",
                  look.name,
                  isCollapsed && "sr-only",
                ]}
              >
                {destination.label()}
              </span>
            </a>
          {/snippet}
        </Tooltip>
      </li>
    {/each}
  </ul>
  {#if platform === "macos" && categorySource.tabs.length > 0}
    <div class="hidden px-sm pbe-md desktop-shell:block">
      <p class="px-sm pbs-sm text-caption font-semibold text-muted">
        {m.library_categories()}
      </p>
      <ul aria-label={m.library_categories()} class="flex flex-col gap-2xs">
        {#each categorySource.tabs as tab (tab.id)}
          {const key = $derived(tabKey(tab.id))}
          <li>
            <button
              type="button"
              aria-current={categorySource.chosen === key ? "true" : undefined}
              class={[
                "flex items-center rounded-sidebar-row px-sm text-start text-small transition-control block-sidebar-row inline-full hover:bg-sidebar-accent",
                categorySource.chosen === key &&
                  "bg-sidebar-selection font-medium text-on-sidebar-selection",
              ]}
              onclick={() => {
                categorySource.choose(key);
              }}
            >
              <span class="truncate">{tab.name}</span>
            </button>
          </li>
        {/each}
      </ul>
    </div>
  {/if}
</nav>
