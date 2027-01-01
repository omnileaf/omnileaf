<script lang="ts">
  import { onDestroy, type Snippet, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";

  import type { BookPage, PageCrop, PagePanelRect } from "#lib/ipc/bindings.ts";
  import { isSameValue } from "#lib/library/same-value.ts";
  import { omniUrl } from "#lib/omni/omni-url.ts";
  import {
    getAnimationsSetting,
    hasAnimationsSetting,
  } from "#lib/appearance/animations.svelte.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { lookWidth } from "#lib/page/look-width.ts";
  import {
    currentPlatform,
    hasNativeLook,
    phoneOf,
  } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";

  import { sizeOfPage, type SpreadPlace } from "#lib/reader/cropped-pages.ts";

  import { framePanel, type GuidedPanel } from "#lib/reader/guided-panels.ts";
  import { fittedTo, type Size } from "#lib/reader/page-fit.ts";
  import {
    type PageSurface,
    BLANK_PAGE_LOOK,
    pageCellOf,
    READER_GROUNDS,
  } from "#lib/reader/page-surface.ts";
  import type {
    PageFit,
    PageTurnStyle,
    ReaderBackground,
  } from "#lib/reader/reader-settings.svelte.ts";
  import { spreadAt, type Spread } from "#lib/reader/spreads.ts";
  import {
    cellsAround,
    drawnAfter,
    type EdgePage,
    edgesAround,
    isKeepingAPage,
    isSameSpread,
    type PageCell,
    spreadToHold,
  } from "#lib/reader/page-cells.ts";
  import {
    type SlideSettle,
    type SlideStart,
    slideTiming,
    type SlideTiming,
    type SlideUnderWay,
    turnsOnScreen,
  } from "#lib/reader/page-flight.ts";
  import {
    type Heading,
    type PagesKept,
    pagesAround,
  } from "#lib/reader/page-window.ts";
  import BuiltAfterTheTurn from "#lib/reader/BuiltAfterTheTurn.svelte";
  import PageLoading from "#lib/reader/PageLoading.svelte";
  import {
    LONGEST_TURN_WAIT_MS,
    showWhenSlow,
    SPINNER_DELAY_MS,
  } from "#lib/reader/show-when-slow.ts";
  import {
    PAGE_FILTER_LAYER,
    PAGE_FILTER_MOTION,
  } from "#lib/reader/page-filter.ts";
  import PageProblem from "#lib/reader/PageProblem.svelte";
  import {
    PageReframe,
    type PageViews,
    reframeTiming,
    type TurnWay,
  } from "#lib/reader/page-reframe.ts";
  import { AskedImages } from "#lib/reader/asked-images.svelte.ts";
  import { pageLoads } from "#lib/reader/image-loads.svelte.ts";
  import { pagesByUrgency } from "#lib/reader/page-requests.ts";
  import {
    onPinchedViewChange,
    PinchedMiddle,
    type PointOnPage,
  } from "#lib/reader/pinched-middle.ts";
  import { givenWayAround, type PanRooms } from "#lib/reader/edge-give.ts";
  import { PinchedPages } from "#lib/reader/pinched-pages.ts";
  import { measurableScaleOf } from "#lib/page/shown-scale.ts";
  import { ThumbRest } from "#lib/reader/thumb-rest.svelte.ts";
  import {
    type ArtworkPoint,
    isSideways,
    type PageRotation,
    turnArtworkPoint,
    turnedPageSize,
    unturnedBox,
  } from "#lib/reader/page-rotation.ts";

  /** Pages decoded on the side the reader is heading, enough that a turn rarely waits while the decoded pixels stay within a phone's means. */
  const PAGES_LEADING = 3;
  const PAGES_TRAILING = 1;
  const TURNS_TO_CHANGE_HEADING = 2;
  const NEIGHBOUR_TURNS = 1;
  const RESTING_ZOOM = 1;
  const LONGEST_START_WAIT_MS = 100;
  const SLOW_PAGE_ON_GROUND_MS = 250;
  const LONGEST_SLIDE_SPREADS = 2;
  /** Asks again for a page that failed once, as the core may have dropped its request for newer ones. */
  const RETRIES = 1;
  const KEYBOARD_PAN_STEP = 64;
  const PAN_KEYS: ReadonlyMap<string, ScrollToOptions> = new Map([
    ["ArrowLeft", { left: -KEYBOARD_PAN_STEP }],
    ["ArrowRight", { left: KEYBOARD_PAN_STEP }],
    ["ArrowUp", { top: -KEYBOARD_PAN_STEP }],
    ["ArrowDown", { top: KEYBOARD_PAN_STEP }],
  ]);
  /** WebKit lets a sticky grid item go sideways with a page read from right to left, so what stays over the page sticks inside a plain box filling the page's cell. */
  const OVER_THE_PAGE = "col-start-1 row-start-1";
  const MOVES_WITH_PAGE =
    "pointer-events-none fixed inset-s-none inset-bs-none overflow-hidden";

  let {
    pages,
    crop,
    shown,
    rotation = 0,
    spreads,
    stripAt,
    edges,
    fit,
    zoom,
    isReversed,
    overlay,
    background,
    pageLight,
    guidedPanel,
    bookTitle,
    isBlank,
    artworkFilter,
    slide,
    isSettling,
    carriesOn,
    settle,
    pageTurn = "slide",
    startAt,
    showsLoadingAtOnce,
    allowsKeyboardPan = true,
    isSliderHeld,
    isPinched = false,
    isWaiting = false,
    areBarsShown = false,
    cameTooLate,
    onNextPage,
    onFocusLeft,
    onShownReady,
    onSettled,
    onPinchCut,
  }: {
    pages: readonly BookPage[];
    crop: PageCrop;
    shown: number;
    rotation?: PageRotation;
    spreads: readonly Spread[];
    stripAt: number;
    edges: readonly EdgePage[];
    fit: PageFit;
    zoom: number;
    isReversed: boolean;
    overlay: Snippet;
    background: ReaderBackground;
    pageLight: Snippet | undefined;
    guidedPanel?: GuidedPanel | undefined;
    bookTitle: string;
    isBlank: boolean;
    artworkFilter?: string | undefined;
    slide: number;
    isSettling: boolean;
    /** The slide another stack began, which the first slide here goes on with unless the page is taken hold of first. */
    carriesOn?: SlideUnderWay | undefined;
    settle: SlideSettle;
    pageTurn?: PageTurnStyle;
    startAt: SpreadPlace | undefined;
    allowsKeyboardPan?: boolean;
    showsLoadingAtOnce: boolean;
    isSliderHeld: boolean;
    isPinched?: boolean;
    /** Whether it is drawn behind the stack on screen until its own pages can be seen. */
    isWaiting?: boolean;
    areBarsShown?: boolean;
    /** Whether a page's file didn't come, which tells nothing of the page itself. */
    cameTooLate: (path: BookPage["path"]) => Promise<boolean>;
    onNextPage: () => void;
    onFocusLeft: () => void;
    onShownReady: () => void;
    onSettled: () => void;
    /** The window changed size under two fingers, and the reader answers the zoom the page now rests at. */
    onPinchCut?: () => number;
  } = $props();

  interface Flight {
    readonly from: number;
    readonly kind: "slide" | "cut";
    readonly start: SlideStart;
    readonly isLetGo: boolean;
    readonly isFlying: boolean;
    readonly settle: SlideSettle;
    readonly overshoot: number;
    readonly carried?: SlideUnderWay | undefined;
    readonly timing?: SlideTiming;
  }

  interface HeldPoint {
    readonly x: number;
    readonly y: number;
    readonly shareAcross: number;
    readonly shareDown: number;
    readonly framedImage: HTMLImageElement | null | undefined;
    readonly page: number;
    readonly staysThroughResize: boolean;
    readonly appliedZoom?: number;
  }

  interface HeldMiddle extends PointOnPage {
    readonly left: number;
    readonly top: number;
  }

  interface Framing {
    readonly shown: number;
    readonly rotation: PageRotation;
    readonly fit: PageFit;
    readonly part: PagePanelRect | undefined;
  }

  interface TurnedSpread {
    readonly spread: Spread;
    readonly position: number;
    readonly angle: PageRotation;
  }

  const panHintId = $props.id();
  let scroller: HTMLDivElement | undefined = $state();

  const decoded = new SvelteSet<number>();
  const naturalSizes = new SvelteMap<number, Size>();
  const decodedInView = new SvelteSet<number>();
  const imagesInView = new WeakSet<HTMLImageElement>();
  const failed = new SvelteSet<number>();
  const late = new SvelteSet<number>();
  const retrying = new SvelteSet<number>();
  const groundedPages = new SvelteSet<number>();
  const groundTimers = new SvelteMap<number, ReturnType<typeof setTimeout>>();
  const retries = new SvelteMap<number, number>();
  const deliveredSizes = new SvelteMap<string, Size>();
  const revealedAhead = new SvelteSet<number>();
  const asked = new AskedImages(pageLoads);
  const thumb = new ThumbRest();
  let spaceWidth = $state(0);
  let spaceHeight = $state(0);
  /** The scroller with its scrollbars, as its room inside them changes with no report when only a scrollbar comes or goes. */
  let outerWidth = $state(0);
  let outerHeight = $state(0);
  let isSlow = $state(untrack(() => showsLoadingAtOnce));
  let startingPlace = untrack(() => startAt);

  const shownSpread = $derived(spreadAt(spreads, shown));
  const spread = $derived(spreads[shownSpread] ?? [shown]);
  const position = $derived(stripAt);
  const nextSide = $derived(isReversed ? -1 : 1);
  let flight: Flight | undefined = $state.raw();
  let flying: Animation[] = [];
  let lastPosition = untrack(() => position);
  let lastSlide = untrack(() => slide);
  let toCarryOn = untrack(() => carriesOn);
  /** A turn another stack handed over is under way already, so its first move here is no finger letting go. */
  let isHandedOver = untrack(() => slide !== 0);
  let lastSpreads = untrack(() => spreads);
  let lastWidth = untrack(() => spaceWidth);
  let heldPoint: HeldPoint | undefined;
  let parting: TurnedSpread | undefined = $state.raw();
  let lastTurned = untrack(turnedNow);
  let rotationAnchor:
    | {
        readonly image: HTMLImageElement;
        readonly point: ArtworkPoint;
        readonly angle: PageRotation;
      }
    | undefined;
  let heldMiddle: HeldMiddle | undefined;
  const motion = new AndroidMotion("reader");
  const animations = hasAnimationsSetting()
    ? getAnimationsSetting()
    : undefined;
  const reframe = new PageReframe();
  let framed = untrack(framedNow);
  let viewsBefore: PageViews | undefined;
  let viewsCaught: PageViews | undefined;
  let viewsZoomed: PageViews | undefined;
  let lastZoom = untrack(() => zoom);
  let way: TurnWay = "shorter";
  let isRedrawn = false;
  let heading: Heading = $state("forward");
  let turnsAgainstHeading = 0;
  let drawn: Spread | undefined = $state.raw();
  const onScreen = $derived(
    turnsOnScreen(
      flight === undefined
        ? { from: slide, to: slide }
        : {
            from: flight.from,
            to:
              flight.kind === "cut"
                ? flight.from
                : -flight.from * flight.overshoot,
          },
      spaceWidth,
      nextSide,
    ),
  );
  const inView = $derived({
    at: position,
    low: position + onScreen.low,
    high: position + onScreen.high,
    reach: flight?.kind === "cut" ? 0 : NEIGHBOUR_TURNS,
  });
  const cells = $derived(
    cellsAround(spreads, inView, [
      ...pagesAround(shown, pages.length, keptAround(heading)),
      ...(drawn ?? []),
    ]),
  );
  const wanted = $derived(pagesWanted());
  const awaitsWhatEdgeStandsFor = $derived(
    edges.some(
      ({ at, isAboutToArrive }) => at === position && isAboutToArrive === true,
    ),
  );
  const isTargetReady = $derived(
    !awaitsWhatEdgeStandsFor &&
      cells.every((cell) => cell.offset !== 0 || cell.spread.every(isReady)),
  );
  const edgeCells = $derived(
    edgesAround(
      edges.map(({ at }) => at),
      inView,
    ).flatMap((cell) => {
      const edge = edges.find(({ at }) => at === cell.at);
      return edge === undefined ? [] : [{ ...cell, page: edge.page }];
    }),
  );

  $effect.pre(() => {
    const now = turnedNow();
    untrack(() => {
      if (now.position !== lastTurned.position) {
        if (lastTurned.angle !== 0) {
          parting = lastTurned;
        } else if (
          parting !== undefined &&
          isSameSpread(parting.spread, now.spread)
        ) {
          parting = undefined;
        }
      }
      lastTurned = now;
    });
  });

  $effect(() => {
    if (isAtRest && held === undefined) {
      parting = undefined;
    }
  });

  $effect.pre(() => {
    const now = framedNow();
    untrack(() => {
      const was = framed;
      framed = now;
      if (isDrawnAlike(was, now)) {
        return;
      }
      isRedrawn = true;
      const cell = shownCell();
      const caught = viewsCaught;
      viewsCaught = undefined;
      viewsBefore =
        motion.allowed === "moves" &&
        now.shown === was.shown &&
        !isBlank &&
        flight === undefined &&
        slide === 0 &&
        cell !== undefined
          ? (caught ?? reframe.views(cell, was.rotation))
          : undefined;
      const couldScroll = was.fit !== "screen" || zoom !== RESTING_ZOOM;
      if (isAndroidPhone && now.fit !== was.fit && couldScroll) {
        holdRotationAnchor();
        viewsCaught = undefined;
      }
    });
  });

  $effect.pre(() => {
    if (zoom !== lastZoom) {
      lastZoom = zoom;
      if (viewsZoomed === undefined) {
        reframe.stop();
      }
    }
  });

  $effect.pre(() => {
    const at = position;
    const across = slide;
    const settles = isSettling;
    const laidOut = spreads;
    const width = spaceWidth;
    untrack(() => {
      if (laidOut !== lastSpreads || width !== lastWidth) {
        cutTo(at, across);
        lastSpreads = laidOut;
        lastWidth = width;
        return;
      }
      followTurn(at, across, settles);
    });
  });

  $effect(() => {
    if (flight === undefined || flight.isFlying) {
      return;
    }
    const settle = flight.kind === "cut" ? land : launch;
    const slidesOnAtOnce =
      flight.kind === "slide" &&
      (flight.start === "inMotion" || flight.isLetGo);
    if (isTargetReady || slidesOnAtOnce) {
      untrack(settle);
      return;
    }
    const waiting = setTimeout(settle, LONGEST_TURN_WAIT_MS);
    return () => {
      clearTimeout(waiting);
    };
  });

  /** Keeps the held point as soon as the zoom is laid out, so that no scroll can come in between, and waits only for a new size, which is reported before the next frame and starts this again. */
  $effect(() => {
    const scale = zoom;
    const page = shown;
    const reported = { width: outerWidth, height: outerHeight };
    if (untrack(() => heldPoint ?? viewsZoomed) === undefined) return;
    if (
      scroller?.offsetWidth === reported.width &&
      scroller.offsetHeight === reported.height
    ) {
      untrack(() => {
        const before = takeViewsZoomed();
        keepHeldPoint(scale, page);
        reframeFrom(before);
      });
      return;
    }
    let frame = requestAnimationFrame(() => {
      const before = takeViewsZoomed();
      frame = requestAnimationFrame(() => {
        onSettledLayout(() => {
          keepHeldPoint(scale, page);
        });
      });
      reframeFrom(before);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  });

  function takeViewsZoomed(): PageViews | undefined {
    const caught = catchReframe();
    const before = viewsZoomed ?? caught;
    viewsZoomed = undefined;
    return before;
  }

  $effect(() => {
    const heldOn = isSliderHeld ? shown : undefined;
    untrack(() => {
      thumb.heldOn(heldOn);
    });
  });

  $effect(() => {
    asked.askFor(wanted);
  });

  /** A page drawn off screen joins two frames after it comes next to the shown one, since Chromium may hold a turn's frame until a page newly shown off screen is drawn, and not before a page still moving to its size rests, as drawing it would slow the move. */
  $effect(() => {
    const near = drawsAheadWithinThreeCells
      ? cells.flatMap((cell) =>
          isNextToShown(cell) && cell.spread[0] !== undefined
            ? [cell.spread[0]]
            : [],
        )
      : [];
    const entering = untrack(() => {
      for (const key of revealedAhead) {
        if (!near.includes(key)) {
          revealedAhead.delete(key);
        }
      }
      return near.filter((key) => !revealedAhead.has(key));
    });
    if (entering.length === 0) {
      return;
    }
    let isNear = true;
    async function revealAtRest(): Promise<void> {
      if (reframe.isPlaying) {
        await reframe.rested();
      }
      if (isNear) {
        for (const key of entering) {
          revealedAhead.add(key);
        }
      }
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        void revealAtRest();
      });
    });
    return () => {
      isNear = false;
      cancelAnimationFrame(frame);
    };
  });

  onDestroy(stopFlying);
  onDestroy(() => {
    reframe.stop();
  });
  onDestroy(() => {
    thumb.letGo();
  });
  const isShownReady = $derived(isReady(shown));
  const loadingInSpread = $derived(spread.find((index) => !isReady(index)));
  const failedInSpread = $derived(spread.find((index) => failed.has(index)));
  const retryingInSpread = $derived(
    spread.find((index) => retrying.has(index)),
  );
  const isAtRest = $derived(flight === undefined && slide === 0);
  const held = $derived(
    spreadToHold(cells, { drawn, isAtRest }, { isReady, isDrawn }),
  );
  const isKeeping = $derived(
    isKeepingAPage(cells, drawn, { isReady, isDrawn }),
  );
  const isOnAPage = $derived(position >= 0 && position < spreads.length);
  const isSlowSaid = $derived(
    isSlow && isAtRest && isOnAPage && held === undefined,
  );
  const width = lookWidth();
  const platform = currentPlatform();
  const phone = $derived(phoneOf(platform, width.current));
  const isAndroidPhone = $derived(phone === "android");
  const saysProblemsOnGround = $derived(
    platform === "android" || phone !== undefined,
  );
  const canScroll = $derived(fit !== "screen" || zoom !== RESTING_ZOOM);
  const canPanWithKeys = $derived(
    allowsKeyboardPan &&
      fit === "original" &&
      isOnAPage &&
      !isBlank &&
      (canPanAcross() ||
        (spaceHeight > 0 &&
          spread.some(
            (index) => sizeOf(index, spread, zoom).height > spaceHeight,
          ))),
  );

  const panRegion = $derived(
    canPanWithKeys
      ? {
          role: "region" as const,
          tabindex: 0,
          "aria-label": m.reader_page_pan(),
          "aria-describedby": panHintId,
        }
      : {},
  );
  const uiDirection = $derived(
    fit === "original" ? getTextDirection() : undefined,
  );

  const pansWhenFocused: Attachment<HTMLDivElement> = (element) =>
    on(element, "keydown", (event) => {
      if (
        !canPanWithKeys ||
        event.target !== element ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      ) {
        return;
      }
      const offset = PAN_KEYS.get(event.key);
      if (offset !== undefined) {
        event.preventDefault();
        element.scrollBy(offset);
      }
    });
  const isOnePageAtATime = $derived(
    spreads.every((pagesShown) => pagesShown.length === 1),
  );
  const drawsPagesAhead = $derived(
    isAndroidPhone && !canScroll && isOnePageAtATime,
  );
  const drawsAheadWithinThreeCells = $derived(
    drawsPagesAhead &&
      held === undefined &&
      onScreen.low >= -NEIGHBOUR_TURNS &&
      onScreen.high <= NEIGHBOUR_TURNS,
  );
  const pageCell = $derived(pageCellOf(background, isAndroidPhone));
  const pagesSaidSlow = $derived(
    saysProblemsOnGround && isSlowSaid
      ? spread.filter((index) => !isReady(index))
      : [],
  );
  const problemPage = $derived(
    failedInSpread ??
      retryingInSpread ??
      (isSlowSaid ? loadingInSpread : undefined),
  );
  const isSpreadSettled = $derived(
    isBlank || spread.every((index) => decoded.has(index) || failed.has(index)),
  );

  function isHeld(cell: PageCell): boolean {
    return held !== undefined && isSameSpread(cell.spread, held);
  }

  function isHiddenUnderHeld(cell: PageCell): boolean {
    return held !== undefined && cell.offset === 0;
  }

  function isNextToShown(cell: PageCell): boolean {
    return drawsPagesAhead && Math.abs(cell.offset) <= NEIGHBOUR_TURNS;
  }

  /** Chromium decodes and rasters a hidden page only once it shows, so on a phone the next and the previous page are drawn off screen in their own layers, ready before a turn moves them in. */
  function isDrawnOffScreen(cell: PageCell): boolean {
    return (
      drawsAheadWithinThreeCells &&
      isNextToShown(cell) &&
      cell.offset !== 0 &&
      spaceWidth > 0 &&
      revealedAhead.has(cell.spread[0] ?? -1) &&
      cell.spread.every((index) => isBlank || decoded.has(index))
    );
  }

  function pagesWanted(): readonly number[] {
    if (isSliderHeld) {
      return thumb.restingOn === shown ? spread : [];
    }
    return isFarFromDrawnPages() ? spread : pagesByUrgency(cells, heading);
  }

  /** A jump lands where no page around is decoded yet, and pages read and decoded beside the one jumped to would hold it back. */
  function isFarFromDrawnPages(): boolean {
    return !cells.some(
      (cell) =>
        Math.abs(cell.offset) <= NEIGHBOUR_TURNS &&
        cell.spread.every(
          (index) => isBlank || decoded.has(index) || failed.has(index),
        ),
    );
  }

  function sourceSizeOf(index: number): Size | null {
    const page = pages[index];
    if (page === undefined) {
      return null;
    }
    const usesDeliveredSize =
      fit === "original" || crop !== "whole" || page.size === null;
    return sizeOfPage(
      page,
      usesDeliveredSize ? deliveredSizes.get(page.path) : undefined,
    );
  }

  function framedNow(): Framing {
    return { shown, rotation, fit, part: guidedPanel?.rect };
  }

  function isDrawnAlike(one: Framing, other: Framing): boolean {
    return (
      one.shown === other.shown &&
      one.rotation === other.rotation &&
      one.fit === other.fit &&
      isSameValue(one.part, other.part)
    );
  }

  function shownCell(): Element | undefined {
    return scroller?.querySelector('[data-turns="0"]') ?? undefined;
  }

  function turnedNow(): TurnedSpread {
    return { spread, position, angle: rotation };
  }

  /** The page being left keeps its rotation until it is out of sight, so it never flips back as it slides away. */
  function rotationFor(pagesShown: Spread): PageRotation {
    if (parting !== undefined && isSameSpread(parting.spread, pagesShown)) {
      return parting.angle;
    }
    return isSameSpread(spread, pagesShown) ? rotation : 0;
  }

  function orientedSizeOf(index: number, angle: PageRotation): Size | null {
    const size = sourceSizeOf(index);
    return size === null ? null : turnedPageSize(size, angle);
  }

  function ratioOf(index: number, angle: PageRotation): number | undefined {
    const size = orientedSizeOf(index, angle);
    return size === null || size.height <= 0
      ? undefined
      : size.width / size.height;
  }

  function heightOfSpread(pagesShown: Spread): number | undefined {
    if (crop === "whole") {
      return undefined;
    }
    let width = 0;
    for (const index of pagesShown) {
      const ratio = ratioOf(index, rotationFor(pagesShown));
      if (ratio === undefined) {
        return undefined;
      }
      width += ratio;
    }
    return fittedTo(
      { width, height: 1 },
      { width: spaceWidth, height: spaceHeight },
      fit,
    ).height;
  }

  function sizeOf(index: number, pagesShown: Spread, scale: number): Size {
    const space = {
      width: spaceWidth / pagesShown.length,
      height: spaceHeight,
    };
    const source = orientedSizeOf(index, rotationFor(pagesShown));
    if (source === null || source.width <= 0 || source.height <= 0) {
      return scaled(space, scale);
    }
    if (fit === "original") {
      return scaled(fittedTo(source, space, fit), scale);
    }
    const ratio = source.width / source.height;
    const spreadHeight = heightOfSpread(pagesShown);
    return scaled(
      spreadHeight === undefined
        ? fittedTo({ width: ratio, height: 1 }, space, fit)
        : { width: spreadHeight * ratio, height: spreadHeight },
      scale,
    );
  }

  function isReady(index: number): boolean {
    return isDrawn(index) || failed.has(index);
  }

  function isDrawn(index: number): boolean {
    return isBlank || decodedInView.has(index);
  }

  function isStillLoading(from: Spread | undefined): boolean {
    return from?.every(isReady) === false;
  }

  /** A turn between two pages still on their way carries on with the wait already said. */
  const saysWaitOnceSlow: Attachment<HTMLElement> = (words) =>
    untrack(() => isSlow) ? undefined : showWhenSlow(words);

  function isLeftOnGround(index: number): boolean {
    return (
      saysProblemsOnGround && (failed.has(index) || groundedPages.has(index))
    );
  }

  /** The failed pages sliding past the one shown, each keeping what it says until it is out of sight. */
  const failedBeside = $derived(
    isAtRest
      ? []
      : cells.flatMap(({ spread: pagesIn, offset }) => {
          const index = pagesIn.find((one) => failed.has(one));
          return offset === 0 || index === undefined || !isPainted(offset)
            ? []
            : [{ offset, index }];
        }),
  );

  function surfaceUnder(index: number | undefined): PageSurface {
    return index !== undefined && isLeftOnGround(index)
      ? background
      : pageCell.surface;
  }

  function isLoadingSaidAtRest(index: number): boolean {
    return isAtRest && spread.includes(index);
  }

  function followHeading(turned: number): void {
    if (turned === 0) {
      return;
    }
    const towards: Heading = turned > 0 ? "forward" : "back";
    turnsAgainstHeading = towards === heading ? 0 : turnsAgainstHeading + 1;
    if (turnsAgainstHeading >= TURNS_TO_CHANGE_HEADING) {
      heading = towards;
      turnsAgainstHeading = 0;
    }
  }

  function keptAround(towards: Heading): PagesKept {
    return towards === "forward"
      ? { ahead: PAGES_LEADING, behind: PAGES_TRAILING }
      : { ahead: PAGES_TRAILING, behind: PAGES_LEADING };
  }

  function isPainted(offset: number): boolean {
    return offset >= onScreen.low && offset <= onScreen.high;
  }

  function restOf(offset: number): number {
    return offset * nextSide * spaceWidth;
  }

  /** A spring bounces past the page it lands on, uncovering the page beyond, so only a slide of one page or less settles on it, the pages drawn stay three, and something drawn must lie past it. */
  function settleFor(from: number): SlideSettle {
    if (settle !== "spring" || from === 0 || Math.abs(from) > spaceWidth) {
      return "curve";
    }
    return isDrawnAt(position + Math.sign(from) * nextSide)
      ? "spring"
      : "curve";
  }

  function isDrawnAt(at: number): boolean {
    const beyond = spreads[at];
    if (beyond === undefined) {
      return edges.some((edge) => edge.at === at);
    }
    return beyond.every((index) => isBlank || decoded.has(index));
  }

  function followTurn(at: number, across: number, settles: boolean): void {
    const turned = at - lastPosition;
    followHeading(turned);
    const comesToRest = lastSlide !== 0 && across === 0;
    const isLetGo = comesToRest && !isHandedOver;
    const underWay = toCarryOn;
    if (turned !== 0 || across !== lastSlide) {
      toCarryOn = undefined;
      isHandedOver = false;
    }
    if (settles && (turned !== 0 || comesToRest)) {
      if (turned !== 0 && isStillLoading(spreads[lastPosition])) {
        isSlow = true;
      }
      const carried =
        flight === undefined && turned === 0 ? underWay : undefined;
      const shift = flight === undefined ? lastSlide : shiftInFlight();
      const start =
        carried !== undefined || flight?.isFlying === true
          ? "inMotion"
          : "fromRest";
      stopFlying();
      drawn = undefined;
      const from = carried?.from ?? shift + restOf(turned);
      const flightSettle = settleFor(from);
      flight = {
        from,
        kind:
          Math.abs(from) < LONGEST_SLIDE_SPREADS * spaceWidth ? "slide" : "cut",
        start,
        isLetGo,
        isFlying: false,
        settle: flightSettle,
        carried,
        overshoot:
          carried?.timing.overshoot ??
          (scroller === undefined
            ? 0
            : slideTiming(scroller, { start, settle: flightSettle }).overshoot),
      };
    } else if (!settles && flight !== undefined) {
      stopFlying();
      flight = undefined;
    }
    if (turned !== 0 && !settles && drawn === undefined && !isSpreadSettled) {
      isSlow = true;
    }
    lastPosition = at;
    lastSlide = across;
  }

  function cutTo(at: number, across: number): void {
    lastPosition = at;
    lastSlide = across;
    drawn = undefined;
    if (flight === undefined) {
      return;
    }
    stopFlying();
    flight = undefined;
    onSettled();
  }

  function launch(): void {
    const leaving = flight;
    if (leaving === undefined || scroller === undefined) {
      return;
    }
    const { carried } = leaving;
    const timing = carried?.timing ?? slideTiming(scroller, leaving, pageTurn);
    const painted = [
      ...scroller.querySelectorAll<HTMLElement>(
        "[data-turns], [data-moves-with-page]",
      ),
    ];
    if (timing.duration <= 0 || painted.length === 0) {
      land();
      return;
    }
    const batch = painted.map((cell) => {
      const rest = restOf(
        Number(cell.dataset.turns ?? cell.dataset.movesWithPage),
      );
      return cell.animate(
        [
          { translate: `${String(rest + leaving.from)}px 0` },
          { translate: `${String(rest)}px 0` },
        ],
        timing,
      );
    });
    if (carried !== undefined) {
      for (const animation of batch) {
        animation.startTime = carried.startedAt;
      }
    }
    flying = batch;
    const [first] = batch;
    if (first !== undefined) {
      first.onfinish = () => {
        if (flying === batch) {
          land();
        }
      };
    }
    flight = { ...leaving, isFlying: true, timing };
  }

  function land(): void {
    flying = [];
    flight = undefined;
    onSettled();
  }

  function stopFlying(): void {
    for (const animation of flying) {
      animation.cancel();
    }
    flying = [];
  }

  function placeOf(offset: number): string | undefined {
    const shift =
      flight === undefined ? slide : flight.isFlying ? 0 : flight.from;
    const across = restOf(offset) + shift;
    return across === 0 && flight === undefined
      ? undefined
      : `${String(across)}px 0`;
  }

  function scaled(size: { width: number; height: number }, scale: number) {
    return { width: size.width * scale, height: size.height * scale };
  }

  function viewportCentre(element: HTMLDivElement): ArtworkPoint {
    const box = element.getBoundingClientRect();
    return {
      x:
        box.left +
        ((element.clientLeft + element.clientWidth / 2) * box.width) /
          element.offsetWidth,
      y:
        box.top +
        ((element.clientTop + element.clientHeight / 2) * box.height) /
          element.offsetHeight,
    };
  }

  function artworkBox(image: HTMLImageElement, angle: PageRotation): DOMRect {
    const box = image.getBoundingClientRect();
    const source = turnedPageSize(
      { width: image.naturalWidth, height: image.naturalHeight },
      angle,
    );
    const painted = fittedTo(source, box, "screen");
    return new DOMRect(
      box.left + (box.width - painted.width) / 2,
      box.top + (box.height - painted.height) / 2,
      painted.width,
      painted.height,
    );
  }

  function reframeFrom(before: PageViews | undefined): void {
    const cell = shownCell();
    if (before !== undefined && cell !== undefined && scroller !== undefined) {
      reframe.play(
        cell,
        before,
        rotation,
        { held: viewportCentre(scroller), way },
        reframeTiming(scroller, currentPlatform()),
      );
    }
  }

  /** Ends a move so the page can be measured where it is laid out, and says how it was drawn. */
  function catchReframe(): PageViews | undefined {
    const cell = shownCell();
    const caught =
      reframe.isPlaying && cell !== undefined
        ? reframe.views(cell, rotation)
        : undefined;
    reframe.stop();
    return caught;
  }

  /** Reads or sets the scroll place of the page as laid out, then lets a move go on from how the page was drawn. */
  function onSettledLayout<Result>(run: () => Result): Result {
    const caught = catchReframe();
    const result = run();
    reframeFrom(caught);
    return result;
  }

  /** Has the page move to the zoom a double tap is about to give it, from how it is drawn now. */
  export function readyToZoom(): void {
    viewsZoomed = viewsToMoveFrom();
  }

  function viewsToMoveFrom(): PageViews | undefined {
    const cell = shownCell();
    return hasNativeLook(currentPlatform()) &&
      animations?.moves("reader") === true &&
      !isBlank &&
      cell !== undefined
      ? reframe.views(cell, rotation)
      : undefined;
  }

  function scrolledNow(): ArtworkPoint {
    return { x: scroller?.scrollLeft ?? 0, y: scroller?.scrollTop ?? 0 };
  }

  const pinchedPages = new PinchedPages();
  let pinchedMiddle: ArtworkPoint = { x: 0, y: 0 };
  /** The middle of the window a pinch lost when the window changed size, until the page is laid out at the zoom it had reached. */
  let middleOfCutPinch: HeldMiddle | undefined;

  /** Lets go of pages whose window changed size under the fingers, since where the fingers took them is gone, and has them laid out as large as they were drawn. */
  function cutPinch(): void {
    const under = pinchedPages.pointUnder(pinchedMiddle);
    const page = under === undefined ? undefined : spread[under.box];
    pinchedPages.letGo();
    heldPoint = undefined;
    middleOfCutPinch =
      under === undefined || page === undefined
        ? undefined
        : { page, point: under.point, ...scrolledAsHeld() };
    const laidOutAt = zoom;
    if (onPinchCut?.() === laidOutAt) {
      heldMiddle = takeMiddleOfCutPinch() ?? heldMiddle;
    }
  }

  function takeMiddleOfCutPinch(): HeldMiddle | undefined {
    const middle = middleOfCutPinch;
    middleOfCutPinch = undefined;
    return middle;
  }

  function scrolledAsHeld(): { left: number; top: number } {
    const { x, y } = scrolledNow();
    return { left: x, top: y };
  }

  /** Puts the pages shown under two fingers and answers the zoom they are drawn at, or nothing while no page can follow them. */
  export function startPinch(at: ArtworkPoint): number | undefined {
    const cell = shownCell();
    const shownScale = cell === undefined ? undefined : measurableScaleOf(cell);
    if (
      cell === undefined ||
      scroller === undefined ||
      shownScale === undefined ||
      !isOnAPage ||
      isHoldPending()
    ) {
      return undefined;
    }
    pinchedMiddle = viewportCentre(scroller);
    const grown = pinchedPages.take(
      [...cell.children].filter((box) => box instanceof HTMLElement),
      at,
      scrolledNow(),
      shownScale,
      () => {
        reframe.stop();
      },
    );
    return grown === undefined ? undefined : grown * zoom;
  }

  /** Draws the pages `spread` times as large as when the fingers took them. */
  export function pinchTo(at: ArtworkPoint, spread: number): void {
    pinchedPages.carry(at, spread, scrolledNow());
  }

  /** Lets go of the pages, the point between the fingers staying there as far as the page reaches once it rests at `restingZoom`, and says whether they were still held. */
  export function endPinch(at: ArtworkPoint, restingZoom: number): boolean {
    if (!pinchedPages.areHeld) {
      return false;
    }
    const held = pointInArtwork(at, false);
    const before = viewsToMoveFrom();
    pinchedPages.letGo();
    heldPoint = held;
    if (restingZoom === zoom) {
      keepHeldPoint(zoom, shown);
      reframeFrom(before);
    } else {
      viewsZoomed = before;
    }
    return true;
  }

  $effect(() => {
    pinchedPages.laidOutAs(
      [shown, rotation, zoom, crop, fit, isWaiting].join(" "),
    );
  });

  /** Hands a page still on its way to its zoom to the finger that lands on it, the point drawn under the finger staying there as the page comes to rest. */
  export function catchZoom(at: { x: number; y: number }): void {
    if (!reframe.isPlaying || zoom <= RESTING_ZOOM || isHoldPending()) {
      return;
    }
    const held = pointInArtwork(at, false);
    onSettledLayout(() => {
      heldPoint = held;
      keepHeldPoint(zoom, shown);
    });
  }

  /** Resolves once a zoom has carried the page to its place. */
  export function zoomRested(): Promise<void> {
    return reframe.rested();
  }

  /** Gets the page ready for a quarter turn on from the Rotate row, however many come before one is drawn. */
  export function readyToTurn(): void {
    holdRotationAnchor();
    way = "clockwise";
  }

  function holdRotationAnchor(): void {
    viewsCaught = catchReframe();
    rotationAnchor = undefined;
    heldPoint = undefined;
    if (!canScroll || scroller === undefined) {
      return;
    }
    const centre = viewportCentre(scroller);
    const images = scroller.querySelectorAll<HTMLImageElement>(
      '[data-turns="0"] img[data-page-artwork][data-decoded]',
    );
    let nearest = Number.POSITIVE_INFINITY;
    for (const image of images) {
      const box = artworkBox(image, rotation);
      if (box.width === 0 || box.height === 0) {
        continue;
      }
      const x = Math.max(0, Math.min(1, (centre.x - box.left) / box.width));
      const y = Math.max(0, Math.min(1, (centre.y - box.top) / box.height));
      const distance = Math.hypot(
        centre.x - box.left - x * box.width,
        centre.y - box.top - y * box.height,
      );
      if (distance < nearest) {
        nearest = distance;
        rotationAnchor = { image, point: { x, y }, angle: rotation };
      }
    }
  }

  function restoreRotationAnchor(angle: PageRotation): void {
    const anchor = rotationAnchor;
    rotationAnchor = undefined;
    if (
      scroller === undefined ||
      anchor === undefined ||
      !anchor.image.isConnected
    ) {
      return;
    }
    const box = artworkBox(anchor.image, angle);
    const point = turnArtworkPoint(anchor.point, anchor.angle, angle);
    scrollToMiddle(scroller, {
      x: box.left + point.x * box.width,
      y: box.top + point.y * box.height,
    });
  }

  function scrollToMiddle(element: HTMLDivElement, point: ArtworkPoint): void {
    const centre = viewportCentre(element);
    const viewport = element.getBoundingClientRect();
    element.scrollBy({
      left: ((point.x - centre.x) * element.offsetWidth) / viewport.width,
      top: ((point.y - centre.y) * element.offsetHeight) / viewport.height,
      behavior: "instant",
    });
  }

  $effect(() => {
    const { rotation: angle } = framedNow();
    untrack(() => {
      if (!isRedrawn) {
        return;
      }
      const before = viewsBefore;
      isRedrawn = false;
      viewsBefore = undefined;
      reframe.stop();
      restoreRotationAnchor(angle);
      reframeFrom(before);
      way = "shorter";
    });
  });

  function shownPagesBox(): DOMRect | undefined {
    const shownCell = scroller?.querySelector('[data-turns="0"]');
    const boxes = [...(shownCell?.children ?? [])].map((page) =>
      page.getBoundingClientRect(),
    );
    if (boxes.length === 0) {
      return undefined;
    }
    const left = Math.min(...boxes.map((box) => box.left));
    const top = Math.min(...boxes.map((box) => box.top));
    const right = Math.max(...boxes.map((box) => box.right));
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    return new DOMRect(left, top, right - left, bottom - top);
  }

  function pointInArtwork(
    point: { x: number; y: number },
    staysThroughResize: boolean,
  ): HeldPoint | undefined {
    const framedImage = shownFramedImage();
    const box = framedImage?.getBoundingClientRect() ?? shownPagesBox();
    function sourceShare(value: number, start: number, size: number): number {
      const share = (value - start) / size;
      return framedImage ? Math.max(0, Math.min(1, share)) : share;
    }
    return box === undefined || box.width <= 0 || box.height <= 0
      ? undefined
      : {
          ...point,
          framedImage,
          page: shown,
          staysThroughResize,
          shareAcross: sourceShare(point.x, box.left, box.width),
          shareDown: sourceShare(point.y, box.top, box.height),
        };
  }

  function shownFramedImage(): HTMLImageElement | null | undefined {
    return scroller?.querySelector<HTMLImageElement>(
      '[data-turns="0"] img[data-guided-panel]',
    );
  }

  export function captureZoomPoint(point: {
    x: number;
    y: number;
  }): () => void {
    const anchor = pointInArtwork(point, true);
    return () => {
      heldPoint = anchor;
    };
  }

  export function holdPoint(
    point: { x: number; y: number },
    staysThroughResize: boolean,
  ): void {
    heldPoint = pointInArtwork(point, staysThroughResize);
  }

  /** Keeps a point of the page in place through a zoom drawn at once, the middle of the window when none is named, and the first of several asked for within a frame. */
  export function holdStillAt(
    point: { x: number; y: number } | undefined,
    staysThroughResize: boolean,
  ): void {
    if (scroller !== undefined && !isHoldPending()) {
      holdPoint(point ?? viewportCentre(scroller), staysThroughResize);
    }
  }

  /** A zoom still on its way to the point it holds keeps that point when a finger lands. */
  function isHoldPending(): boolean {
    return heldPoint !== undefined && heldPoint.appliedZoom === undefined;
  }

  /** Scrolls the zoomed page by whole pixels, the most WebKit takes, and returns how many of those asked for it used: none while the zoom has yet to come to rest on the point it holds. */
  export function panBy(by: { x: number; y: number }): {
    x: number;
    y: number;
  } {
    if (isHoldPending()) {
      return { x: 0, y: 0 };
    }
    heldPoint = undefined;
    const whole = { x: Math.trunc(by.x), y: Math.trunc(by.y) };
    scroller?.scrollBy({ left: whole.x, top: whole.y, behavior: "instant" });
    return whole;
  }

  const releasesZoomAnchor: Attachment<HTMLDivElement> = (element) => {
    const release = () => {
      if (!isHoldPending()) {
        heldPoint = undefined;
      }
    };
    const stopPointer = on(element, "pointerdown", release);
    const stopWheel = on(element, "wheel", release);
    const stopKey = on(element, "keydown", release);
    return () => {
      stopPointer();
      stopWheel();
      stopKey();
    };
  };

  function keepHeldPoint(scale: number, page: number): void {
    const held = heldPoint;
    heldPoint = undefined;
    if (
      held === undefined ||
      !canScroll ||
      held.page !== page ||
      (held.appliedZoom !== undefined && held.appliedZoom !== scale)
    ) {
      return;
    }
    const box = held.framedImage?.isConnected
      ? artworkBox(held.framedImage, rotation)
      : shownPagesBox();
    if (box === undefined) return;
    if (held.staysThroughResize) {
      heldPoint = { ...held, appliedZoom: scale };
    }
    scroller?.scrollBy({
      left: box.left + held.shareAcross * box.width - held.x,
      top: box.top + held.shareDown * box.height - held.y,
      behavior: "instant",
    });
  }

  export function canPanAcross(): boolean {
    return (
      isOnAPage &&
      !isBlank &&
      spaceWidth > 0 &&
      spread.reduce(
        (width, index) => width + sizeOf(index, spread, zoom).width,
        0,
      ) > spaceWidth
    );
  }

  /** What a turn on its way takes off the screen as it goes forward. */
  export function screenBeingLeft(): HTMLElement | undefined {
    return (
      scroller?.querySelector<HTMLElement>('[data-turns="-1"]') ?? undefined
    );
  }

  /** Starts a turn still holding for its page, and waits until it is on the move, though not for long, since a hidden app draws nothing. */
  export async function startHeldTurn(): Promise<void> {
    if (flight?.isFlying === false) {
      launch();
    }
    await Promise.race([
      flying[0]?.ready.catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, LONGEST_START_WAIT_MS)),
    ]);
  }

  export function slideUnderWay(): SlideUnderWay | undefined {
    const [first] = flying;
    if (flight?.timing === undefined || first === undefined) {
      return undefined;
    }
    return {
      from: flight.from,
      timing: flight.timing,
      startedAt: first.startTime ?? document.timeline.currentTime ?? 0,
    };
  }

  /** How far the zoomed page can still be panned each way, and nothing along a way it fits. */
  export function roomToPan(): PanRooms {
    if (scroller === undefined) {
      return { across: undefined, down: undefined };
    }
    const { scrollLeft, scrollTop, scrollWidth, scrollHeight } = scroller;
    const across = scrollWidth - scroller.clientWidth;
    const down = scrollHeight - scroller.clientHeight;
    const fromLeft =
      isReversed && fit === "original" ? across + scrollLeft : scrollLeft;
    return {
      across:
        across < 1 ? undefined : { before: fromLeft, after: across - fromLeft },
      down:
        down < 1 ? undefined : { before: scrollTop, after: down - scrollTop },
    };
  }

  export function shiftInFlight(): number {
    const cell = scroller?.querySelector<HTMLElement>("[data-turns]");
    if (cell === null || cell === undefined) {
      return 0;
    }
    const [across = ""] = getComputedStyle(cell).translate.split(" ");
    const shift = Number.parseFloat(across);
    return Number.isNaN(shift) ? 0 : shift - restOf(Number(cell.dataset.turns));
  }

  let lastShown: number | undefined;
  let couldScroll = false;

  $effect(() => {
    const page = shown;
    const scrolls = canScroll;
    const wasScrollable = couldScroll;
    couldScroll = scrolls;
    if (scroller === undefined || page === lastShown) {
      return;
    }
    lastShown = page;
    if (scrolls || wasScrollable) {
      scroller.scrollTo({ top: 0, left: 0 });
    }
  });

  $effect(() => {
    if (!isWaiting) {
      scroller?.setAttribute("data-shown-page", String(shown + 1));
    }
  });

  function shownPageBox(page: number): DOMRect | undefined {
    const box = scroller
      ?.querySelector('[data-turns="0"]')
      ?.children.item(spread.indexOf(page))
      ?.getBoundingClientRect();
    return box === undefined || box.width === 0 || box.height === 0
      ? undefined
      : new DOMRect(box.x - shiftInFlight(), box.y, box.width, box.height);
  }

  function pageUnder(at: ArtworkPoint): PointOnPage | undefined {
    return reframe.asLaidOut(() => nearestPageTo(at));
  }

  function nearestPageTo(at: ArtworkPoint): PointOnPage | undefined {
    let nearest = Number.POSITIVE_INFINITY;
    let found: PointOnPage | undefined;
    for (const page of spread) {
      const box = shownPageBox(page);
      if (box === undefined) {
        continue;
      }
      const x = Math.max(0, Math.min(1, (at.x - box.left) / box.width));
      const y = Math.max(0, Math.min(1, (at.y - box.top) / box.height));
      const distance = Math.hypot(
        at.x - box.left - x * box.width,
        at.y - box.top - y * box.height,
      );
      if (distance < nearest) {
        nearest = distance;
        found = { page, point: { x, y } };
      }
    }
    return found;
  }

  function placeOnScreen({
    page,
    point,
  }: PointOnPage): ArtworkPoint | undefined {
    const box = shownPageBox(page);
    return box === undefined
      ? undefined
      : {
          x: box.left + point.x * box.width,
          y: box.top + point.y * box.height,
        };
  }

  function isLaidOut(element: HTMLDivElement): boolean {
    return (
      element.offsetWidth === outerWidth && element.offsetHeight === outerHeight
    );
  }

  const pinched = new PinchedMiddle({
    pageUnder: (at) => pageUnder(givenWayAround(scroller).drawn(at)),
    placeOf: (held) => {
      const place = placeOnScreen(held);
      return place && givenWayAround(scroller).atRest(place);
    },
    scrollBy: ({ x, y }) => {
      if (canScroll) {
        scroller?.scrollBy({ left: x, top: y, behavior: "instant" });
      }
    },
    scrolled: () => ({
      x: scroller?.scrollLeft ?? 0,
      y: scroller?.scrollTop ?? 0,
    }),
  });

  function holdMiddle(): void {
    const middle =
      scroller === undefined || zoom <= RESTING_ZOOM
        ? undefined
        : pageUnder(viewportCentre(scroller));
    heldMiddle =
      scroller === undefined || middle === undefined
        ? undefined
        : { ...middle, left: scroller.scrollLeft, top: scroller.scrollTop };
  }

  /** The browser also scrolls a page to keep it inside a window that changed size, which is no choice of the reader's, so only a scroll in the size already laid out moves the held point, and only along the way it went. */
  function followMiddle(element: HTMLDivElement): void {
    if (heldMiddle === undefined || !isLaidOut(element)) {
      return;
    }
    const { scrollLeft: left, scrollTop: top } = element;
    const wentAcross = Math.abs(left - heldMiddle.left) >= 1;
    const wentDown = Math.abs(top - heldMiddle.top) >= 1;
    if (!wentAcross && !wentDown) {
      return;
    }
    const middle = pageUnder(viewportCentre(element));
    if (middle === undefined) {
      return;
    }
    const { page, point } = heldMiddle;
    const isOnAnotherPage = middle.page !== page;
    heldMiddle = {
      page: middle.page,
      point: {
        x: wentAcross || isOnAnotherPage ? middle.point.x : point.x,
        y: wentDown || isOnAnotherPage ? middle.point.y : point.y,
      },
      left,
      top,
    };
  }

  function returnToMiddle(): void {
    if (scroller === undefined) {
      return;
    }
    const middle =
      heldMiddle === undefined ? undefined : placeOnScreen(heldMiddle);
    if (
      heldMiddle === undefined ||
      middle === undefined ||
      heldPoint !== undefined
    ) {
      holdMiddle();
      return;
    }
    scrollToMiddle(scroller, middle);
    heldMiddle = {
      ...heldMiddle,
      left: scroller.scrollLeft,
      top: scroller.scrollTop,
    };
  }

  const followsScrolling: Attachment<HTMLDivElement> = (element) =>
    on(element, "scroll", () => {
      followMiddle(element);
      followPinch();
    });

  function followPinch(): void {
    if (scroller !== undefined && isLaidOut(scroller)) {
      pinched.follow();
    }
  }

  $effect(() => onPinchedViewChange(followPinch));

  $effect(() => {
    const view = { zoom, shown, rotation, crop, fit };
    untrack(() => {
      const middle = takeMiddleOfCutPinch();
      if (middle !== undefined) {
        heldMiddle = middle;
        returnToMiddle();
      } else if (view.zoom > RESTING_ZOOM || heldMiddle !== undefined) {
        holdMiddle();
      }
      if (scroller !== undefined && isLaidOut(scroller)) {
        pinched.take();
      }
    });
  });

  $effect(() => {
    const room = { width: spaceWidth, height: spaceHeight };
    untrack(() => {
      if (pinchedPages.areHeld) {
        cutPinch();
      }
      if (room.width > 0 && room.height > 0) {
        onSettledLayout(() => {
          if (pinched.restore()) {
            holdMiddle();
          } else {
            returnToMiddle();
          }
        });
      }
    });
  });

  function rangeDown(element: HTMLElement): number {
    return element.scrollHeight - element.clientHeight;
  }

  function rangeAcross(element: HTMLElement): number {
    return element.scrollWidth - element.clientWidth;
  }

  function shareOf(offset: number, range: number): number {
    return range > 0 ? offset / range : 0;
  }

  export function place(): SpreadPlace | undefined {
    const surface = scroller;
    return surface === undefined
      ? undefined
      : onSettledLayout(() => ({
          kind: "spread",
          page: shown,
          shareDown: shareOf(surface.scrollTop, rangeDown(surface)),
          shareAcross: shareOf(surface.scrollLeft, rangeAcross(surface)),
        }));
  }

  export function canBeSeen(): boolean {
    return isTargetReady;
  }

  export function restorePlace(target: SpreadPlace): boolean {
    if (!isSpreadSettled || target.page !== shown || scroller === undefined) {
      return false;
    }
    const surface = scroller;
    onSettledLayout(() => {
      surface.scrollTop = target.shareDown * rangeDown(surface);
      surface.scrollLeft = target.shareAcross * rangeAcross(surface);
      holdMiddle();
    });
    return true;
  }

  function resumePlace(): void {
    if (startingPlace !== undefined) {
      restorePlace(startingPlace);
      startingPlace = undefined;
    }
  }

  /** Forgets how the page's last image fared, so an image mounted afresh shows only once it decodes and a failure clears once it loads, and a page counts as decoded only while its image is on the page. */
  function freshImage(index: number): Attachment<HTMLImageElement> {
    return () => {
      untrack(() => {
        decoded.delete(index);
        naturalSizes.delete(index);
        failed.delete(index);
        retrying.delete(index);
        retries.delete(index);
        groundedPages.delete(index);
      });
      return () => {
        untrack(() => {
          decoded.delete(index);
          decodedInView.delete(index);
          naturalSizes.delete(index);
        });
      };
    };
  }

  /** The page's address, a fresh one for each retry so the webview asks the core again. */
  function sourceOf(page: BookPage, index: number): string {
    const retry = retries.get(index);
    const url = omniUrl(page.path);
    return retry === undefined ? url : `${url}?retry=${String(retry)}`;
  }

  function markFailed(index: number, isLate = false): void {
    if (isLate) {
      late.add(index);
    } else {
      late.delete(index);
    }
    failed.add(index);
    retrying.delete(index);
  }

  function failsWhenStalled(index: number): () => void {
    return () => {
      markFailed(index, true);
    };
  }

  function tryAgain(index: number): void {
    if (failed.has(index)) {
      groundedPages.add(index);
      retrying.add(index);
    }
    failed.delete(index);
    asked.askAgain(index);
    retries.set(index, (retries.get(index) ?? 0) + 1);
  }

  async function onFailure(
    index: number,
    page: BookPage,
    image: HTMLImageElement,
  ): Promise<void> {
    const tried = retries.get(index) ?? 0;
    if (tried < RETRIES) {
      asked.askAgain(index);
      retries.set(index, tried + 1);
      return;
    }
    const source = image.getAttribute("src");
    const isLate = await cameTooLate(page.path).catch(() => false);
    if (!isOvertaken(image, source)) {
      markFailed(index, isLate);
    }
  }

  export function imageState(
    path: BookPage["path"],
  ): Size | "failed" | undefined {
    if (pages[shown]?.path !== path) {
      return undefined;
    }
    if (failed.has(shown)) {
      return "failed";
    }
    return decoded.has(shown) ? naturalSizes.get(shown) : undefined;
  }

  function learnImageSize(image: HTMLImageElement, page: BookPage): void {
    deliveredSizes.set(page.path, {
      width: image.naturalWidth,
      height: image.naturalHeight,
    });
  }

  function isLoaded(image: HTMLImageElement): boolean {
    return image.complete && image.naturalWidth > 0;
  }

  /** Chromium and WebKit refuse `decode()` once the image's source changes, so a refusal after a change, or after the image left the page, belongs to an older ask. */
  function isOvertaken(
    image: HTMLImageElement,
    source: string | null,
  ): boolean {
    return !image.isConnected || image.getAttribute("src") !== source;
  }

  async function decodes(image: HTMLImageElement): Promise<boolean> {
    try {
      await image.decode();
      return true;
    } catch {
      return false;
    }
  }

  async function decodesWithinTwoTries(
    image: HTMLImageElement,
    source: string | null,
  ): Promise<boolean> {
    if (await decodes(image)) {
      return true;
    }
    return !isOvertaken(image, source) && decodes(image);
  }

  async function decode(image: HTMLImageElement, index: number): Promise<void> {
    const source = image.getAttribute("src");
    const isDecoded = await decodesWithinTwoTries(image, source);
    if (isOvertaken(image, source)) {
      return;
    }
    if (!isDecoded) {
      markFailed(index);
      return;
    }
    decoded.add(index);
    failed.delete(index);
    retrying.delete(index);
    groundedPages.delete(index);
    if (imagesInView.has(image)) {
      decodedInView.add(index);
    }
  }

  /** Decodes the page again each time it comes into view, as a browser may drop the pixels of an image it has not painted lately, except a page drawn off screen, which counts as drawn two frames later, once Chromium has painted it. */
  function decodeOnEntry(
    index: number,
    view: "hidden" | "ahead" | "entry",
  ): Attachment<HTMLImageElement> {
    return (image) => {
      if (view === "hidden") {
        untrack(() => {
          decodedInView.delete(index);
        });
        return;
      }
      imagesInView.add(image);
      let frame = 0;
      if (!untrack(() => decodedInView.has(index))) {
        if (view === "ahead") {
          frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
              decodedInView.add(index);
            });
          });
        } else if (isLoaded(image)) {
          void decode(image, index);
        }
      }
      return () => {
        cancelAnimationFrame(frame);
        imagesInView.delete(image);
      };
    };
  }

  $effect(() => {
    if (isSpreadSettled) {
      untrack(resumePlace);
    }
  });

  $effect(() => {
    const next = drawnAfter(
      cells,
      untrack(() => drawn),
      { isReady, isDrawn },
    );
    drawn = next;
  });

  $effect(() => {
    if (!isKeeping) {
      return;
    }
    const waiting = setTimeout(() => {
      drawn = undefined;
      isSlow = true;
    }, LONGEST_TURN_WAIT_MS);
    return () => {
      clearTimeout(waiting);
    };
  });

  $effect(() => {
    if (isShownReady) {
      untrack(onShownReady);
    }
  });

  $effect(() => {
    const waiting = new Set(pagesSaidSlow);
    untrack(() => {
      const dropped = [...groundTimers].filter(
        ([index]) => !waiting.has(index),
      );
      for (const [index] of dropped) {
        groundTimers.delete(index);
      }
      const running = new Set(groundTimers.values());
      for (const [, timer] of dropped) {
        if (!running.has(timer)) {
          clearTimeout(timer);
        }
      }
      const starting = [...waiting].filter(
        (index) => !groundTimers.has(index) && !groundedPages.has(index),
      );
      if (starting.length === 0) {
        return;
      }
      const timer = setTimeout(() => {
        for (const index of starting) {
          if (groundTimers.get(index) === timer) {
            groundTimers.delete(index);
            groundedPages.add(index);
          }
        }
      }, SLOW_PAGE_ON_GROUND_MS);
      for (const index of starting) {
        groundTimers.set(index, timer);
      }
    });
  });

  onDestroy(() => {
    for (const timer of groundTimers.values()) {
      clearTimeout(timer);
    }
  });

  $effect(() => {
    if (loadingInSpread === undefined) {
      isSlow = false;
      return;
    }
    const waiting = setTimeout(() => {
      isSlow = true;
    }, SPINNER_DELAY_MS);
    return () => {
      clearTimeout(waiting);
    };
  });
</script>

<div class={["absolute inset-none contain-paint", READER_GROUNDS[background]]}>
  <div
    {@attach pansWhenFocused}
    {...panRegion}
    data-scroll-mark="none"
    style:direction={fit === "original"
      ? isReversed
        ? "rtl"
        : "ltr"
      : undefined}
    bind:this={scroller}
    {@attach releasesZoomAnchor}
    {@attach followsScrolling}
    bind:clientWidth={spaceWidth}
    bind:clientHeight={spaceHeight}
    bind:offsetWidth={outerWidth}
    bind:offsetHeight={outerHeight}
    class={[
      "absolute inset-none grid",
      canScroll ? "overflow-auto" : "overflow-hidden",
      canScroll && !isPinched && "overscroll-contain",
      canPanWithKeys &&
        "focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-reader-accent",
    ]}
  >
    {#if canPanWithKeys}
      <span id={panHintId} hidden>{m.reader_page_pan_hint()}</span>
    {/if}
    {#each cells as cell (cell.spread[0])}
      {const isNeighbour = $derived(cell.offset !== 0)}
      {const isBoxedAlone = $derived(isNeighbour || drawsPagesAhead)}
      {const isOnScreen = $derived(isPainted(cell.offset))}
      {const isHeldUp = $derived(isHeld(cell))}
      {const isDrawnAhead = $derived(isDrawnOffScreen(cell))}
      {const imageView = $derived(
        isOnScreen || !isNeighbour || isHeldUp
          ? "entry"
          : isDrawnAhead
            ? "ahead"
            : "hidden",
      )}
      <div
        aria-hidden={isNeighbour ? "true" : undefined}
        style:direction={fit === "original" ? "ltr" : undefined}
        data-turns={isOnScreen ? cell.offset : undefined}
        class={[
          "flex",
          isBoxedAlone
            ? "fixed inset-s-none inset-bs-none overflow-hidden"
            : "col-start-1 row-start-1",
          ((!isOnScreen && !isHeldUp && !isDrawnAhead) ||
            isHiddenUnderHeld(cell)) &&
            "invisible",
          isNextToShown(cell) && "will-change-transform",
          isReversed && "flex-row-reverse",
        ]}
        style:translate={placeOf(isHeldUp ? 0 : cell.offset)}
        style:min-width="{spaceWidth}px"
        style:min-height="{spaceHeight}px"
        style:width={isBoxedAlone ? `${String(spaceWidth)}px` : "max-content"}
        style:height={isBoxedAlone ? `${String(spaceHeight)}px` : "max-content"}
      >
        {#each cell.spread as index (index)}
          {const angle = $derived(rotationFor(cell.spread))}
          {const page = $derived(pages[index])}
          {#if page !== undefined}
            {const frame = $derived(
              guidedPanel !== undefined &&
                !isNeighbour &&
                index === shown &&
                !isBlank
                ? framePanel(guidedPanel, {
                    width: spaceWidth,
                    height: spaceHeight,
                  })
                : undefined,
            )}
            {const frameBox = $derived(
              frame === undefined ? undefined : unturnedBox(frame, angle),
            )}
            {const size = $derived(
              frame?.viewport ??
                sizeOf(index, cell.spread, isNeighbour ? RESTING_ZOOM : zoom),
            )}
            {const isShown = $derived(spread.includes(index))}
            <div
              class={[
                "relative my-auto shrink-0 reader-page-size",
                frame !== undefined && "overflow-hidden",
                isReversed
                  ? "first:me-auto last:ms-auto"
                  : "first:ms-auto last:me-auto",
                !isLeftOnGround(index) && pageCell.ground,
                frame === undefined && angle !== 0 && "overflow-clip",
              ]}
              data-on-ground={isLeftOnGround(index) ? "" : undefined}
              style:--page-inline="{size.width}px"
              style:--page-block="{size.height}px"
            >
              {#if isBlank}
                <div
                  role="img"
                  aria-label={m.reader_page({ page: index + 1 })}
                  aria-hidden={isShown ? undefined : "true"}
                  class={[BLANK_PAGE_LOOK, "block-full inline-full"]}
                >
                  <span aria-hidden="true">
                    {m.reader_blank_page({
                      page: index + 1,
                      count: pages.length,
                    })}
                  </span>
                </div>
              {:else}
                {#if imageView !== "hidden" && !isReady(index)}
                  <div
                    data-page-loading
                    aria-hidden="true"
                    class={[
                      "absolute inset-none",
                      !isLeftOnGround(index) && pageCell.ground,
                    ]}
                  >
                    {#if !isLoadingSaidAtRest(index)}
                      <div
                        {@attach saysWaitOnceSlow}
                        class="absolute inset-none flex flex-col items-center justify-center text-center"
                      >
                        <PageLoading
                          label={m.reader_page_loading({ page: index + 1 })}
                          surface={isLeftOnGround(index)
                            ? background
                            : pageCell.surface}
                        />
                      </div>
                    {/if}
                  </div>
                {/if}
                <img
                  data-page-artwork=""
                  data-page-rotation={angle === 0 ? undefined : ""}
                  style:rotate={angle === 0 ? undefined : `${String(angle)}deg`}
                  style:--turned-artwork-width={isSideways(angle)
                    ? `${String(size.height)}px`
                    : undefined}
                  style:--turned-artwork-height={isSideways(angle)
                    ? `${String(size.width)}px`
                    : undefined}
                  {@attach freshImage(index)}
                  {@attach asked.freshImage(index)}
                  {@attach decodeOnEntry(index, imageView)}
                  {@attach asked.loadWhenAsked(
                    index,
                    sourceOf(page, index),
                    failsWhenStalled(index),
                  )}
                  data-decoded={decodedInView.has(index) ? "" : undefined}
                  alt={m.reader_page({ page: index + 1 })}
                  aria-hidden={isShown && !isWaiting ? undefined : "true"}
                  data-guided-panel={frame === undefined ? undefined : ""}
                  style:max-width={frame === undefined ? undefined : "none"}
                  style:width={frameBox === undefined
                    ? undefined
                    : `${String(frameBox.width)}px`}
                  style:height={frameBox === undefined
                    ? undefined
                    : `${String(frameBox.height)}px`}
                  style:left={frameBox === undefined
                    ? undefined
                    : `${String(frameBox.left)}px`}
                  style:top={frameBox === undefined
                    ? undefined
                    : `${String(frameBox.top)}px`}
                  decoding="async"
                  draggable="false"
                  style:filter={artworkFilter}
                  class={[
                    "select-none",
                    PAGE_FILTER_MOTION,
                    artworkFilter !== undefined && PAGE_FILTER_LAYER,
                    frame === undefined
                      ? "relative object-contain block-full inline-full"
                      : "absolute",
                    !decoded.has(index) && "invisible",
                  ]}
                  onload={(event) => {
                    if (event.currentTarget instanceof HTMLImageElement) {
                      naturalSizes.set(index, {
                        width: event.currentTarget.naturalWidth,
                        height: event.currentTarget.naturalHeight,
                      });
                      learnImageSize(event.currentTarget, page);
                      void decode(event.currentTarget, index);
                    }
                  }}
                  onerror={(event) => {
                    const image = event.currentTarget;
                    if (
                      image instanceof HTMLImageElement &&
                      image.isConnected
                    ) {
                      void onFailure(index, page, image);
                    }
                  }}
                />
              {/if}
            </div>
          {/if}
        {/each}
      </div>
    {/each}
    {#each failedBeside as { offset, index } (index)}
      <div
        aria-hidden="true"
        inert
        data-moves-with-page={offset}
        dir={uiDirection}
        class={MOVES_WITH_PAGE}
        style:translate={placeOf(offset)}
        style:width="{spaceWidth}px"
        style:height="{spaceHeight}px"
      >
        <PageProblem
          failedPage={index}
          retryingPage={undefined}
          slowPage={undefined}
          isLate={late.has(index)}
          surface={surfaceUnder(index)}
          {bookTitle}
          {areBarsShown}
          onTryAgain={tryAgain}
          {onNextPage}
          {onFocusLeft}
        />
      </div>
    {/each}
    <div class={OVER_THE_PAGE}>
      <div
        class="sticky inset-s-none inset-bs-none"
        style:width="{spaceWidth}px"
        style:height="{spaceHeight}px"
      >
        {#if !isWaiting}
          {@render overlay()}
          <div
            data-moves-with-page={problemPage === undefined ? undefined : 0}
            dir={uiDirection}
            class={MOVES_WITH_PAGE}
            style:translate={placeOf(0)}
            style:width="{spaceWidth}px"
            style:height="{spaceHeight}px"
          >
            <PageProblem
              failedPage={failedInSpread}
              retryingPage={retryingInSpread}
              slowPage={isSlowSaid ? loadingInSpread : undefined}
              isLate={failedInSpread !== undefined && late.has(failedInSpread)}
              surface={surfaceUnder(problemPage)}
              {bookTitle}
              {areBarsShown}
              onTryAgain={tryAgain}
              {onNextPage}
              {onFocusLeft}
            />
          </div>
        {/if}
      </div>
    </div>
    {#if pageLight !== undefined}
      <div class="pointer-events-none fixed inset-none mix-blend-multiply">
        {@render pageLight()}
      </div>
    {/if}
    {#each edgeCells as edge (edge.at)}
      {const isNeighbour = $derived(edge.offset !== 0)}
      {const isOnScreen = $derived(isPainted(edge.offset))}
      <div
        aria-hidden={isNeighbour ? "true" : undefined}
        inert={isNeighbour}
        data-turns={isOnScreen ? edge.offset : undefined}
        class={[
          "pointer-events-none fixed inset-s-none inset-bs-none overflow-hidden",
          !isOnScreen && "invisible",
        ]}
        style:translate={placeOf(edge.offset)}
        style:width="{spaceWidth}px"
        style:height="{spaceHeight}px"
      >
        <div dir={uiDirection} class="contents">
          <BuiltAfterTheTurn
            isNeeded={!isNeighbour || (isOnScreen && flight === undefined)}
          >
            {@render edge.page({ isCurrent: !isNeighbour, isOnScreen })}
          </BuiltAfterTheTurn>
        </div>
      </div>
    {/each}
  </div>
</div>
