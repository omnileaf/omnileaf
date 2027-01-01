<script lang="ts">
  import { onMount, type Snippet, untrack } from "svelte";
  import { on } from "svelte/events";

  import {
    afterNavigate,
    beforeNavigate,
    type AfterNavigate,
    type BeforeNavigate,
    type NavigationType,
    type OnNavigate,
    onNavigate,
  } from "$app/navigation";
  import { page } from "$app/state";
  import { getAnimationsSetting } from "#lib/appearance/animations.svelte.ts";
  import type { SwipeEdge } from "#lib/ipc/bindings.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { getLanguageSetting } from "#lib/language/language.svelte.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import PageNoticeSlot from "#lib/notices/PageNoticeSlot.svelte";
  import {
    isAndroidTabletUpright,
    WindowWidth,
  } from "#lib/page/breakpoints.ts";
  import type { SystemMotion } from "#lib/page/display-modes.ts";
  import { watchScrolled } from "#lib/page/scrolled.ts";
  import { TOP_BAR_FADE } from "#lib/page/top-bar.ts";
  import { getBookPresence } from "#lib/reader/book-presence.svelte.ts";
  import { READER_ROUTE_ID } from "#lib/reader/reader-route.ts";
  import { DEFAULT_LOOK } from "#lib/reader/reader-settings.svelte.ts";

  import AndroidBackLayers from "./AndroidBackLayers.svelte";
  import { depth } from "./android-back";
  import { getAndroidBackPreview } from "./android-back-preview.svelte";
  import { CoverFlight, type CoverMotion } from "./cover-flight";
  import { getBackGoesUp } from "./back-goes-up";
  import { bookLiftFor } from "./book-lift";
  import { wayBackFrom } from "./back-link";
  import { backSwipeEdge, directionOf } from "./back-swipe";
  import {
    holdScrollPlace,
    holdScrollTop,
    leftToScroll,
    placeAmongRows,
    placeOf,
    type ScrollPlace,
  } from "./hold-scroll";
  import { isMadeByApp, isStaying } from "./navigate-to";
  import { followBackOutOfPage } from "./page-back-preview";
  import { SEARCH_ROUTE_ID } from "#lib/search/search-route.ts";
  import { getScrollMemory } from "./scroll-memory";
  import { isInAppShell, SECTION_ROUTE_IDS } from "./sections";
  import { focusArrival } from "./page-heading";
  import { ReaderVeil } from "./reader-veil.svelte";
  import ReaderVeilLayer from "./ReaderVeil.svelte";
  import { areaStyle, getPreviousScreens, showCopy } from "./previous-screens";
  import {
    screenMotion,
    type ScreenMotion,
    type ScreenStep,
    screenStep,
  } from "./screen-transition";
  import { ScreenTransition } from "./screen-transition.svelte";
  import ScreenBehindSwipe from "./ScreenBehindSwipe.svelte";
  import { SwipedScreen } from "./swiped-screen.svelte";
  import { waysBackFrom } from "./ways-back";

  interface StepMotion {
    readonly step: ScreenStep;
    readonly play: () => void;
  }

  const SWITCH = '[role="switch"]';
  const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

  let {
    isIos,
    isAndroid = false,
    isFullScreen = false,
    children,
  }: {
    isIos: boolean;
    isAndroid?: boolean;
    isFullScreen?: boolean;
    children: Snippet;
  } = $props();

  const androidBack = getAndroidBackPreview();
  const language = getLanguageSetting();
  const animations = getAnimationsSetting();
  const screenTransition = new ScreenTransition();
  const readerVeil = new ReaderVeil();
  const bookLift = bookLiftFor(document);
  const bookPresence = getBookPresence();
  const coverFlight = new CoverFlight();
  const screenshotMode = getScreenshotMode();
  let shownDepth = depth.level;
  let fallbackTransition: StepMotion | undefined;
  const backGoesUp = getBackGoesUp();
  const width = new WindowWidth({ isOwn: untrack(() => isAndroid) });
  const movesAsOnPhone = $derived(
    isAndroid && (width.current === "compact" || isAndroidTabletUpright()),
  );
  const previousScreens = getPreviousScreens();
  const swiped = new SwipedScreen({
    isOn: () => isIos,
    backPathFrom,
    goBack,
  });

  let isScrolled = $state(false);
  let stopHoldingScroll: (() => void) | undefined;
  let hasArrivedInShell = false;
  let focusedAtLink: Element | null = null;
  const scrollMemory = getScrollMemory();
  const screenShown = $derived(
    `${page.url.pathname} ${language.resolved} ${width.current}`,
  );

  function backPathFrom(screen: HTMLElement): string | undefined {
    const link = wayBackFrom(screen);
    return link === undefined ? undefined : new URL(link.href).pathname;
  }

  function goBack(): boolean {
    const link =
      swiped.element === undefined ? undefined : wayBackFrom(swiped.element);
    link?.click();
    return link !== undefined;
  }

  function isOnSwitch(event: Event): boolean {
    return (
      event.target instanceof Element && event.target.closest(SWITCH) !== null
    );
  }

  function forgetCopiesOnSettingChange(screen: HTMLElement): () => void {
    const forgetCopies = () => {
      previousScreens.forgetAll();
    };
    const stopWatchingChoices = on(screen, "change", forgetCopies);
    const stopWatchingSwitches = on(screen, "click", (event) => {
      if (isOnSwitch(event)) {
        forgetCopies();
      }
    });
    return () => {
      stopWatchingChoices();
      stopWatchingSwitches();
    };
  }

  function staysInShell(to: BeforeNavigate["to"]): boolean {
    const route = to?.route.id;
    return route === undefined || route === null || isInAppShell(route);
  }

  beforeNavigate((navigation) => {
    const { from, to, complete } = navigation;
    fallbackTransition = undefined;
    screenTransition.stop();
    readerVeil.stop();
    bookLift.stop();
    androidBack.navigationStarted();
    complete.catch(() => {
      androidBack.navigationStopped();
    });
    const main = swiped.element;
    if (main === undefined) {
      return;
    }
    const tile = coverFlight.prepare(main, navigation, coverMotion());
    if (from !== null) {
      scrollMemory.leave(
        shownDepth,
        from.url,
        staysInShell(to)
          ? placeOf(main, to?.url, tile)
          : placeAmongRows(main, to?.url),
      );
    }
    if (isIos || isAndroid) {
      previousScreens.keepAfterThisTask(
        page.url.pathname,
        main,
        isAndroid && !staysInShell(to)
          ? (main.parentElement ?? undefined)
          : undefined,
      );
    }
  });

  function systemMotion(): SystemMotion | undefined {
    const reported = document.documentElement.dataset.systemMotion;
    return reported === "removed" || reported === "kept" ? reported : undefined;
  }

  function motionBetweenScreens(): ScreenMotion {
    return screenMotion({
      isNavigationOn: animations.isOn("navigation"),
      prefersReducedMotion: matchMedia(REDUCED_MOTION).matches,
      systemMotion: systemMotion(),
    });
  }

  /** Opening Search from the Library is its field's own move, which the whole screen sliding would double. */
  function opensSearch(
    from: NonNullable<OnNavigate["from"]>,
    to: NonNullable<OnNavigate["to"]>,
  ): boolean {
    return (
      from.route.id === SECTION_ROUTE_IDS.library &&
      to.route.id === SEARCH_ROUTE_ID
    );
  }

  function screenTransitionFor({
    from,
    to,
  }: OnNavigate): StepMotion | undefined {
    const main = swiped.element;
    if (!movesAsOnPhone || main === undefined || from === null || to === null) {
      return;
    }
    const step = screenStep({
      depthChange: depth.level - shownDepth,
      fromRoute: from.route.id,
      toRoute: to.route.id,
      isSamePath: from.url.pathname === to.url.pathname,
      isDrawnByGesture: androidBack.phase !== "resting",
      isPassingThrough: backGoesUp.isPassingThrough,
      isMadeByApp: isMadeByApp(to.url),
    });
    if (step === undefined) {
      return;
    }
    const copy = previousScreens.leftFrom(from.url.pathname);
    return {
      step,
      play: () => {
        const motion = motionBetweenScreens();
        if (motion === "shared-axis" && opensSearch(from, to)) {
          return;
        }
        screenTransition.play(
          main,
          step,
          motion,
          copy !== undefined && previousScreens.isCurrent(copy)
            ? copy
            : undefined,
        );
      },
    };
  }

  onNavigate((navigation) => {
    previousScreens.takeWaiting();
    const { type, from } = navigation;
    androidBack.navigationGoesAhead(
      type === "popstate" && from !== null
        ? previousScreens.of(from.url.pathname)
        : undefined,
    );
    const main = swiped.element;
    if (
      main !== undefined &&
      movesAsOnPhone &&
      coverMotion() === "allowed" &&
      !backGoesUp.isPassingThrough
    ) {
      bookLift.open(main, navigation);
    }
    const fallback = screenTransitionFor(navigation);
    fallbackTransition = undefined;
    if (
      main === undefined ||
      screenshotMode.isOn ||
      backGoesUp.isPassingThrough
    ) {
      coverFlight.forget();
    } else if (coverFlight.leave(main, navigation, coverMotion())) {
      fallbackTransition = fallback;
      return;
    }
    fallback?.play();
  });

  function coverMotion(): CoverMotion {
    return !screenshotMode.isOn &&
      animations.moves("navigation") &&
      androidBack.phase === "resting" &&
      swiped.transform === undefined
      ? "allowed"
      : "still";
  }

  function isArrival(type: NavigationType): boolean {
    const isProblem = page.error !== null;
    return (type !== "enter" && !backGoesUp.isPassingThrough) || isProblem;
  }

  function isNewScreen({ from, to }: AfterNavigate): boolean {
    return from?.url.pathname !== to?.url.pathname;
  }

  function noteFocusAtLink({ target }: MouseEvent): void {
    if (
      target instanceof Element &&
      target.closest("a") !== null &&
      swiped.element?.contains(target) !== true
    ) {
      focusedAtLink = document.activeElement;
    }
  }

  /** Whether the focus went to something on the page since the link to that same page was followed. */
  function hasFocusMovedOnPage(navigation: AfterNavigate): boolean {
    const focused = document.activeElement;
    return (
      page.error === null &&
      !isNewScreen(navigation) &&
      focused !== focusedAtLink &&
      swiped.element?.contains(focused) === true
    );
  }

  function placeScroll(
    navigation: AfterNavigate,
    landedOn: number | undefined,
    restored: ScrollPlace | undefined,
  ): void {
    stopHoldingScroll?.();
    stopHoldingScroll = undefined;
    const main = swiped.element;
    if (main === undefined) {
      return;
    }
    if (restored !== undefined) {
      stopHoldingScroll = holdScrollPlace(main, restored);
    } else if (landedOn !== undefined) {
      stopHoldingScroll = holdScrollTop(main, landedOn);
    } else if (isNewScreen(navigation)) {
      main.scrollTop = 0;
    }
  }

  function waysBackFromShownScreen(): ReadonlySet<string> {
    return waysBackFrom({
      pathname: page.url.pathname,
      entries: backGoesUp.entries,
      backPath:
        swiped.element === undefined ? undefined : backPathFrom(swiped.element),
    });
  }

  afterNavigate((navigation) => {
    const { type, from, to } = navigation;
    const leftReader =
      movesAsOnPhone &&
      from?.route.id === READER_ROUTE_ID &&
      androidBack.phase === "resting";
    const landedOn = previousScreens.landedOn(page.url.pathname)?.scrollTop;
    const restored =
      to === null
        ? undefined
        : coverFlight.returnsToOrigin(navigation)
          ? scrollMemory.take(to.url)
          : scrollMemory.placeToRestore(type, depth.level, to.url);
    if (to === null || !isStaying(to.url)) {
      if (isArrival(type) && !hasFocusMovedOnPage(navigation)) {
        focusArrival({
          preventScroll: landedOn !== undefined || restored !== undefined,
        });
      }
      placeScroll(navigation, landedOn, restored);
    }
    shownDepth = depth.level;
    swiped.arrived();
    androidBack.navigationArrived(swiped.element);
    const waysBack = waysBackFromShownScreen();
    const fallback = fallbackTransition;
    fallbackTransition = undefined;
    if (swiped.element !== undefined) {
      if (!coverFlight.arrive(swiped.element, navigation, coverMotion())) {
        fallback?.play();
      } else if (fallback !== undefined) {
        screenTransition.playAroundCover(swiped.element, fallback.step);
      }
    }
    if (leftReader && swiped.element !== undefined) {
      settleInFromReader(swiped.element, from.params?.book, restored);
    }
    if (hasArrivedInShell) {
      previousScreens.forgetAllBut(waysBack);
    } else {
      previousScreens.forgetAllButAsLeft(waysBack);
    }
    hasArrivedInShell = true;
  });

  /** Leaving the reader draws the shell afresh, so only the screen arrived on can tell that a book was left for it. */
  function settleInFromReader(
    main: HTMLElement,
    book: string | undefined,
    place: ScrollPlace | undefined,
  ): void {
    const motion = motionBetweenScreens();
    readerVeil.lift(bookPresence.ground ?? DEFAULT_LOOK.background, motion);
    if (
      coverMotion() === "allowed" &&
      bookLift.shrinkInto(
        main,
        book,
        place === undefined ? 0 : leftToScroll(main, place),
      )
    ) {
      screenTransition.playAroundCover(main, "back");
    } else if (motion === "shared-axis") {
      screenTransition.play(main, "back", motion, undefined);
    }
  }

  function edgeIn(main: HTMLElement): SwipeEdge | null {
    return backSwipeEdge(wayBackFrom(main) !== undefined, directionOf(main));
  }

  $effect(() => {
    swiped.allowFor(screenShown, edgeIn);
  });

  $effect(() => {
    const main = swiped.element;
    if (!isAndroid || main === undefined) {
      return;
    }
    return watchScrolled(main, (scrolled) => {
      isScrolled = scrolled;
    });
  });

  $effect.pre(() => {
    if (!animations.moves("navigation")) {
      coverFlight.stop();
    }
  });

  onMount(() => {
    const stopWatchingMask = screenshotMode.onMaskChanged(() => {
      screenTransition.stop();
      readerVeil.stop();
      bookLift.stop();
      fallbackTransition = undefined;
      coverFlight.forget();
    });
    const stopPreviewing = isAndroid
      ? followBackOutOfPage((step) => {
          if (swiped.element !== undefined) {
            if (step.kind === "started") {
              coverFlight.stop();
              screenTransition.stop();
              readerVeil.stop();
              bookLift.stop();
            }
            androidBack.follow(step, swiped.element);
          }
        })
      : undefined;
    const stopListening = listenForLibraryChanges(() => {
      coverFlight.forget();
      previousScreens.forgetAll();
    }, reportFailure);
    return () => {
      coverFlight.forget();
      stopWatchingMask();
      screenTransition.stop();
      readerVeil.stop();
      stopPreviewing?.();
      stopHoldingScroll?.();
      stopListening();
    };
  });
</script>

<svelte:window onclickcapture={noteFocusAtLink} />

{#if swiped.behind !== undefined}
  <ScreenBehindSwipe {...swiped.behind} />
{/if}
{#if isAndroid}
  <AndroidBackLayers preview={androidBack} />
  <ReaderVeilLayer veil={readerVeil} />
{/if}
{#if screenTransition.leaving !== undefined}
  {const leaving = $derived(screenTransition.leaving)}
  <div
    aria-hidden="true"
    inert
    data-outgoing-screen
    class="pointer-events-none fixed overflow-hidden"
    style={areaStyle(leaving.area)}
    {@attach screenTransition.leave(leaving)}
  >
    <div
      class="flex flex-col overflow-hidden bg-background block-full inline-full"
    >
      <div class="contents" {@attach showCopy(leaving.copy)}></div>
    </div>
  </div>
{/if}
<main
  bind:this={swiped.element}
  {@attach forgetCopiesOnSettingChange}
  style:transform={androidBack.mainTransform ?? swiped.transform}
  style:border-radius={androidBack.mainTransform === undefined
    ? undefined
    : `${String(androidBack.cornerPx)}px`}
  style:transition={androidBack.mainTransition}
  class={[
    "order-2 flex flex-1 flex-col overflow-y-auto has-data-macos-inspector:me-native-inspector ios:max-medium:scroll-pbe-keyboard-room desktop-shell:has-data-page-toolbar:scroll-pbs-toolbar",
    !isFullScreen &&
      "px-gutter py-xl pe-page-end pbs-page-top max-medium:ps-page-start medium:pbe-page-bottom ios:max-medium:pbe-floating-clearance",
    "windows:desktop-shell:rounded-ss-windows-layer windows:desktop-shell:border-s windows:desktop-shell:border-bs windows:desktop-shell:border-windows-stroke windows:desktop-shell:bg-background",
    swiped.look,
    androidBack.mainTransform !== undefined && "bg-background",
    androidBack.isLifted && "shadow-native-back-preview-lift",
  ]}
>
  {#if isAndroid && !isFullScreen}
    <div
      aria-hidden="true"
      data-status-bar-surface
      class={[
        "sticky -inset-bs-page-top z-series-bar -ms-gutter -me-page-end -mbs-page-top mbe-title-gap shrink-0 block-safe-top max-medium:-ms-page-start",
        TOP_BAR_FADE.colors,
        isScrolled ? "bg-background" : "bg-transparent",
        "over-hero:bg-transparent",
      ]}
    ></div>
  {/if}
  <PageNoticeSlot />
  {@render children()}
  {#if !isFullScreen}
    <NoticeRoom />
  {/if}
</main>
