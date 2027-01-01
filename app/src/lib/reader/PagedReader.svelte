<script lang="ts">
  import { BookOpen, CircleCheck, Maximize, Languages } from "@lucide/svelte";
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";
  import { MediaQuery, SvelteSet } from "svelte/reactivity";

  import { goto, onNavigate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { getAnimationsSetting } from "#lib/appearance/animations.svelte.ts";
  import { getThemeSetting } from "#lib/appearance/theme.svelte.ts";
  import { coalescedMoves } from "#lib/components/long-press.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { TOUCH_SLOP_PX } from "#lib/components/ui/touch-slop.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import {
    commands,
    type KeyPress,
    type OpenedBook,
    type PagePanelsRequest,
    type Platform,
    type ReadingArrival,
    type SeriesNeighbour,
    type SwipeEdge,
  } from "#lib/ipc/bindings.ts";
  import { folderReadingOrder } from "#lib/library/folder-reading-order.ts";
  import {
    isBackTakenByScreen,
    takeBackWithinScreen,
  } from "#lib/navigation/back-within-screen.ts";
  import ReaderBackSwipe from "#lib/navigation/ReaderBackSwipe.svelte";
  import type { SwipedScreen } from "#lib/navigation/swiped-screen.svelte.ts";
  import { offerLibraryUndo } from "#lib/notices/offer-library-undo.ts";
  import {
    MAY_LAPSE,
    noticeFailure,
    noticeFailureOf,
  } from "#lib/notices/notice-failure.ts";
  import { getNotices, type Notice } from "#lib/notices/notices.ts";
  import {
    isMenuOpen,
    isModalOpen,
  } from "#lib/notices/open-overlays.svelte.ts";
  import { getReaderBookmarks } from "#lib/reader/reader-bookmarks.svelte.ts";
  import {
    hasNativeLook,
    isPointer,
    phoneOf,
    usesCommandKey,
  } from "#lib/page/platform.ts";
  import { libraryBookFileShower } from "#lib/page/show-file.ts";
  import { omniUrl } from "#lib/omni/omni-url.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    COMPACT_SIDE_QUERY,
    isPhoneOnItsSide,
  } from "#lib/page/breakpoints.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { drawForWidth } from "#lib/page/look-width.ts";
  import { holdPhoneForm } from "#lib/page/phone-form.svelte.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { endsOnBack } from "#lib/page/ends-on-back.svelte.ts";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { getBookPresence } from "#lib/reader/book-presence.svelte.ts";
  import { leftReading } from "#lib/reader/left-reading.ts";
  import {
    keepsNoticesOffBar,
    keepsToastsBelowTopBar,
  } from "#lib/notices/toast-room.ts";
  import { saysWhereABookOpened } from "#lib/reader/opening-notice.ts";
  import type { ReaderOrientation } from "#lib/reader/reader-orientation.svelte.ts";
  import { getSmartFeatures } from "#lib/reader/smart-features.svelte.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { bookKindName } from "#lib/series-sections/book-number-words.ts";
  import { shownOpenedBook } from "#lib/series/shown-names.ts";
  import { shortcut } from "#lib/shortcut.ts";

  import BookAtPage from "#lib/reader/BookAtPage.svelte";
  import DirectionMenu from "#lib/reader/DirectionMenu.svelte";
  import OpenedFolderAdding from "#lib/reader/OpenedFolderAdding.svelte";
  import OpenedOutsideLibrary from "#lib/reader/OpenedOutsideLibrary.svelte";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { bookLiftFor } from "#lib/navigation/book-lift.ts";
  import {
    type ScreenCopy,
    showCopy,
  } from "#lib/navigation/previous-screens.ts";
  import { type CaughtTurn, caughtTurn } from "#lib/reader/caught-turn.ts";
  import { READER_GROUNDS, SURFACE_THEMES } from "#lib/reader/page-surface.ts";
  import {
    canSlidePageTurn,
    type SlideUnderWay,
  } from "#lib/reader/page-flight.ts";
  import { givesAtEdges, type PanRooms } from "#lib/reader/edge-give.ts";
  import { FingerSpeed, PageGlide } from "#lib/reader/page-glide.ts";
  import { PageTurner } from "#lib/reader/page-turner.svelte.ts";
  import PageLoading from "#lib/reader/PageLoading.svelte";
  import { nextBookGeneration } from "#lib/reader/next-book-generation.ts";
  import {
    LONGEST_TURN_WAIT_MS,
    showWhenSlow,
    SPINNER_DELAY_MS,
  } from "#lib/reader/show-when-slow.ts";
  import type { EdgePage, EdgeView } from "#lib/reader/page-cells.ts";
  import GuidedPanelBar from "#lib/reader/GuidedPanelBar.svelte";
  import { splitHalf } from "#lib/reader/split-spread.ts";
  import { detectedPanels } from "#lib/reader/guided-panels.ts";
  import type { Size } from "#lib/reader/page-fit.ts";
  import PageStack from "#lib/reader/PageStack.svelte";
  import {
    type CroppedPages,
    croppedPages,
    pageCrop,
    type SpreadPlace,
    type StripPlace,
    suitsMode,
  } from "#lib/reader/cropped-pages.ts";
  import AutoScrollBar from "#lib/reader/AutoScrollBar.svelte";
  import AutoScrollSpeedSheet from "#lib/reader/AutoScrollSpeedSheet.svelte";
  import {
    autoScrollSpeed,
    fasterSpeed,
    pixelsScrolled,
    slowerSpeed,
  } from "#lib/reader/auto-scroll.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import StripFoundCard from "#lib/reader/StripFoundCard.svelte";
  import StripScrubber from "#lib/reader/StripScrubber.svelte";
  import StripStack from "#lib/reader/StripStack.svelte";
  import { mouseBack } from "#lib/reader/mouse-back.ts";
  import {
    type ReaderAction,
    readerShortcuts,
  } from "#lib/reader/reader-keys.ts";
  import { ReaderEntrance } from "#lib/reader/reader-entrance.ts";
  import { ReaderControls } from "#lib/reader/reader-controls.svelte.ts";
  import LightQuickSetting from "#lib/reader/LightQuickSetting.svelte";
  import {
    type PageFit,
    type PageLayout,
    type ReaderLight,
    readerSettings,
  } from "#lib/reader/reader-settings.svelte.ts";
  import { reportCaptureForDocument } from "#lib/problem-report/report-capture.svelte.ts";
  import PanelExportDialog from "./PanelExportDialog.svelte";
  import type { CropPage } from "./panel-selection.ts";
  import ReaderMore from "#lib/reader/ReaderMore.svelte";
  import { makesToastRoom } from "#lib/reader/toast-room.ts";
  import { spreadAt, spreadPosition, spreadsOf } from "#lib/reader/spreads.ts";
  import LayoutQuickSettings from "#lib/reader/LayoutQuickSettings.svelte";
  import JumpToBook from "#lib/reader/JumpToBook.svelte";
  import KeyboardShortcuts from "#lib/reader/KeyboardShortcuts.svelte";
  import { PAGE_FILTER_CSS } from "#lib/reader/page-filter.ts";
  import { allowPinchZoom, fitPinch } from "#lib/reader/pinch-zoom.ts";
  import { reframeTiming } from "#lib/reader/page-reframe.ts";
  import type {
    DoubleTapWindow,
    TapPoint,
  } from "#lib/reader/double-tap-window.ts";
  import ReaderGuide from "#lib/reader/ReaderGuide.svelte";
  import { readerHints } from "#lib/reader/reader-hints.svelte.ts";
  import { settingsKeyOf } from "#lib/reader/earlier-series.ts";
  import { previewTransform } from "./reader-preview.ts";
  import ReaderBookmarkNotes from "./ReaderBookmarkNotes.svelte";
  import {
    type PageRotation,
    turnedPageSize,
    turnedPlace,
    turnPageClockwise,
  } from "./page-rotation.ts";
  import ReadingSettings from "#lib/reader/ReadingSettings.svelte";
  import {
    directionFoundKey,
    seenOnce,
    stripFoundKey,
  } from "#lib/reader/seen-once.ts";
  import {
    fixedTapZones,
    L_SHAPE_GRIDS,
    lShapeBottomFor,
    tapZonesFor,
  } from "#lib/reader/tap-zones.ts";
  import JumpToPage from "#lib/reader/JumpToPage.svelte";
  import ReaderPanel from "#lib/reader/ReaderPanel.svelte";
  import SharedTooltips from "#lib/components/ui/tooltip/SharedTooltips.svelte";
  import ReaderBarShade from "#lib/reader/ReaderBarShade.svelte";
  import ReaderTopBar from "#lib/reader/ReaderTopBar.svelte";
  import {
    edgeToEdgeBarFill,
    READER_FLOATING_BUTTON,
  } from "#lib/reader/reader-bar.ts";
  import {
    restingCountLook,
    zoomPillLook,
  } from "#lib/reader/resting-count-look.ts";
  import {
    ReaderChrome,
    setReaderChrome,
  } from "#lib/reader/reader-chrome.svelte.ts";
  import {
    isFocusLost,
    isPressedWithoutTouch,
  } from "#lib/reader/pane-focus.ts";
  import { isZoomedIn, zoneAction } from "#lib/reader/reader-zoom.ts";
  import {
    askedPastLimits,
    shownPastLimits,
    withinLimits,
  } from "#lib/reader/zoom-limits.ts";
  import { followsPinch } from "#lib/reader/two-finger-pinch.ts";
  import {
    type ReadingCore,
    ReadingReport,
    readingReportsFor,
  } from "#lib/reader/reading-report.ts";
  import { leavePreset } from "#lib/reader/reading-presets.svelte.ts";
  import {
    inReadingOrder,
    type PageTurn,
    type ReadingDirection,
    seriesReadingDirection,
  } from "#lib/reader/reading-direction.svelte.ts";
  import { pagesLookLikeStrip } from "#lib/reader/strip-pages.ts";
  import { StripEndSwipe } from "#lib/reader/strip-end-swipe.ts";
  import { Swipe } from "#lib/reader/swipe.ts";
  import { utcOffsetMinutes } from "#lib/reader/utc-offset.ts";
  import { followVolumeKeys, hasVolumeKeys } from "#lib/reader/volume-keys.ts";
  import {
    forgetPagedInto,
    moveWithinReader,
  } from "#lib/reader/reader-origin.ts";
  import {
    leadsBackToSeries,
    type ReaderWayBack,
  } from "#lib/reader/reader-way-back.ts";
  import { readingLeft } from "#lib/reader/reading-left.ts";
  import { getReaderReturns } from "#lib/navigation/reader-returns.ts";
  import { getSkipUpNextSetting } from "#lib/up-next/skip-up-next.svelte.ts";
  import UpNext from "#lib/up-next/UpNext.svelte";

  const SWIPE_MIN_PX = 48;
  const STRIP_GUIDE_KEY = "omnileaf.readerGuide.strip";
  const RESTING_SCALE = 1;
  /** Long enough that turning pages in a run announces only the page they stop on. */
  const ANNOUNCE_DELAY_MS = 300;
  const CONTROLS_HIDE_AFTER_MS = 3000;
  /** How near the window's top or bottom the pointer brings hidden controls back. */
  const REVEAL_EDGE_PX = 48;
  const TURN_STEPS = { next: 1, previous: -1 } as const satisfies Record<
    PageTurn,
    number
  >;
  interface ReaderPress {
    readonly pointerId: number;
    readonly isInWindow: boolean;
    readonly isSecondTap: boolean;
  }

  interface FingerPan {
    readonly pointerId: number;
    readonly x: number;
    readonly y: number;
  }

  interface ControlPress {
    /** Where the control stood, before the page followed the mouse. */
    readonly stood: DOMRect;
    readonly pageFollowed: number;
  }

  const PREVIOUS_BOOK_AT = -1;
  const TURNS_BEFORE_UP_NEXT = 2;
  const LATE_TIMER_MS = 16;
  /** Browsers can run an overdue timer before a touch that already waits, so a page that was busy leaves the touch this long to arrive. */
  const WAITING_TOUCH_MS = 50;
  const UP_NEXT = "[data-up-next]";
  const UP_NEXT_CONTROLS = [
    "a[href]",
    "button",
    "input",
    "label",
    "select",
    "summary",
    "textarea",
    "[contenteditable]",
    "[role=button]",
    "[role=checkbox]",
    "[role=link]",
    "[role=menuitem]",
    "[role=option]",
    "[role=radio]",
    "[role=slider]",
    "[role=switch]",
    "[role=tab]",
    '[tabindex]:not([tabindex="-1"])',
    "[data-setting-row]",
  ].join(", ");
  const TURN_LABELS = {
    next: m.reader_next_page,
    previous: m.reader_previous_page,
  } satisfies Record<PageTurn, () => string>;

  let {
    book,
    platform,
    opensAtEnd,
    hasJumped,
    isPagedInto,
    splitSpread = $bindable(false),
    wayBack,
    tapWindow,
    leaveReader,
    swiped,
    isHandingOff,
    takeCaughtTurn,
    orientation,
  }: {
    book: OpenedBook;
    platform: Platform;
    opensAtEnd: boolean;
    hasJumped: boolean;
    isPagedInto: boolean;
    splitSpread?: boolean;
    wayBack: ReaderWayBack;
    tapWindow: DoubleTapWindow;
    leaveReader: () => Promise<void>;
    swiped: SwipedScreen;
    isHandingOff: boolean;
    /** Hands over, once, the turn that brought this book in, when it is still on its way. */
    takeCaughtTurn: () => CaughtTurn | undefined;
    orientation?: ReaderOrientation | undefined;
  } = $props();

  const arrival: ReadingArrival = untrack(() =>
    opensAtEnd ? "pagedBackInto" : "opened",
  );
  const openingGeneration = untrack(() => book.generation ?? 0);
  const CORE: ReadingCore = {
    restored: (id, page) =>
      commands.readingRestored(id, page, utcOffsetMinutes(new Date()), arrival),
    shown: (id, page) =>
      commands.pageShown(id, page, utcOffsetMinutes(new Date())),
    turnedPastEnd: (id) => commands.turnedPastEnd(id),
    closed: (id) => commands.closeBook(id, openingGeneration),
  };

  const screenshotMode = getScreenshotMode();
  const reportCapture = reportCaptureForDocument();
  const smartFeatures = getSmartFeatures();
  const animations = getAnimationsSetting();
  const theme = getThemeSetting();
  const bookPresence = getBookPresence();
  const named = $derived(shownOpenedBook(book, screenshotMode.isOn));
  const blanksPages = $derived(
    screenshotMode.isOn && screenshotMode.options.blankReaderPages,
  );

  const turner = untrack(
    () =>
      new PageTurner(
        book.pages.length,
        opensAtEnd ? book.pages.length - 1 : book.startPage,
      ),
  );
  const report = untrack(
    () =>
      new ReadingReport(
        book.id,
        { ...CORE, queue: readingReportsFor(document) },
        (error) => {
          reportError(error);
        },
      ),
  );
  let lockedProgress = $state.raw<{
    readonly shown: number;
    readonly isOnSecondHalf: boolean;
    readonly stripPlace: StripPlace | undefined;
  }>();
  const swipe = new Swipe(SWIPE_MIN_PX);
  const stripEndSwipe = new StripEndSwipe();
  let slide = $state(0);
  let screenLeft = $state.raw<ScreenCopy>();
  let slideCarriedOn: SlideUnderWay | undefined = $state.raw();
  let dragFrom = 0;
  let controlPress: ControlPress | undefined;
  let isSettling = $state(false);
  let isSliderHeld = $state(false);
  let leaving: "previous" | "next" | undefined = $state();
  let leftAt = 0;
  let hasLeft = false;
  let hasShownUpNext = $state(false);
  let isHoldFromAnotherBook = untrack(() => isPagedInto);
  const controls = new ReaderControls(CONTROLS_HIDE_AFTER_MS);
  let hasOpened = $state(false);
  const skipUpNext = getSkipUpNextSetting();
  const notices = getNotices();
  const chrome = untrack(() => new ReaderChrome(platform));
  const hasCompactSide = new MediaQuery(COMPACT_SIDE_QUERY);
  setReaderChrome(chrome);
  holdPhoneForm("turnedAndroidPhone");
  drawForWidth(chrome.lookWidth);
  const seriesKey = untrack(() => settingsKeyOf(book));
  const reading = untrack(() =>
    seriesReadingDirection(
      seriesKey,
      book.readingDirection,
      smartFeatures.choosesReadingMode ? pagesLookLikeStrip(book.pages) : false,
      folderReadingOrder(book.newSeriesFolder),
    ),
  );
  const settings = untrack(() =>
    readerSettings(seriesKey, new AndroidPhone(chrome.lookWidth)),
  );
  const guidesSeenNow = new SvelteSet<string>();
  const guideKey = $derived(
    reading.mode === "longStrip"
      ? STRIP_GUIDE_KEY
      : settings.look.tapZones === "edges"
        ? `omnileaf.readerGuide.${reading.direction}`
        : `omnileaf.readerGuide.zones.${settings.look.tapZones}`,
  );
  const hints = readerHints();
  const isGuideDue = $derived(
    hints.isGuideDue(guidesSeenNow.has(guideKey) || seenOnce(guideKey).isSeen),
  );
  const look = $derived(settings.look);
  const artworkFilter = $derived(PAGE_FILTER_CSS[settings.visiblePageFilter]);
  const isStrip = $derived(reading.mode === "longStrip");
  const crop = $derived(pageCrop(look.cropsBorders, isStrip));
  let cropped: CroppedPages | undefined = $state.raw(
    untrack(() =>
      crop === "whole" ? { pages: book.pages, crop: "whole" } : undefined,
    ),
  );

  const isStripShown = $derived(
    cropped === undefined || suitsMode(cropped.crop, isStrip)
      ? isStrip
      : !isStrip,
  );
  const hasEdgeSlider = $derived(isStripShown && chrome.isOnPhone);

  let nextCropped:
    (CroppedPages & { readonly asked: CroppedPages["crop"] }) | undefined =
    $state.raw();
  /** The same pages cropped another way, drawn behind the ones on screen until they can be seen themselves. */
  const waiting = $derived(
    nextCropped?.asked === crop && isStripShown === isStrip
      ? nextCropped
      : undefined,
  );
  const stacks = $derived(
    [waiting, cropped].filter((stack) => stack !== undefined),
  );
  let startAt: StripPlace | SpreadPlace | undefined = $state.raw();

  const isTryingPreset = $derived(settings.isTryingPreset);
  let shownCrop: CroppedPages["crop"] | undefined = $state();
  let beforePreset:
    | {
        readonly shown: number;
        readonly place: StripPlace | SpreadPlace | undefined;
        readonly rotation: PageRotation;
        readonly part: number;
        readonly direction: ReadingDirection;
        readonly wasScrolling: boolean;
      }
    | undefined;
  let placeToRestore:
    | {
        readonly shown: number;
        readonly crop: CroppedPages["crop"];
        readonly place: StripPlace | SpreadPlace;
      }
    | undefined = $state.raw();

  $effect.pre(() => {
    const isTrying = isTryingPreset;
    untrack(() => {
      if (isTrying) {
        startTryingPreset();
      } else {
        stopTryingPreset();
      }
    });
  });

  function startTryingPreset(): void {
    if (beforePreset !== undefined) {
      return;
    }
    placeToRestore = undefined;
    dropWaitingTap();
    beforePreset = {
      shown: turner.shown,
      place: (strip ?? paged)?.place(),
      rotation: keptRotation,
      part: partIndex,
      direction: reading.keptDirection,
      wasScrolling: pauseIfRunning(),
    };
  }

  /** Leaves the page and the place on it where they were before the preset was tried, whether it was applied or left. */
  function stopTryingPreset(): void {
    const before = beforePreset;
    beforePreset = undefined;
    if (before === undefined || before.shown !== turner.shown) {
      return;
    }
    if (before.place !== undefined) {
      const place =
        before.place.kind === "spread"
          ? turnedPlace(before.place, before.rotation, keptRotation)
          : before.place;
      placeToRestore = { shown: before.shown, crop, place };
    }
    if (before.direction === reading.direction) {
      returnToPart(before.part);
    }
    if (before.wasScrolling && isStrip && autoScroll === "paused") {
      autoScroll = "running";
    }
  }

  $effect(() => {
    if (placeToRestore === undefined) {
      return;
    }
    const { place, shown } = placeToRestore;
    const isGone =
      shown !== turner.shown ||
      placeToRestore.crop !== crop ||
      (place.kind !== "spread") !== isStrip;
    if (
      isGone ||
      (crop === shownCrop &&
        waiting === undefined &&
        (place.kind === "spread"
          ? paged?.restorePlace(place)
          : strip?.restorePlace(place)))
    ) {
      placeToRestore = undefined;
    }
  });

  function show(next: CroppedPages, asked: CroppedPages["crop"]): void {
    const isSameCrop = next.crop === cropped?.crop;
    if (!isSameCrop) {
      startAt = (isStripShown ? strip : paged)?.place();
    }
    if (cropped === undefined || isSameCrop || isStripShown !== isStrip) {
      cropped = next;
      nextCropped = undefined;
    } else {
      nextCropped = { ...next, asked };
    }
  }

  function showWholePages(pages: CroppedPages["pages"]): void {
    if (cropped?.crop !== "whole" || cropped.pages !== pages) {
      show({ pages, crop: "whole" }, "whole");
    }
  }

  /** Puts the stack behind at the place the reader has reached since it was started, which can bring in pages it has yet to draw. */
  function takeUpPlace(behind: CroppedPages["crop"]): void {
    if (isStripShown) {
      const place = strip?.place();
      if (place !== undefined) {
        strips[behind]?.restorePlace(place);
      }
      return;
    }
    const place = paged?.place();
    if (place !== undefined) {
      pageds[behind]?.restorePlace(place);
    }
  }

  $effect(() => {
    if (
      waiting === undefined ||
      isSettling ||
      slide !== 0 ||
      isUnderTwoFingers ||
      zoomLanding !== undefined
    ) {
      return;
    }
    const { crop: behind } = waiting;
    const stack = (isStripShown ? strips : pageds)[behind];
    if (stack?.canBeSeen() !== true) {
      return;
    }
    untrack(() => {
      takeUpPlace(behind);
      if (stack.canBeSeen()) {
        cropped = waiting;
        nextCropped = undefined;
      }
    });
  });

  $effect(() => {
    const asked = crop;
    const { pages } = book;
    if (asked === "whole") {
      shownCrop = asked;
      untrack(() => {
        showWholePages(pages);
      });
      return;
    }
    shownCrop = undefined;
    let isAsked = true;
    void croppedPages(pages, asked).then((answer) => {
      if (isAsked) {
        show(answer, asked);
        shownCrop = asked;
      }
    });
    return () => {
      isAsked = false;
    };
  });
  const stripFound = untrack(() => seenOnce(stripFoundKey(seriesKey)));
  let isStripFoundSeen = $state(stripFound.isSeen);

  function seeStripFound(): void {
    stripFound.see();
    isStripFoundSeen = true;
  }
  interface StripControls {
    canBeSeen: () => boolean;
    isAtItsEnd: () => boolean;
    scrollByScreen: (step: number) => boolean;
    scrollByPixels: (pixels: number) => boolean;
    shownPageHeight: () => number;
    shownScreenHeight: () => number;
    seekToPage: (index: number) => void;
    place: () => StripPlace | undefined;
    restorePlace: (target: StripPlace) => boolean;
    restoreProgress: (target: StripPlace, shownPage: number) => void;
    scrubTo: (along: number) => void;
    pageAlong: (along: number) => number;
  }
  interface PagedControls {
    canBeSeen: () => boolean;
    captureZoomPoint: (point: { x: number; y: number }) => () => void;
    place: () => SpreadPlace | undefined;
    restorePlace: (target: SpreadPlace) => boolean;
    shiftInFlight: () => number;
    screenBeingLeft: () => HTMLElement | undefined;
    slideUnderWay: () => SlideUnderWay | undefined;
    startHeldTurn: () => Promise<void>;
    canPanAcross: () => boolean;
    readyToTurn: () => void;
    holdPoint: (
      point: { x: number; y: number },
      staysThroughResize: boolean,
    ) => void;
    panBy: (by: { x: number; y: number }) => { x: number; y: number };
    readyToZoom: () => void;
    holdStillAt: (
      point: { x: number; y: number } | undefined,
      staysThroughResize: boolean,
    ) => void;
    startPinch: (at: { x: number; y: number }) => number | undefined;
    pinchTo: (at: { x: number; y: number }, spread: number) => void;
    roomToPan: () => PanRooms;
    endPinch: (at: { x: number; y: number }, restingZoom: number) => boolean;
    catchZoom: (at: { x: number; y: number }) => void;
    zoomRested: () => Promise<void>;
    imageState: (
      path: PagePanelsRequest["path"],
    ) => Size | "failed" | undefined;
  }
  const strips: Partial<
    Record<CroppedPages["crop"], StripControls | undefined>
  > = $state({});
  const pageds: Partial<
    Record<CroppedPages["crop"], PagedControls | undefined>
  > = $state({});
  const stripsProgress: Partial<Record<CroppedPages["crop"], number>> = $state(
    {},
  );
  const strip = $derived(cropped && strips[cropped.crop]);
  const paged = $derived(cropped && pageds[cropped.crop]);
  const stripProgress = $derived(
    (cropped && stripsProgress[cropped.crop]) ?? 0,
  );
  let autoScroll: "off" | "running" | "paused" = $state("off");
  let autoScrollBar: { focusReadout: () => void } | undefined = $state();
  let isSpeedOpen = $state(false);
  let resumesAfterSpeed = false;
  let isSpeedTapped = false;
  let isTouchPausing = false;
  const pausesHintId = $props.id();
  const zonesPause = $derived.by(() => autoScroll === "running");
  const canUseMyPace = $derived(
    smartFeatures.autoScrollsAtMyPace && book.secondsPerPage !== null,
  );
  const scrollSpeed = $derived(
    autoScrollSpeed({
      choice: canUseMyPace ? look.autoScrollSpeed : "set",
      screensPerMinute: look.screensPerMinute,
      secondsPerPage: book.secondsPerPage,
    }),
  );
  let isSettingsOpen = $state(false);
  let areSettingsOverGuidance = $state(false);
  let readerHeight = $state(0);
  let safeTop = $state(0);
  let settingsHeight = $state(0);
  let commandBarHeight = $state(0);
  const previewsOverPane = $derived(
    isSettingsOpen && chrome.hasCompactCommandBar,
  );
  const sheetHeight = $derived(
    chrome.usesSettingsDrawer || previewsOverPane ? settingsHeight : 0,
  );
  const previewingSettings = $derived(
    chrome.usesSettingsDrawer && (isSettingsOpen || sheetHeight > 0),
  );
  /** Grows the page back by itself once the drawer closes, as the drawer leaves faster and faster and would hand it the last tenth of its size in one frame. */
  const growsBack = $derived(chrome.usesSettingsDrawer && !isSettingsOpen);
  const areBarsAway = $derived(isSettingsOpen && chrome.hasFullHeightSidePanel);
  const showsBars = $derived(
    controls.isShown && !previewingSettings && !areBarsAway,
  );
  const bookLift = bookLiftFor(document);
  const motion = new AndroidMotion("reader");
  const entrance = new ReaderEntrance({
    allowed: () => (screenLeft === undefined ? motion.allowed : "still"),
    showsBars: () => showsBars,
    isUnderCover: () => bookLift.isLifting,
  });

  $effect(() => {
    if (!showsBars) {
      entrance.letBarsGo();
    }
  });
  let areShortcutsOpen = $state(false);
  let isJumpOpen = $state(false);
  let panelTakesFocus = $state(true);
  let upNextScreen: { focusHeading: () => void } | undefined = $state();
  let isPageJumpOpen = $state(false);
  let moreMenu: { focusTrigger: () => void } | undefined = $state();
  /** Android's lock cover sends this once it has taken the preview back in the app's core. */
  const PANEL_EXPORT_REVOKED = "omnileaf-panel-export-revoked";
  let panelExport:
    | {
        readonly pages: readonly CropPage[];
        readonly generation: number;
        readonly current: number;
      }
    | undefined = $state.raw();
  let isPanelExportOpen = $state(false);
  let panelDialog: { goBack: () => void } | undefined = $state();
  let panelCapabilities = $state.raw({ save: false, share: false });
  $effect(() => {
    let isMounted = true;
    void commands
      .panelExportCapabilities()
      .then((capabilities) => {
        if (isMounted) {
          panelCapabilities = capabilities;
        }
      })
      .catch(reportFailure);
    return () => {
      isMounted = false;
    };
  });
  const canExportPanel = $derived.by(
    () =>
      (panelCapabilities.save || panelCapabilities.share) &&
      !screenshotMode.isOn &&
      !reportCapture.isActive &&
      typeof book.generation === "number" &&
      !isOffPages &&
      hasOpened,
  );

  const barTiming = $derived(
    showsBars
      ? "android:motion-reader:duration-effects"
      : "android:motion-reader:duration-fast-effects",
  );

  function bookOpened(): void {
    hasOpened = true;
    controls.bookOpened();
    forgetPagedInto();
    if (!bookLift.pageShown()) {
      entrance.firstPageShown();
    }
  }

  function openPanelExport(): void {
    const { generation } = book;
    if (!canExportPanel || typeof generation !== "number") {
      return;
    }
    const indexes =
      isStripShown || pageMode !== "full" ? [turner.shown] : spread;
    const pages = indexes.flatMap((index) => {
      const page = book.pages[index];
      return page === undefined
        ? []
        : [{ index, path: page.path, rotation, shown: splitPanel?.rect }];
    });
    if (pages.length === 0) {
      return;
    }
    pauseIfRunning();
    panelExport = { pages, generation, current: turner.shown };
    isPanelExportOpen = true;
    holdControls(true);
  }

  function closePanelExport(): void {
    isPanelExportOpen = false;
    holdControls(false);
  }

  function sayPanelSaved(): void {
    notices.show({
      tone: "plain",
      icon: CircleCheck,
      title: m.reader_crop_saved(),
    });
  }

  /** Waits a tick, as Screenshot mode clears the notices in the same turn as it takes the crop away. */
  function sayOldFileGone(): void {
    void tick().then(() => {
      noticeFailure(notices, m.reader_crop_old_file_gone());
    });
  }

  /** Takes the crop off the screen at once, with no motion that would still show it. */
  function revokePanelExport(): void {
    panelExport = undefined;
    closePanelExport();
    moreMenu?.focusTrigger();
  }

  $effect(() =>
    on(window, PANEL_EXPORT_REVOKED, () => {
      if (panelExport !== undefined) {
        revokePanelExport();
      }
    }),
  );

  $effect.pre(() => {
    if (
      panelExport !== undefined &&
      (!canExportPanel ||
        panelExport.current !== turner.shown ||
        panelExport.generation !== book.generation)
    ) {
      untrack(revokePanelExport);
    }
  });
  let returnPage: number | undefined = $state();
  let soughtPage: number | undefined;
  const isPanelOpen = $derived(isSettingsOpen || isJumpOpen);
  const isOverlayOpen = $derived(
    isPanelOpen || areShortcutsOpen || isPageJumpOpen,
  );
  const isBesidePanel = $derived(
    chrome.hasSidePanel &&
      (isSettingsOpen || (chrome.isOnAndroidTablet && isJumpOpen)),
  );
  const panelRoom = $derived.by(() => {
    if (chrome.hasSidePanel) {
      return isBesidePanel && "inset-e-reader-side-panel";
    }
    return (
      isPanelOpen &&
      (chrome.isCommandBar
        ? "medium:inset-e-reader-settings-room"
        : "expanded:inset-e-reader-settings-room")
    );
  });
  /** The height a phone on its side needs, for each time its text is the usual size, before the quick settings leave the page room between the bars. */
  const QUICK_SETTINGS_LEAST_HEIGHT = 340;
  const textScale = new TextScale();
  const hasRoomForQuickSettings = $derived(
    platform !== "android" ||
      !chrome.isOnPhoneOnItsSide ||
      readerHeight === 0 ||
      readerHeight >= QUICK_SETTINGS_LEAST_HEIGHT * textScale.shown,
  );
  const isPageBetweenBars = $derived(
    isBesidePanel && !chrome.hasFullHeightSidePanel && !isStripShown,
  );
  const bottomPlace = $derived.by(() => {
    if (chrome.isOnAndroidTablet) {
      return [
        "inset-s-reader-side-start inset-be-reader-toolbar-bottom",
        isBesidePanel
          ? "inset-e-reader-beside-panel"
          : "inset-e-reader-side-end",
      ];
    }
    const room = panelRoom && [panelRoom, "expanded:inset-s-reader-side-start"];
    if (chrome.isCommandBar) {
      return ["inset-x-none inset-be-none", room];
    }
    if (chrome.isOnIpad) {
      return [
        "inset-x-reader-dock-side inset-be-reader-bar-bottom mx-auto max-inline-reader-dock",
        room,
      ];
    }
    return [
      "expanded:inset-x-reader-dock-side expanded:inset-be-lg expanded:mx-auto expanded:max-inline-reader-dock",
      chrome.spans
        ? "inset-x-none inset-be-none"
        : "inset-s-reader-bar-start inset-e-reader-bar-end inset-be-reader-bar-bottom",
      room,
    ];
  });
  const coversPage = $derived(
    isPanelExportOpen || (isPanelOpen && chrome.hasCompactCommandBar),
  );
  let zoom = $state(1);
  const ZOOM_STEP = 1.25;
  const ZOOM_LIMITS = { least: 1, most: 5 };
  const ZOOM_DOUBLE = 2;
  /** A page left hardly larger than its fit goes back to it, since nobody means to pan a page by a hair. */
  const SMALLEST_ZOOM = 1.05;
  const partNumber = new Intl.NumberFormat(getLocale());
  const percent = new Intl.NumberFormat(getLocale(), { style: "percent" });
  /** How far Light dims a page at its lowest brightness and tints it at its warmest. */
  const DIMMEST = 0.8;
  const WARMEST = 0.35;
  const sides = $derived({
    left: inReadingOrder("previous", reading.direction),
    right: inReadingOrder("next", reading.direction),
  });
  const lShapeBottom = $derived(lShapeBottomFor(platform, chrome.windowWidth));
  const zoneLayout = $derived(
    tapZonesFor(
      fixedTapZones(look.tapZones, look.customTapZones) ?? look.tapZones,
      sides,
      lShapeBottom,
    ),
  );
  let heading: HTMLHeadingElement | undefined = $state();
  let viewportScale = $state(RESTING_SCALE);
  const isOriginalFit = $derived(!isStrip && look.fit === "original");
  const pansOriginalAcross = $derived(
    isOriginalFit && (paged?.canPanAcross() ?? false),
  );
  const isPinched = $derived(isZoomedIn(viewportScale));
  /** Whether the browser's pinch began on a framed page, whose frame it then leaves alone. */
  let isFramePinched = $state(false);
  const isPagePanning = $derived(isPinched || zoom > 1);
  /** A touch browser's pinch carries the bars off the glass with everything else, and only the ends of a strip bring them back. */
  const hasBarsOffTheGlass = $derived(isPinched && !isPointer(platform));
  /** The zoom the page is drawn at under two fingers, until they lift. */
  let pinchedZoom: number | undefined = $state();
  let isHeldByFingers = $state(false);
  const isUnderTwoFingers = $derived(pinchedZoom !== undefined);
  /** The zoom two fingers left the page at, where a tap at its side ends a pan rather than asks for the next page. */
  let zoomFromFingers: number | undefined = $state();
  const isZoomedByFingers = $derived(zoom > 1 && zoom === zoomFromFingers);
  const shownZoom = $derived(
    withinLimits(Math.max(pinchedZoom ?? zoom, viewportScale), ZOOM_LIMITS),
  );
  const nextPageDragEdge: SwipeEdge | null = $derived.by(() => {
    if (isStrip) {
      return null;
    }
    return reading.direction === "rightToLeft" ? "left" : "right";
  });

  const pageSizes = $derived(book.pages.map((page) => page.size));
  const isTwoUp = $derived(!isStrip && look.layout === "two");
  const spreads = $derived(spreadsOf(pageSizes, isTwoUp));
  const shownLayout = $derived(isStrip ? "strip" : look.layout);
  const keptLayout = $derived(
    reading.keptMode === "longStrip" ? "strip" : settings.keptLayout,
  );
  const rotationScope = $derived({
    page: turner.shown,
    isPastEnd: turner.isPastEnd,
    layout: keptLayout,
  });
  let turned = $state.raw<{
    scope: typeof rotationScope;
    angle: PageRotation;
  }>();
  const keptRotation = $derived(
    turned?.scope === rotationScope ? turned.angle : 0,
  );
  const rotation = $derived(
    shownLayout === keptLayout && !blanksPages ? keptRotation : 0,
  );

  function rotatePage(): void {
    paged?.readyToTurn();
    turned = { scope: rotationScope, angle: turnPageClockwise(rotation) };
  }

  const spreadIndex = $derived(spreadAt(spreads, turner.shown));
  const spread = $derived(spreads[spreadIndex] ?? [turner.shown]);
  const readerBookmarks = getReaderBookmarks();
  const bookmarkSession = untrack(() =>
    readerBookmarks.open(book, captureBookmarkSettlement),
  );
  onDestroy(() => {
    bookmarkSession?.close();
  });
  const bookmarks = bookmarkSession?.pages ?? null;
  const isBookmarked = $derived(
    spread.some((page) => bookmarks?.has(page) === true),
  );
  const pageNumber = $derived(turner.shown + 1);
  const pageCount = $derived(book.pages.length);
  const pageLine = $derived(
    m.reader_slider_value({ page: pageNumber, count: pageCount }),
  );
  const seriesHref = $derived(
    book.isInLibrary
      ? resolve("/(app)/series/[id]", { id: book.series })
      : resolve("/(app)"),
  );

  const nextHref = $derived(
    book.next === null
      ? undefined
      : resolve("/read/[book]", { book: book.next.id }),
  );
  const isUpNextNear = $derived(
    turner.isPastEnd || spreadIndex >= spreads.length - TURNS_BEFORE_UP_NEXT,
  );
  const nextBookId = $derived(book.next?.id);
  let hasApproachedUpNext = $state(false);
  let isNextBookReady = $state(false);

  $effect(() => {
    if (isUpNextNear) {
      hasApproachedUpNext = true;
    }
  });

  $effect(() => {
    if (!hasApproachedUpNext || nextBookId === undefined) {
      return;
    }
    const generation = nextBookGeneration();
    let isWanted = true;
    void commands
      .readyBook(nextBookId, crop, "upNext", generation)
      .then((readied) => {
        if (isWanted) {
          isNextBookReady = readied.status === "ok" && readied.data;
        }
      });
    return () => {
      isWanted = false;
      isNextBookReady = false;
      void commands.dropReadyBook(generation);
    };
  });
  const previousHref = $derived(
    book.previous === null
      ? undefined
      : resolve("/read/[book]", { book: book.previous.id }),
  );
  const skipsUpNext = $derived(
    skipUpNext.isOn && nextHref !== undefined && !hasShownUpNext,
  );
  const upNextAt = $derived(spreads.length);
  const nextBookAt = $derived(
    skipsUpNext ? spreads.length : spreads.length + 1,
  );
  const stripAt = $derived.by(() => {
    switch (leaving) {
      case "previous":
        return PREVIOUS_BOOK_AT;
      case "next":
        return nextBookAt;
      case undefined:
        return turner.isPastEnd ? upNextAt : spreadIndex;
    }
  });
  const isOffPages = $derived(turner.isPastEnd || leaving !== undefined);
  const isReversed = $derived(reading.direction === "rightToLeft");

  untrack(() => {
    const turn = takeCaughtTurn();
    if (turn !== undefined && goesOnWith(turn)) {
      slide = turn.shift;
      screenLeft = turn.screenLeft;
      slideCarriedOn = turn.slide;
    }
  });

  /** The screen left can lie only before the first page, on the side it was leaving by, and only pages already here can be drawn beside it. */
  function goesOnWith(turn: CaughtTurn): boolean {
    return (
      slidesPages() &&
      !isStrip &&
      crop === "whole" &&
      stripAt === 0 &&
      turn.isReversed === isReversed
    );
  }
  type PageMode = "full" | "guided" | "split";
  let guided = $state(false);
  const pageMode: PageMode = $derived(
    splitSpread ? "split" : guided ? "guided" : "full",
  );
  let partIndex = $state(0);
  let modeJump = $state(0);
  /** The panel or half to open a page on in place of its first, where one past the last means the last. */
  let modeEntry: { readonly path: string; readonly part: number } | undefined =
    untrack(() =>
      splitSpread && opensAtEnd ? lastPartOf(pageCount - 1) : undefined,
    );

  function lastPartOf(index: number): typeof modeEntry {
    return partOf(index, Number.POSITIVE_INFINITY);
  }

  function partOf(index: number, part: number): typeof modeEntry {
    const path = book.pages[index]?.path;
    return path === undefined ? undefined : { path, part };
  }

  /** Opens the page shown on `part` again if looking at it in another way loses it. */
  function returnToPart(part: number): void {
    const entry = part === 0 ? undefined : partOf(turner.shown, part);
    if (entry === undefined || pageMode === "full") {
      return;
    }
    modeEntry = entry;
    void tick().then(() => {
      if (modeEntry === entry) {
        modeEntry = undefined;
      }
    });
  }

  let guideExit: HTMLButtonElement | null = $state(null);
  let guideHeight = $state(0);
  let footerHeight = $state(0);
  let panelReply:
    | {
        request: PagePanelsRequest;
        panels: ReturnType<typeof detectedPanels>;
      }
    | undefined = $state.raw();
  const canChoosePageMode = $derived(!isStrip && !screenshotMode.isOn);
  const showsGuidance = $derived(
    pageMode !== "full" && canChoosePageMode && !isOffPages,
  );
  const showsModeBar = $derived(showsGuidance && !controls.isHeld);
  const guidanceRest = $derived(controls.isShown ? footerHeight : 0);
  let guidanceUnderPointer = $state(0);
  const guidanceOffset = $derived(Math.max(guidanceRest, guidanceUnderPointer));
  const pageBottom = $derived.by(() => {
    if (isPageBetweenBars) {
      return `calc(var(--spacing-reader-toolbar-bottom) + var(--spacing-lg) + ${String(footerHeight)}px)`;
    }
    return showsModeBar
      ? `calc(var(--spacing-reader-bar-bottom) + ${String(guideHeight + guidanceOffset)}px)`
      : undefined;
  });
  /** Keeps the guided bar from dropping away from a pointer resting on it, which would lose a press already begun. */
  const staysUnderPointer: Attachment<HTMLElement> = (bar) => {
    const letGo = () => {
      guidanceUnderPointer = 0;
    };
    const stopEntering = on(bar, "pointerenter", () => {
      guidanceUnderPointer = guidanceOffset;
    });
    const stopLeaving = on(bar, "pointerleave", letGo);
    return () => {
      stopEntering();
      stopLeaving();
      letGo();
    };
  };
  const modePath = $derived(
    showsGuidance ? book.pages[turner.shown]?.path : undefined,
  );
  const canFramePage = $derived(
    (!isPagePanning || (isFramePinched && zoom <= 1)) &&
      !isSliderHeld &&
      look.fit === "screen" &&
      crop === "whole" &&
      cropped?.crop === "whole",
  );
  const guidedPath = $derived(
    pageMode === "guided" && !isTwoUp && canFramePage && rotation === 0
      ? modePath
      : undefined,
  );
  const splitPath = $derived(
    pageMode === "split" && spread.length === 1 && canFramePage
      ? modePath
      : undefined,
  );
  const guidedLayout = $derived(
    panelReply !== undefined &&
      panelReply.request.path === guidedPath &&
      panelReply.request.direction === reading.direction
      ? panelReply.panels
      : undefined,
  );
  const guidedImage = $derived(
    guidedPath === undefined ? undefined : paged?.imageState(guidedPath),
  );
  let retryPanels: (() => void) | undefined = $state.raw();
  $effect(() => {
    if (guidedImage !== undefined && retryPanels !== undefined) {
      const retry = retryPanels;
      retryPanels = undefined;
      retry();
    }
  });
  const guidedPanel = $derived.by(() => {
    const rect = guidedLayout?.panels[partIndex];
    return !isHeldByFingers &&
      guidedPath !== undefined &&
      guidedLayout !== undefined &&
      rect !== undefined &&
      guidedImage !== undefined &&
      guidedImage !== "failed" &&
      guidedImage.width === guidedLayout.size.width &&
      guidedImage.height === guidedLayout.size.height
      ? { size: guidedLayout.size, rect }
      : undefined;
  });
  const splitImage = $derived(
    splitPath === undefined ? undefined : paged?.imageState(splitPath),
  );
  const splitPanel = $derived(
    splitImage === undefined || splitImage === "failed"
      ? undefined
      : splitHalf(
          turnedPageSize(splitImage, rotation),
          partIndex,
          reading.direction,
        ),
  );
  const isWaitingForSplitImage = $derived(
    splitPath !== undefined && splitImage === undefined,
  );
  const keepsArtworkStill = $derived(
    showsGuidance &&
      (pageMode === "guided" ||
        splitPanel !== undefined ||
        isWaitingForSplitImage),
  );
  const partCount = $derived(
    splitPanel !== undefined || isWaitingForSplitImage
      ? 2
      : guidedPanel === undefined
        ? 0
        : (guidedLayout?.panels.length ?? 0),
  );

  function turnLabel(turn: PageTurn): string {
    const target = partIndex + TURN_STEPS[turn];
    if (target >= 0 && target < partCount) {
      if (pageMode === "split") {
        return turn === "previous"
          ? m.reader_previous_half()
          : m.reader_next_half();
      }
      return turn === "previous"
        ? m.reader_previous_panel()
        : m.reader_next_panel();
    }
    return TURN_LABELS[turn]();
  }

  const modeStatus = $derived(
    pageMode === "split"
      ? splitPanel !== undefined
        ? m.reader_half_of({
            half: partNumber.format(partIndex + 1),
            count: partNumber.format(partCount),
          })
        : isWaitingForSplitImage
          ? m.reader_page_loading({ page: pageNumber })
          : m.reader_split_unavailable()
      : partCount > 0
        ? m.reader_panel_of({ panel: partIndex + 1, count: partCount })
        : guidedPath !== undefined &&
            guidedImage !== "failed" &&
            (panelReply === undefined ||
              (guidedLayout !== undefined && guidedImage === undefined))
          ? m.reader_panels_loading()
          : m.reader_panels_unavailable(),
  );

  const partsOpened = $derived({
    path: pageMode === "split" ? modePath : guidedPath,
    isSplit: pageMode === "split",
    direction: reading.direction,
    jump: modeJump,
  });
  let enteredPart = 0;

  /** Settles which part a page opens on before that page is drawn, so it is never painted on the part the last one was left on. */
  $effect.pre(() => {
    const { path, isSplit } = partsOpened;
    untrack(() => {
      enteredPart = modeEntry?.path === path ? (modeEntry?.part ?? 0) : 0;
      modeEntry = undefined;
      partIndex = isSplit ? Math.min(enteredPart, 1) : 0;
    });
  });

  $effect(() => {
    const { direction, jump } = partsOpened;
    const path = guidedPath;
    const entryPart = enteredPart;
    panelReply = undefined;
    retryPanels = undefined;
    if (path === undefined) {
      return;
    }
    const request = { path, direction };
    let isCurrent = true;
    const stillWanted = () =>
      isCurrent &&
      path === guidedPath &&
      direction === reading.direction &&
      jump === modeJump;
    function ask(image: "pending" | "settled"): void {
      void commands.pagePanels(request).then(
        (result) => {
          if (!stillWanted()) {
            return;
          }
          if (
            image === "pending" &&
            result.status === "ok" &&
            result.data === null
          ) {
            retryPanels = () => {
              if (stillWanted()) {
                ask("settled");
              }
            };
            return;
          }
          const panels = detectedPanels(
            result.status === "ok" ? result.data : null,
          );
          partIndex =
            panels === undefined
              ? 0
              : Math.min(entryPart, panels.panels.length - 1);
          panelReply = { request, panels };
        },
        () => {
          if (stillWanted()) {
            panelReply = { request, panels: undefined };
          }
        },
      );
    }
    ask(untrack(() => (guidedImage === undefined ? "pending" : "settled")));
    return () => {
      isCurrent = false;
    };
  });

  /** The open settings can hide the guidance and bring it back, which must not move its way back above theirs. */
  const guidanceTakesBack = $derived(
    isSettingsOpen ? areSettingsOverGuidance : showsGuidance,
  );

  $effect(() =>
    guidanceTakesBack ? takeBackWithinScreen(fullPage) : undefined,
  );

  endsOnBack(() => guidanceTakesBack, fullPage);

  async function choosePageMode(
    mode: Exclude<PageMode, "full">,
  ): Promise<void> {
    guided = mode === "guided";
    splitSpread = mode === "split";
    await tick();
    guideExit?.focus({ preventScroll: true });
    controls.hide();
  }

  /** The tap guide's words are about whole pages, so once a book was read in panels or halves the guide stays away until a book next opens. */
  let isGuideLeftForLater = $state(false);

  function fullPage(): void {
    isGuideLeftForLater = true;
    guided = false;
    splitSpread = false;
    areSettingsOverGuidance = false;
    heading?.focus({ preventScroll: true });
  }

  const isStripFoundDue = $derived(
    !isTryingPreset &&
      reading.isStripDetected &&
      !isStripFoundSeen &&
      !isOffPages,
  );
  const hidesControlsUnderStripFound = $derived(
    isStripFoundDue && phoneOf(platform, chrome.width) === "android",
  );
  if (
    untrack(() => isGuideDue || isPagedInto || hidesControlsUnderStripFound)
  ) {
    controls.hide();
  }
  const previousOpensOn = $derived(book.previous?.pageCount ?? undefined);
  const nextOpensOn = $derived(
    book.next === null ? undefined : pageOpenedOn(book.next),
  );
  const previousLoading = $derived(
    loadingLabel(previousOpensOn, named.previous),
  );
  const nextLoading = $derived(loadingLabel(nextOpensOn, named.next));
  const leavingLabel = $derived.by(() => {
    switch (leaving) {
      case "previous":
        return previousLoading;
      case "next":
        return nextLoading;
      case undefined:
        return undefined;
    }
  });
  let isNextBookOpening = $state(false);
  const headingTitle = $derived.by(() => {
    const opening = leaving ?? (isNextBookOpening ? "next" : undefined);
    return opening === undefined
      ? named.title
      : (named[opening]?.title ?? named.title);
  });
  const isUpNextCurrent = $derived(
    turner.isPastEnd && leaving === undefined && !isStripShown,
  );
  const showsUpNextScreen = $derived(
    isStripShown ? turner.isPastEnd : isUpNextCurrent && !skipsUpNext,
  );
  const showsReaderGuide = $derived(
    !isTryingPreset &&
      !isStripFoundDue &&
      isGuideDue &&
      !showsGuidance &&
      !isGuideLeftForLater &&
      !isOffPages &&
      !isOverlayOpen,
  );
  const showsStripGuide = $derived(showsReaderGuide && isStrip);

  $effect(() => {
    if (showsReaderGuide) {
      untrack(() => {
        controls.hide();
      });
    }
  });

  function closeReaderGuide(): void {
    seenOnce(guideKey).see();
    guidesSeenNow.add(guideKey);
    hints.disarmReplay();
  }

  const statusBarOverOverlay = $derived(
    platform === "android" && (showsReaderGuide || areShortcutsOpen),
  );
  const headerSpansStatusBar = $derived(platform === "android" && chrome.spans);
  const statusBarOverControls = $derived(
    headerSpansStatusBar && showsBars && !isOffPages && !statusBarOverOverlay,
  );
  const statusBarOverPage = $derived(
    platform === "android" &&
      !statusBarOverOverlay &&
      !statusBarOverControls &&
      !showsUpNextScreen,
  );
  const statusBarTheme = $derived(
    statusBarOverPage
      ? SURFACE_THEMES[look.background]
      : look.controls === "dark"
        ? "dark"
        : theme.resolved,
  );

  $effect(() => {
    if (platform === "android") {
      bookPresence.androidStatusBarTheme = statusBarTheme;
    }
  });

  $effect(() => {
    bookPresence.ground = look.background;
  });

  $effect(() => {
    bookPresence.controlsTheme = look.controls === "dark" ? "dark" : undefined;
    return () => {
      bookPresence.controlsTheme = undefined;
    };
  });

  const countLook = $derived(
    restingCountLook(platform, chrome.width, isStripShown ? "strip" : "pages"),
  );
  const isNoteOverCount = $derived(
    countLook.hidesUnderNote && (isStripFoundDue || showsReaderGuide),
  );
  /** Whether the low page over a turned Android phone's settings is one that couldn't be shown, whose words and buttons its number would cover. */
  const isProblemOverSheet = $derived.by(() => {
    const path = book.pages[turner.shown]?.path;
    return (
      sheetHeight > 0 &&
      platform === "android" &&
      chrome.isOnPhoneOnItsSide &&
      path !== undefined &&
      paged?.imageState(path) === "failed"
    );
  });
  const restingCount = $derived.by(() => {
    if (showsGuidance || isNoteOverCount || isProblemOverSheet) {
      return undefined;
    }
    switch (leaving) {
      case "previous":
        return countOn(previousOpensOn, book.previous);
      case "next":
        return countOn(nextOpensOn, book.next);
      case undefined:
        return turner.isPastEnd ? undefined : spreadPosition(spread, pageCount);
    }
  });
  const edgeBefore: EdgePage[] = $derived.by(() => {
    if (screenLeft !== undefined) {
      return [{ at: PREVIOUS_BOOK_AT, page: screenTurnedFrom }];
    }
    return previousHref === undefined
      ? []
      : [{ at: PREVIOUS_BOOK_AT, page: previousBookLoading }];
  });
  const edges: EdgePage[] = $derived([
    ...edgeBefore,
    ...(skipsUpNext ? [] : [{ at: upNextAt, page: upNextPage }]),
    ...(nextHref === undefined
      ? []
      : [
          {
            at: nextBookAt,
            page: nextBookLoading,
            isAboutToArrive: isNextBookReady,
          },
        ]),
  ]);

  function pageOpenedOn(neighbour: SeriesNeighbour): number | undefined {
    const { reading } = neighbour;
    switch (reading.state) {
      case "notStarted":
        return 1;
      case "started":
        return reading.page ?? undefined;
      case "read":
        return undefined;
    }
  }

  function loadingLabel(
    page: number | undefined,
    neighbour: SeriesNeighbour | null,
  ): string {
    return page === undefined
      ? (neighbour?.title ?? "")
      : m.reader_page_loading({ page });
  }

  function countOn(
    page: number | undefined,
    neighbour: SeriesNeighbour | null,
  ): string | undefined {
    const count = neighbour?.pageCount ?? null;
    return page === undefined || count === null
      ? undefined
      : m.reader_position({ page, count });
  }
  let announced = $state(
    untrack(() => (saysWhereABookOpened(platform) ? pageLine : "")),
  );

  const manualReadMarks = new SvelteSet<
    Parameters<typeof offerLibraryUndo>[2]
  >();
  let manualMarking = Promise.resolve(true);

  function markRead(): void {
    const placed = writeManualRead().then(
      () => true,
      (error: unknown) => {
        reportFailure(error);
        return false;
      },
    );
    manualMarking = Promise.all([manualMarking, placed]).then(
      ([earlier, latest]) => earlier && latest,
    );
  }

  async function writeManualRead(): Promise<void> {
    const marked = await readingReportsFor(document).send(() =>
      commands.markBooksUndoable([book.id], "read"),
    );
    if (marked.status === "error") {
      noticeFailureOf(notices, marked.error, m.reader_mark_failed(), MAY_LAPSE);
      return;
    }
    if (marked.data !== null) {
      const mark = marked.data;
      manualReadMarks.add(mark);
      offerLibraryUndo(notices, m.reader_marked_read(), mark, () => {
        manualReadMarks.delete(mark);
      });
    }
  }

  function openJump(isOpen: boolean): void {
    if (isOpen) {
      if (!book.isInLibrary) {
        return;
      }
      openSettings(false);
    }
    isJumpOpen = isOpen;
    holdControls(isOpen);
  }

  function openSettings(isOpen: boolean): void {
    if (isOpen) {
      isJumpOpen = false;
    } else {
      settings.cancelPageFilter();
      leavePreset({ settings, reading });
    }
    const closingSheet =
      !isOpen &&
      isSettingsOpen &&
      chrome.isOnPhone &&
      (chrome.usesSettingsDrawer || chrome.hasFullHeightSidePanel);
    if (isOpen && !isSettingsOpen) {
      areSettingsOverGuidance = showsGuidance;
    }
    isSettingsOpen = isOpen;
    holdControls(isOpen);
    if (closingSheet) {
      controls.hide();
    }
  }

  function keepsFocusInBook(): () => void {
    return () => {
      if (chrome.isOnAndroidTablet && isFocusLost()) {
        focusShownHeading();
      }
    };
  }

  function focusShownHeading(): void {
    if (showsUpNextScreen) {
      upNextScreen?.focusHeading();
    } else {
      heading?.focus({ preventScroll: true });
    }
  }

  function openShortcuts(isOpen: boolean): void {
    areShortcutsOpen = isOpen;
    holdControls(isOpen);
  }

  function holdControls(isOpen: boolean): void {
    if (isOpen || isOverlayOpen || isPanelExportOpen) {
      controls.hold();
    } else {
      controls.release();
    }
  }

  function isSliderFocused(): boolean {
    const focused = document.activeElement;
    return focused instanceof HTMLInputElement && focused.type === "range";
  }

  $effect(() => {
    const line = leavingLabel ?? pageLine;
    const waiting = setTimeout(() => {
      if (!isSliderFocused()) {
        announced = line;
      }
    }, ANNOUNCE_DELAY_MS);
    return () => {
      clearTimeout(waiting);
    };
  });

  function startAutoScroll(): void {
    autoScroll = "running";
    controls.hide();
    heading?.focus();
  }

  function toggleAutoScroll(): void {
    autoScroll = autoScroll === "running" ? "paused" : "running";
  }

  function pauseIfRunning(): boolean {
    const wasRunning = autoScroll === "running";
    if (wasRunning) {
      autoScroll = "paused";
    }
    return wasRunning;
  }

  function openSpeed(event: MouseEvent): void {
    resumesAfterSpeed = pauseIfRunning();
    isSpeedTapped = isPointerClick(event);
    isSpeedOpen = true;
  }

  function closeSpeed(): void {
    isSpeedOpen = false;
    if (resumesAfterSpeed && autoScroll === "paused") {
      autoScroll = "running";
    }
    resumesAfterSpeed = false;
  }

  function returnFocusFromSpeed(): void {
    if (isSpeedTapped) {
      heading?.focus();
      return;
    }
    autoScrollBar?.focusReadout();
  }

  function stopAutoScroll(): void {
    autoScroll = "off";
    heading?.focus();
  }

  $effect(() => {
    if (!isStrip && !isTryingPreset) {
      autoScroll = "off";
    }
  });

  function reachStripEnd(): void {
    if (look.pausesAtEnd) {
      strip?.scrubTo(1);
      autoScroll = "paused";
      return;
    }
    autoScroll = "off";
    act("next");
  }

  function pauseOnTouch(): void {
    isTouchPausing = pauseIfRunning();
  }

  function onStripTouchStart(event: TouchEvent): void {
    if (showsStripGuide) {
      return;
    }
    stripEndSwipe.started(
      event,
      !isPagePanning && strip?.isAtItsEnd() === true,
    );
  }

  function onStripTouchEnd(event: TouchEvent): void {
    if (showsStripGuide) {
      closeStripGuideOnLift(event);
      return;
    }
    if (
      stripEndSwipe.ended(event) &&
      !isPagePanning &&
      strip?.isAtItsEnd() === true
    ) {
      act("next");
    }
  }

  /** Holds back the click a touch ends in, which would press the zone once the guide is gone. */
  function closeStripGuideOnLift(event: TouchEvent): void {
    if (event.touches.length === 0) {
      event.preventDefault();
      closeReaderGuide();
    }
  }

  function closeStripGuideOnClick(event: MouseEvent): void {
    if (showsStripGuide && isPointerClick(event)) {
      event.stopPropagation();
      closeReaderGuide();
    }
  }

  function onStripZone(event: MouseEvent, zone: ReaderAction): void {
    const isTouchThatPaused = isTouchPausing && isPointerClick(event);
    isTouchPausing = false;
    if (isTouchThatPaused) {
      return;
    }
    if (autoScroll === "running") {
      autoScroll = "paused";
      return;
    }
    if (hasBarsOffTheGlass && isPointerClick(event) && tappedWith !== "mouse") {
      onWaitedTap(
        event,
        zone === "toggleControls" ? toggleOnWaitingTap : dropWaitingTap,
      );
      return;
    }
    onZone(event, zone);
  }

  $effect(() => {
    if (autoScroll !== "running") {
      return;
    }
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now: number) {
      const elapsed = now - last;
      last = now;
      const pixels = pixelsScrolled(elapsed, scrollSpeed, {
        page: strip?.shownPageHeight() ?? 0,
        screen: strip?.shownScreenHeight() ?? 0,
      });
      if (strip?.scrollByPixels(pixels) === false) {
        reachStripEnd();
        return;
      }
      frame = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  });

  function act(
    action: ReaderAction,
    press: KeyPress = "pressed",
    around?: { x: number; y: number },
  ): void {
    if (isPanelExportOpen) {
      return;
    }
    if (
      (isHandingOff || isTryingPreset) &&
      action !== "back" &&
      action !== "leave"
    ) {
      return;
    }
    if (press === "pressed") {
      isHoldFromAnotherBook = false;
    }
    switch (action) {
      case "toggleAutoScroll":
        toggleAutoScroll();
        return;
      case "next":
        turnUnlessHeldPast(1, press);
        return;
      case "previous":
        turnUnlessHeldPast(-1, press);
        return;
      case "first":
        turnTo(0);
        return;
      case "last":
        turnTo(pageCount - 1);
        return;
      case "toggleControls":
        if (hasBarsOffTheGlass) {
          fitPinch();
          controls.show();
          return;
        }
        controls.toggle();
        return;
      case "fullScreen":
        void toggleFullScreen();
        return;
      case "zoomIn":
        zoomAround(around, zoom * ZOOM_STEP);
        return;
      case "zoomOut":
        zoomAround(around, zoom / ZOOM_STEP);
        return;
      case "zoomFit":
        zoomAround(around, 1);
        return;
      case "back":
        void leaveReader();
        return;
      case "jump":
        panelTakesFocus = true;
        openJump(!isJumpOpen);
        return;
      case "shortcuts":
        openShortcuts(!areShortcutsOpen);
        return;
      case "leave":
        if (!closeOpenPanel() && !(showsGuidance && isBackTakenByScreen())) {
          void leaveFullScreenOrBook();
        }
        return;
    }
  }

  function closeOpenPanel(): boolean {
    if (isPageJumpOpen) {
      closePageJump();
    } else if (isJumpOpen) {
      openJump(false);
    } else if (areShortcutsOpen) {
      openShortcuts(false);
    } else if (isSettingsOpen) {
      openSettings(false);
    } else {
      return false;
    }
    return true;
  }

  $effect(() => {
    if (!isOverlayOpen) {
      return;
    }
    return takeBackWithinScreen(closeOpenPanel);
  });

  function turnUnlessHeldPast(step: number, press: KeyPress): void {
    const isHeldPastTheBook =
      isHoldFromAnotherBook ||
      leaving !== undefined ||
      (step > 0 && turner.isPastEnd) ||
      (step < 0 && isOnFirstSpread() && (partCount === 0 || partIndex === 0));
    if (press === "held" && isHeldPastTheBook) {
      return;
    }
    turnBy(step);
  }

  function isOnFirstSpread(): boolean {
    return !isStrip && !turner.isPastEnd && spreadIndex === 0;
  }

  function turnBy(step: number): void {
    if (showsGuidance && controls.isHeld) {
      return;
    }
    dropWaitingTap();
    if (isWaitingForSplitImage && (step > 0 || partIndex > 0)) {
      slide = 0;
      return;
    }
    const part = partIndex + step;
    if (part >= 0 && part < partCount) {
      slide = 0;
      partIndex = part;
      return;
    }
    if (isStrip && !turner.isPastEnd) {
      scrollBy(step);
      return;
    }
    if (leaving !== undefined) {
      turnWhileLeaving(step);
      return;
    }
    if (step > 0 && turner.isPastEnd) {
      if (isStrip || nextHref === undefined) {
        startNextBook();
      } else {
        leaveFor("next");
      }
      return;
    }
    const target = spreads[spreadIndex + step];
    const entered = turner.isPastEnd ? turner.shown : target?.[0];
    modeEntry =
      pageMode !== "full" && step < 0 && entered !== undefined
        ? lastPartOf(entered)
        : undefined;
    if (target === undefined && !turner.isPastEnd && !isStrip) {
      if (step < 0 && previousHref !== undefined) {
        leaveFor("previous");
        return;
      }
      if (step > 0 && skipsUpNext) {
        leaveFor("next");
        return;
      }
    }
    const canSlide = !keepsArtworkStill;
    const from = { shown: turner.shown, isPastEnd: turner.isPastEnd };
    if (turner.isPastEnd) {
      turner.turn(step);
    } else if (target !== undefined) {
      turner.goTo(target[0] ?? turner.shown);
    } else if (step > 0) {
      turnPastEnd();
    }
    zoom = 1;
    if (turner.shown !== from.shown || turner.isPastEnd !== from.isPastEnd) {
      isSettling = canSlide && slidesPages();
    }
    controls.hide();
    hasShownUpNext ||= turner.isPastEnd;
  }

  function leaveFor(way: "previous" | "next"): void {
    leaving = way;
    leftAt = performance.now();
    zoom = 1;
    controls.hide();
    isSettling = slidesPages();
    if (!isSettling || (way === "next" && isNextBookReady)) {
      openBookLeftFor();
    }
  }

  /** Building the next book's reader holds the screen still, so a turn that has held long enough is seen to move first. */
  export async function letTurnStart(): Promise<void> {
    const hasHeldLongEnough =
      performance.now() - leftAt >= LONGEST_TURN_WAIT_MS;
    if (hasHeldLongEnough && isSettling && !document.hidden) {
      await paged?.startHeldTurn();
    }
  }

  /** Hands the turn into the next book over to that book's own reader, unless it has already landed or this book is itself still sliding in, as only one screen left is drawn. */
  export function catchTurn(): CaughtTurn | undefined {
    const turned = paged?.screenBeingLeft();
    if (
      paged === undefined ||
      turned === undefined ||
      screenLeft !== undefined ||
      leaving !== "next" ||
      !isSettling
    ) {
      return undefined;
    }
    const shift = paged.shiftInFlight();
    return shift === 0
      ? undefined
      : caughtTurn(turned, {
          slide: paged.slideUnderWay(),
          shift,
          isReversed,
        });
  }

  /** The screen left is drawn beside the first page for a frame before both move on. */
  async function carryTurnOn(): Promise<void> {
    if (screenLeft === undefined) {
      return;
    }
    await tick();
    isSettling = !isStrip && slidesPages();
    slide = 0;
    if (!isSettling) {
      endCarriedTurn();
    }
  }

  function endCarriedTurn(): void {
    screenLeft = undefined;
    slideCarriedOn = undefined;
  }

  onMount(() => {
    void carryTurnOn();
    return screenshotMode.onMaskChanged(() => {
      screenLeft = undefined;
    });
  });

  function turnWhileLeaving(step: number): void {
    const isTurnBack = leaving === "next" ? step < 0 : step > 0;
    if (hasLeft || !isTurnBack) {
      return;
    }
    if (leaving === "next" && splitSpread && !turner.isPastEnd) {
      modeEntry = lastPartOf(turner.shown);
    }
    leaving = undefined;
    isSettling = slidesPages();
  }

  function openBookLeftFor(): void {
    if (hasLeft || leaving === undefined) {
      return;
    }
    hasLeft = true;
    if (leaving === "previous") {
      if (previousHref !== undefined) {
        void moveWithinReader(previousHref, {
          readerOpensAtEnd: true,
          readerPagedInto: true,
        });
      }
      return;
    }
    if (turner.isPastEnd) {
      startNextBook();
    } else {
      report.turnedPastEnd(pageCount - 1);
      goStraightOn();
    }
  }

  function scrollBy(step: number): void {
    controls.hide();
    if (strip?.scrollByScreen(step) !== false || step < 0) {
      return;
    }
    turnPastEnd();
    if (skipUpNext.isOn) {
      goStraightOn();
    }
  }

  function turnPastEnd(): void {
    const lastPage = pageCount - 1;
    turner.goTo(lastPage);
    turner.turn(1);
    report.turnedPastEnd(lastPage);
  }

  function startNextBook(): void {
    isNextBookOpening = true;
    void (nextHref === undefined
      ? goto(seriesHref).catch(reportFailure)
      : moveWithinReader(nextHref, { readerPagedInto: true }));
  }

  function goStraightOn(): void {
    if (named.next === null) {
      return;
    }
    const previous = resolve("/read/[book]", { book: book.id });
    const readerOpensAtEnd = lockedProgress === undefined;
    startNextBook();
    if (chrome.isOnPhone) {
      return;
    }
    notices.offerUndo({
      title: m.reader_now_reading({ title: named.next.title }),
      undo: () => {
        void moveWithinReader(previous, { readerOpensAtEnd });
      },
    });
  }

  const bookmarkView = $derived({ spread, page: turner.shown, isOffPages });
  let settledBookmark = $state.raw<typeof bookmarkView>();

  function captureBookmarkSettlement(): () => void {
    const view = bookmarkView;
    const wasBookmarked = view.spread.some(
      (page) => bookmarks?.has(page) === true,
    );
    return () => {
      if (view !== bookmarkView || isOffPages) {
        return;
      }
      if (
        !wasBookmarked &&
        isBookmarked &&
        showsBars &&
        animations.moves("reader")
      ) {
        settledBookmark = view;
      } else if (!isBookmarked) {
        settledBookmark = undefined;
      }
    };
  }

  function toggleBookmark(): void {
    if (bookmarkSession === null || isOffPages) {
      return;
    }
    const isOn = !isBookmarked;
    const pages = spread.filter(
      (page) => bookmarkSession.pages.has(page) !== isOn,
    );
    bookmarkSession.change(
      { pages, isOn },
      isOn && chrome.isOnPhone ? "quiet" : "undo",
    );
  }

  function zoomTo(scale: number): void {
    dropWaitingTap();
    zoom = withinLimits(scale, ZOOM_LIMITS);
    zoomFromFingers = undefined;
    controls.hide();
  }

  /** Zooms at once around a point of the window, or around its middle when none is named. */
  function zoomAround(
    point: { x: number; y: number } | undefined,
    scale: number,
  ): void {
    if (withinLimits(scale, ZOOM_LIMITS) !== zoom) {
      paged?.holdStillAt(point, showsGuidance);
    }
    zoomTo(scale);
  }

  /** Takes Ctrl and the wheel as zoom, which the webview would otherwise give to its own zoom. */
  const zoomsOnWheel: Attachment<HTMLElement> = (element) =>
    on(
      element,
      "wheel",
      (event: WheelEvent) => {
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          act(event.deltaY < 0 ? "zoomIn" : "zoomOut", "pressed", {
            x: event.clientX,
            y: event.clientY,
          });
        }
      },
      { passive: false },
    );

  function turnTo(index: number): void {
    if (showsGuidance && controls.isHeld) {
      return;
    }
    jumpTo(index);
    zoom = 1;
    controls.hide();
  }

  function jumpTo(index: number): void {
    if (hasLeft) {
      return;
    }
    if (pageMode !== "full") {
      modeEntry = undefined;
      partIndex = 0;
      panelReply = undefined;
      modeJump++;
    }
    dropWaitingTap();
    isSettling = false;
    endCarriedTurn();
    leaving = undefined;
    soughtPage = index;
    turner.goTo(index);
  }

  $effect(() => {
    const isReadOn = turner.isPastEnd || turner.shown !== soughtPage;
    const isBack =
      returnPage !== undefined &&
      (isStrip ? [turner.shown] : spread).includes(returnPage);
    if (chrome.isOnAndroidTablet && (isReadOn || isBack)) {
      returnPage = undefined;
    }
  });

  function thumbnailOf(index: number): string | undefined {
    const page = book.pages[index];
    return page === undefined || blanksPages
      ? undefined
      : omniUrl(page.thumbnail);
  }

  function toggleProgressLock(isLocked: boolean): void {
    if (isLocked) {
      if (lockedProgress === undefined) {
        lockedProgress = {
          shown: turner.shown,
          isOnSecondHalf: pageMode === "split" && partIndex === 1,
          stripPlace: strip?.place(),
        };
        report.lockAt(turner.shown, pageReached);
      }
      return;
    }
    unlockProgress();
  }

  function unlockProgress(): void {
    const anchor = lockedProgress;
    if (anchor === undefined) {
      return;
    }
    pauseIfRunning();
    zoom = 1;
    returnPage = undefined;
    if (isStrip && anchor.stripPlace !== undefined) {
      strip?.restoreProgress(anchor.stripPlace, anchor.shown);
    } else {
      strip?.seekToPage(anchor.shown);
    }
    jumpTo(anchor.shown);
    if (pageMode === "split" && anchor.isOnSecondHalf) {
      modeEntry = lastPartOf(anchor.shown);
    }
    report.unlockAt(turner.shown);
    lockedProgress = undefined;
  }

  function openPageJump(): void {
    pauseIfRunning();
    isPageJumpOpen = true;
    holdControls(true);
  }

  function closePageJump(): void {
    isPageJumpOpen = false;
    holdControls(false);
  }

  function seekPage(index: number): void {
    pauseIfRunning();
    zoom = 1;
    strip?.seekToPage(index);
    jumpTo(index);
  }

  function jumpByNumber(index: number): void {
    if (index !== turner.shown) {
      returnPage ??= turner.shown;
    }
    if (index !== turner.shown || pageMode !== "full") {
      seekPage(index);
    }
    closePageJump();
  }

  function returnFromJump(): void {
    if (returnPage === undefined) {
      return;
    }
    seekPage(returnPage);
    returnPage = undefined;
    controls.show();
    heading?.focus({ preventScroll: true });
  }

  /** Shows the controls for a focused control, holding them up only while it was focused from the keyboard, and never for the heading focused as the book opens. */
  function onControlFocus(event: FocusEvent): void {
    const { target } = event;
    if (!(target instanceof HTMLElement) || target.tabIndex < 0) {
      return;
    }
    if (target.matches(":focus-visible")) {
      controls.focused();
    } else {
      controls.show();
    }
  }

  async function toggleFullScreen(): Promise<void> {
    const changed = await commands.changeFullScreen("toggle");
    if (changed.status === "ok" && !changed.data) {
      notices.show({
        tone: "plain",
        icon: Maximize,
        title: m.reader_full_screen(),
        body: m.reader_full_screen_leave(),
      });
    }
  }

  let openingNotice: Notice | undefined;
  function withdrawOpeningNotice(): void {
    if (openingNotice !== undefined) {
      notices.withdraw(openingNotice);
    }
  }
  onDestroy(withdrawOpeningNotice);

  /** An iPhone on its side has no room for the notice beside an open menu or sheet. */
  function makeRoomOnItsSide(): void {
    if (
      platform === "ios" &&
      isPhoneOnItsSide("ios") &&
      (isMenuOpen() || isModalOpen())
    ) {
      untrack(withdrawOpeningNotice);
    }
  }
  $effect(makeRoomOnItsSide);

  /** Shows a notice that is only true while this book is open, and takes it down once the book is left. */
  function sayOfThisBook(notice: Notice): void {
    notices.show(notice);
    openingNotice = notice;
  }

  function sayWhereItOpened(): void {
    if (opensAtEnd || !saysWhereABookOpened(platform)) {
      return;
    }
    if (book.startPage === 0) {
      if (hasJumped) {
        sayOfThisBook({
          tone: "plain",
          icon: BookOpen,
          title: m.reader_starting({ title: named.title }),
          ...(look.showsPageCount
            ? { body: m.reader_page_of({ page: 1, count: pageCount }) }
            : {}),
        });
      }
      return;
    }
    if (!hints.showsResumeNotice(chrome.isOnPhone)) {
      return;
    }
    sayOfThisBook({
      tone: "plain",
      icon: BookOpen,
      title: look.showsPageCount
        ? m.reader_back_on_page({ page: book.startPage + 1, count: pageCount })
        : m.reader_resuming({ title: named.title }),
      ...(hasJumped && look.showsPageCount ? { body: named.title } : {}),
      action: {
        label: m.reader_start_over(),
        run: () => {
          act("first");
        },
      },
    });
  }

  function sayDirectionFound(): void {
    const noticed = seenOnce(directionFoundKey(seriesKey));
    if (
      chrome.isOnPhone ||
      noticed.isSeen ||
      !reading.isDetected ||
      reading.direction !== "rightToLeft"
    ) {
      return;
    }
    noticed.see();
    notices.show({
      tone: "plain",
      icon: Languages,
      title: m.reader_reading_right_to_left(),
      body: m.reader_found_in_details(),
      action: {
        label: m.reader_change(),
        run: () => {
          openSettings(true);
        },
      },
    });
  }

  async function leaveFullScreenOrBook(): Promise<void> {
    const left = await commands.changeFullScreen("leave");
    if (left.status === "ok" && left.data) {
      return;
    }
    await leaveReader();
  }

  function isAtRevealEdge(event: PointerEvent): boolean {
    return (
      event.clientY < REVEAL_EDGE_PX ||
      event.clientY > window.innerHeight - REVEAL_EDGE_PX
    );
  }

  let lastPointer = { x: Number.NaN, y: Number.NaN };
  let waitingTap: ReturnType<typeof setTimeout> | undefined;
  let tappedWith = "";
  let applyMouseZoomPoint: (() => void) | undefined;
  /** Presses whose click is still due, newest first, since a busy page can get many presses before the first one's click. */
  let presses: readonly ReaderPress[] = [];
  let zoomLanding: "expected" | "moving" | undefined = $state();
  let zoomsLanded = 0;
  let zoomExpectation: ReturnType<typeof setTimeout> | undefined;
  let fingerPan: FingerPan | undefined;
  const fingerSpeed = new FingerSpeed();
  const glide = new PageGlide();
  let glideStopper: number | undefined;
  let isUntouchedSincePagedInto = untrack(() => isPagedInto);
  let isSecondTapOfTheTurnIn = false;
  let isSwipingAcross = false;

  /** WebKit sends a pointermove whenever the page scrolls under a pointer that hasn't moved, so only a change of position counts. */
  function hasPointerMoved(event: PointerEvent): boolean {
    const moved =
      event.clientX !== lastPointer.x || event.clientY !== lastPointer.y;
    lastPointer = { x: event.clientX, y: event.clientY };
    return moved;
  }

  /** Leaves no tapped zone focused, so Space goes on turning pages rather than pressing the zone tapped last. */
  function onZone(event: MouseEvent, zone: ReaderAction): void {
    if (
      isZoomedByFingers &&
      isPointerClick(event) &&
      tappedWith !== "mouse" &&
      zone !== "toggleControls"
    ) {
      onWaitedTap(event, dropWaitingTap);
      return;
    }
    if (isPointerClick(event)) {
      presses = pressesDueAfter(event);
      if (event.currentTarget instanceof HTMLElement) {
        event.currentTarget.blur();
      }
    }
    const action = zoneAction(zone, viewportScale);
    const wasSecondTapOfTheTurnIn = isSecondTapOfTheTurnIn;
    isSecondTapOfTheTurnIn = false;
    if (
      !swipe.isClickASwipe(pointerIdOf(event)) &&
      !wasSecondTapOfTheTurnIn &&
      action !== undefined
    ) {
      act(action);
    }
  }

  function onMiddleTap(event: MouseEvent): void {
    if (tappedWith === "mouse" && event.detail === 1) {
      applyMouseZoomPoint = showsGuidance
        ? paged?.captureZoomPoint({ x: event.clientX, y: event.clientY })
        : undefined;
    }
    if (!isPointerClick(event) || tappedWith === "mouse") {
      onZone(event, "toggleControls");
      return;
    }
    onWaitedTap(event, toggleOnWaitingTap);
  }

  /** Holds a tap back until no second one can make it a double tap. */
  function onWaitedTap(event: MouseEvent, onSingle: () => void): void {
    if (event.currentTarget instanceof HTMLElement) {
      event.currentTarget.blur();
    }
    const press = pressOf(event);
    const isZoomTap =
      press !== undefined &&
      (press.isSecondTap || (press.isInWindow && waitingTap !== undefined));
    const isNamed = pointerIdOf(event) !== undefined;
    presses = isZoomTap && !isNamed ? [] : pressesDueAfter(event);
    dropWaitingTap();
    if (swipe.isClickASwipe(pointerIdOf(event))) {
      return;
    }
    if (isZoomTap) {
      zoomOnDoubleTap(event);
      return;
    }
    const second = presses.findLast((due) => due.isInWindow);
    if (second === undefined) {
      if (zoomLanding === "expected") {
        endZoomLanding();
      }
    } else if (isNamed && press !== undefined) {
      presses = presses.map((due) =>
        due === second ? { ...due, isSecondTap: true } : due,
      );
      return;
    }
    waitForTouch(
      Math.max(tapWindow.leftAfter(performance.now()), WAITING_TOUCH_MS),
      onSingle,
      (timer) => {
        waitingTap = timer;
      },
    );
  }

  /** Gives a touch that already waits time to arrive when a busy page runs the timer late. */
  function waitForTouch(
    waitMs: number,
    done: () => void,
    keep: (timer: ReturnType<typeof setTimeout>) => void,
  ): void {
    const endsAt = performance.now() + waitMs;
    keep(
      setTimeout(() => {
        if (performance.now() - endsAt > LATE_TIMER_MS) {
          keep(setTimeout(done, WAITING_TOUCH_MS));
          return;
        }
        done();
      }, waitMs),
    );
  }

  function toggleOnWaitingTap(): void {
    waitingTap = undefined;
    act("toggleControls");
  }

  function dropWaitingTap(): void {
    clearTimeout(waitingTap);
    waitingTap = undefined;
  }

  /** Safari names the finger behind a click only from iOS 18.2, so on an older one the last press stands for every click. */
  function pressOf(click: MouseEvent): ReaderPress | undefined {
    const pointerId = pointerIdOf(click);
    return pointerId === undefined
      ? presses[0]
      : presses.find((press) => press.pointerId === pointerId);
  }

  /** Clicks come in the order of their presses, so one that names its finger settles every press before it too. */
  function pressesDueAfter(click: MouseEvent): readonly ReaderPress[] {
    if (pointerIdOf(click) === undefined) {
      return presses.slice(0, 1);
    }
    const press = pressOf(click);
    return press === undefined
      ? presses
      : presses.slice(0, presses.indexOf(press));
  }

  function pointerIdOf(click: MouseEvent): number | undefined {
    return click instanceof PointerEvent ? click.pointerId : undefined;
  }

  function dropPress(event: PointerEvent): void {
    presses = presses.filter(({ pointerId }) => pointerId !== event.pointerId);
  }

  /** Has the page follow a finger itself until the zoomed page is drawn, since the browser holds a touch to the ways the page could move when it landed. */
  function expectZoom(): void {
    zoomLanding = "expected";
    clearTimeout(zoomExpectation);
    waitForTouch(WAITING_TOUCH_MS, endZoomLanding, (timer) => {
      zoomExpectation = timer;
    });
  }

  function endZoomLanding(): void {
    clearTimeout(zoomExpectation);
    zoomLanding = undefined;
    zoomsLanded += 1;
  }

  function landZoom(): void {
    clearTimeout(zoomExpectation);
    zoomLanding = "moving";
    slide = 0;
    const landing = zoomsLanded;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        void endLandingAtRest(landing);
      });
    });
  }

  async function endLandingAtRest(landing: number): Promise<void> {
    await paged?.zoomRested();
    if (landing === zoomsLanded) {
      endZoomLanding();
    }
  }

  function isPannedHere(event: PointerEvent): boolean {
    return (
      fingerPan?.pointerId === event.pointerId &&
      (zoomLanding !== undefined || zoom > 1)
    );
  }

  function panUnderFinger(event: PointerEvent): void {
    if (fingerPan === undefined || zoom <= 1) {
      return;
    }
    const { pointerId, x, y } = fingerPan;
    const panned = paged?.panBy({ x: x - event.clientX, y: y - event.clientY });
    if (panned !== undefined) {
      fingerPan = { pointerId, x: x - panned.x, y: y - panned.y };
    }
  }

  function noteFingerSpeed(event: PointerEvent): void {
    const moves = coalescedMoves(event);
    for (const move of moves.length === 0 ? [event] : moves) {
      fingerSpeed.moved(tapPointOf(move));
    }
  }

  function glideOn(event: Event): void {
    if (zoom > 1 && animations.moves("reader")) {
      glide.start(fingerSpeed.liftedAt(event.timeStamp), (by) =>
        zoom > 1 ? paged?.panBy(by) : undefined,
      );
    }
  }

  function zoomOnDoubleTap(event: MouseEvent): void {
    if (isOffPages) {
      return;
    }
    if (isZoomedIn(viewportScale)) {
      fitPinch();
      return;
    }
    if (tappedWith !== "mouse") {
      paged?.readyToZoom();
    }
    if (tappedWith === "mouse" && applyMouseZoomPoint !== undefined) {
      applyMouseZoomPoint();
    } else {
      paged?.holdPoint({ x: event.clientX, y: event.clientY }, showsGuidance);
    }
    applyMouseZoomPoint = undefined;
    if (zoom > 1) {
      endZoomLanding();
      swipe.countsFrom(performance.now());
      zoomTo(1);
      return;
    }
    zoomTo(ZOOM_DOUBLE);
    if (tappedWith !== "mouse") {
      landZoom();
    }
  }

  const isFramed = $derived((splitPanel ?? guidedPanel) !== undefined);
  /** The browser's own pinch zooms everything on the glass, and a script cannot undo it on Android, so the reader follows two fingers itself wherever it can draw the page larger, except on iOS, which gives way at its limits by itself. */
  const ownsPinch = $derived(
    platform !== "ios" &&
      !isStripShown &&
      !isOffPages &&
      !isPinched &&
      !isWaitingForSplitImage &&
      !isFramed,
  );
  /** Android's browser pinch enlarges whatever lies over a page too, even a sheet still closing, so it is locked away unless a strip or a framed page needs it with nothing open over it. */
  const takesBrowserPinch = $derived(
    platform !== "android" ||
      (!isOffPages &&
        !controls.isHeld &&
        !isModalOpen() &&
        !reportCapture.isActive &&
        !isStripFoundDue &&
        (isStripShown || isFramed)),
  );

  $effect(() => {
    if (!takesBrowserPinch) {
      return;
    }
    return allowPinchZoom();
  });

  let pinchAsked = 1;
  let pinchStart = 1;

  function drawnAt(asked: number): number {
    return hasNativeLook(platform) && animations.moves("reader")
      ? shownPastLimits(asked, ZOOM_LIMITS)
      : withinLimits(asked, ZOOM_LIMITS);
  }

  /** The zoom a page let go now comes to rest at. */
  function restingZoom(): number {
    const drawn = withinLimits(pinchedZoom ?? zoom, ZOOM_LIMITS);
    return drawn < SMALLEST_ZOOM ? 1 : drawn;
  }

  /** Leaves the page at the zoom two fingers had brought it to, which the window took from them. */
  function keepPinchedZoom(): number {
    const resting = restingZoom();
    pinchedZoom = undefined;
    zoom = resting;
    zoomFromFingers = resting;
    return resting;
  }

  const followsTwoFingers = followsPinch({
    holding: (isHeld) => {
      isHeldByFingers = isHeld;
    },
    landed: () => {
      glide.stop();
      swipe.cancelled();
      settleSlide();
      if (zoomLanding !== "expected") {
        dropWaitingTap();
        presses = [];
      }
    },
    started: (at) => {
      if (zoomLanding === "expected" || hasLeft) {
        return false;
      }
      const drawn = paged?.startPinch(at);
      if (drawn === undefined) {
        return false;
      }
      endZoomLanding();
      fingerPan = undefined;
      pinchAsked = askedPastLimits(drawn, ZOOM_LIMITS);
      pinchedZoom = drawn;
      pinchStart = drawn;
      return true;
    },
    moved: (at, spread) => {
      if (pinchedZoom === undefined) {
        return;
      }
      pinchedZoom = drawnAt(pinchAsked * spread);
      paged?.pinchTo(at, pinchedZoom / pinchStart);
    },
    ended: (at) => {
      const resting = restingZoom();
      pinchedZoom = undefined;
      if (paged?.endPinch(at, resting) !== true) {
        return;
      }
      if (resting !== zoom) {
        zoomTo(resting);
      }
      zoomFromFingers = resting;
      if (resting > 1) {
        landZoom();
      }
    },
    pannedOn: (by, event) => {
      const [finger] = event.touches;
      if (finger !== undefined) {
        fingerSpeed.moved({
          at: event.timeStamp,
          x: finger.clientX,
          y: finger.clientY,
        });
      }
      return (zoom > 1 ? paged?.panBy(by) : undefined) ?? { x: 0, y: 0 };
    },
    lifted: glideOn,
  });

  /** The way left to pan in what the browser's own pinch shows, the strip itself scrolling on below. */
  function roomInThePinch(): PanRooms | undefined {
    const view = window.visualViewport;
    if (view === null) {
      return undefined;
    }
    const { clientWidth, clientHeight } = document.documentElement;
    return {
      across: {
        before: view.offsetLeft,
        after: clientWidth - view.width - view.offsetLeft,
      },
      down: isStripShown
        ? undefined
        : {
            before: view.offsetTop,
            after: clientHeight - view.height - view.offsetTop,
          },
    };
  }

  /** Left out while the strip's guide shows: with a listener that never holds a touch back, Chromium no longer lets the guide hold back the tap that closes it. */
  const givesWay = $derived(
    platform === "android" && !isOffPages && !showsStripGuide,
  );
  const givesAtPageEdges = givesAtEdges({
    rooms: () => {
      if (
        !isPagePanning ||
        zoomLanding !== undefined ||
        !animations.moves("reader")
      ) {
        return undefined;
      }
      return isPinched ? roomInThePinch() : paged?.roomToPan();
    },
    browserPinch: () =>
      ownsPinch || !animations.moves("reader")
        ? undefined
        : {
            scale: window.visualViewport?.scale ?? RESTING_SCALE,
            range: ZOOM_LIMITS,
          },
    timing: (element) => reframeTiming(element, platform),
  });

  function isPointerClick(event: MouseEvent): boolean {
    return event.detail > 0;
  }

  function upNextControlOf(event: Event): Element | null {
    return event.target instanceof Element
      ? event.target.closest(UP_NEXT_CONTROLS)
      : null;
  }

  /** The zones that turn an ordinary page are buttons too, and one is pressed wherever the mouse is let go. */
  function isOnUpNext(control: Element | null): control is Element {
    return control !== null && control.closest(UP_NEXT) !== null;
  }

  function isOnUpNextControl(event: Event): boolean {
    return upNextControlOf(event) !== null;
  }

  function isOnMiddleZone(event: Event): boolean {
    return (
      event.target instanceof Element &&
      event.target.closest("[data-middle-zone]") !== null
    );
  }

  function zoneUnder(event: MouseEvent): HTMLButtonElement | undefined {
    return document
      .elementsFromPoint(event.clientX, event.clientY)
      .find(
        (element): element is HTMLButtonElement =>
          element instanceof HTMLButtonElement &&
          element.parentElement?.hasAttribute("data-tap-zones") === true,
      );
  }

  const passesTapsToZones: Attachment<HTMLElement> = (element) => {
    let isPressOnControl = false;
    const stopWatchingPresses = on(element, "pointerdown", (event) => {
      isPressOnControl = isOnUpNextControl(event);
    });
    const stopWatchingLifts = on(element, "pointerup", noteLift);
    const stopPassingTaps = on(element, "click", (event: MouseEvent) => {
      if (
        isPointerClick(event) &&
        !isPressOnControl &&
        !isOnUpNextControl(event)
      ) {
        zoneUnder(event)?.dispatchEvent(new MouseEvent("click", event));
      }
    });
    return () => {
      stopWatchingPresses();
      stopWatchingLifts();
      stopPassingTaps();
    };
  };

  const controlEvents = {
    onpointerenter: () => {
      controls.pointerEntered();
    },
    onpointerleave: () => {
      controls.pointerLeft();
    },
    onfocusin: onControlFocus,
    onfocusout: () => {
      controls.blurred();
    },
  };

  /** Chromium can take a tap's touch-action only once its finger has lifted and then holds the next finger to it too, so a page that fits leaves both ways open there and the reader consumes its swipes. */
  const consumesSwipes = $derived(
    platform !== "ios" &&
      !isStripShown &&
      !isPagePanning &&
      !pansOriginalAcross,
  );

  let folderAdding: { add: () => void } | undefined = $state();
  let isOpenedFolderAdded = $state(false);
  let isOutsideAnnounced = $state(false);

  $effect(() => {
    if (isOffPages) {
      isOutsideAnnounced = true;
    }
  });

  /** The strip card waits for an answer over the same page, so the notice comes once it has one. */
  const showsOutsideNotice = $derived(
    !book.isInLibrary && !isOpenedFolderAdded && !isStripFoundDue,
  );
  const outsideNoticePlace = $derived(
    chrome.spans || chrome.isCommandBar
      ? [
          "inset-s-page-start",
          isStripShown && chrome.spans
            ? "inset-e-reader-beside-scrubber"
            : "inset-e-page-end",
        ]
      : "inset-x-none",
  );

  function slidesPages(): boolean {
    return canSlidePageTurn(look.pageTurn, animations, chrome.movesLike);
  }

  function onSwipeStart(event: PointerEvent): void {
    swipe.started(event);
    isSwipingAcross = false;
    tappedWith = event.pointerType;
    const control =
      event.pointerType === "mouse" ? upNextControlOf(event) : null;
    controlPress = isOnUpNext(control)
      ? { stood: control.getBoundingClientRect(), pageFollowed: 0 }
      : undefined;
    dragFrom = 0;
    const press = readerPressOf(event);
    const { pointerId, clientX: x, clientY: y } = event;
    glideStopper = glide.isStoppedBy(event) ? pointerId : undefined;
    if (glideStopper === undefined) {
      presses = [press, ...presses];
    }
    fingerPan = zoomLanding === undefined ? undefined : { pointerId, x, y };
    fingerSpeed.landed(tapPointOf(event));
    if (zoomLanding === "moving") {
      paged?.catchZoom({ x, y });
    }
    if (press.isSecondTap) {
      dropWaitingTap();
    }
  }

  function onStripPress(event: PointerEvent): void {
    if (showsStripGuide) {
      return;
    }
    tappedWith = event.pointerType;
    const press = readerPressOf(event);
    presses = isPinched ? [press, ...presses] : [];
    if (press.isSecondTap) {
      dropWaitingTap();
    }
    pauseOnTouch();
  }

  function readerPressOf(event: PointerEvent): ReaderPress {
    const isInWindow = tapWindow.isSecondTap(notePress(event)) && !isOffPages;
    return {
      pointerId: event.pointerId,
      isInWindow,
      isSecondTap: isInWindow && waitingTap !== undefined,
    };
  }

  /** Times a tap by when the finger moved, since a busy page can handle it long after. */
  function tapPointOf(event: PointerEvent): TapPoint {
    return { at: event.timeStamp, x: event.clientX, y: event.clientY };
  }

  function notePress(event: PointerEvent): TapPoint {
    const press = tapPointOf(event);
    isSecondTapOfTheTurnIn =
      isUntouchedSincePagedInto && tapWindow.isSecondTap(press);
    isUntouchedSincePagedInto = false;
    return press;
  }

  function noteLift(event: PointerEvent): void {
    tapWindow.lifted(tapPointOf(event), performance.now());
  }

  function onSwipeMove(event: PointerEvent): void {
    if (isPannedHere(event)) {
      noteFingerSpeed(event);
      panUnderFinger(event);
      return;
    }
    const across = swipe.moved(event);
    isSwipingAcross ||= across !== undefined;
    if (across === undefined || hasLeft || keepsArtworkStill) {
      return;
    }
    dropWaitingTap();
    if (look.pageTurn === "instant" || isPagePanning || pansOriginalAcross) {
      return;
    }
    if (isSettling) {
      dragFrom = paged?.shiftInFlight() ?? 0;
      isSettling = false;
    }
    slide = dragFrom + across;
    if (controlPress !== undefined) {
      controlPress = {
        ...controlPress,
        pageFollowed: Math.max(controlPress.pageFollowed, Math.abs(across)),
      };
    }
  }

  function onSwipeEnd(event: PointerEvent): void {
    noteLift(event);
    if (isPannedHere(event)) {
      panUnderFinger(event);
      fingerPan = undefined;
      if (swipe.ended(event) !== undefined) {
        dropPress(event);
      }
      swipe.cancelled();
      settleSlide();
      glideOn(event);
      return;
    }
    const isSwiper = swipe.isMadeBy(event);
    const turn = swipe.ended(event);
    if (turn !== undefined) {
      dropPress(event);
    } else if (
      event.pointerType !== "mouse" &&
      isSecondPress(event) &&
      isOnMiddleZone(event) &&
      !isPagePanning
    ) {
      expectZoom();
    }
    if (turn !== undefined && !isPagePanning && !pansOriginalAcross) {
      turnBy(TURN_STEPS[inReadingOrder(turn, reading.direction)]);
    }
    if (isSwiper) {
      settleSlide();
    }
  }

  function isSecondPress(event: PointerEvent): boolean {
    return presses.some(
      ({ pointerId, isInWindow }) =>
        isInWindow && pointerId === event.pointerId,
    );
  }

  function isClickOfGlideStopper(event: MouseEvent): boolean {
    return (
      glideStopper !== undefined &&
      isPointerClick(event) &&
      (pointerIdOf(event) ?? glideStopper) === glideStopper
    );
  }

  function isPointIn(
    { left, right, top, bottom }: DOMRect,
    { clientX: x, clientY: y }: MouseEvent,
  ): boolean {
    return x >= left && x <= right && y >= top && y <= bottom;
  }

  /** A page that follows the mouse keeps the control pressed under it, so the browser still clicks it wherever the button is let go. */
  function isClickOfADrag(event: MouseEvent): boolean {
    if (controlPress === undefined || !isPointerClick(event)) {
      return false;
    }
    const { stood, pageFollowed } = controlPress;
    return (
      pageFollowed > TOUCH_SLOP_PX ||
      (pageFollowed > 0 && !isPointIn(stood, event))
    );
  }

  function swallowClickOfASwipe(event: MouseEvent): void {
    if (
      swipe.isClickASwipe(pointerIdOf(event)) ||
      isClickOfADrag(event) ||
      isClickOfGlideStopper(event)
    ) {
      glideStopper = undefined;
      event.preventDefault();
      event.stopPropagation();
    }
  }

  /** Chromium starts a fling from a swipe that the page's touch-action blocks and then swallows a tap that lands while it runs, so the reader consumes the moves of a finger that swipes across. */
  const consumesSwipeMoves: Attachment<HTMLElement> = (element) =>
    on(
      element,
      "touchmove",
      (event: TouchEvent) => {
        if (isSwipingAcross && event.touches.length === 1 && event.cancelable) {
          event.preventDefault();
        }
      },
      { passive: false },
    );

  const swipeEvents = {
    onclickcapture: swallowClickOfASwipe,
    onpointerdown: onSwipeStart,
    onpointermove: onSwipeMove,
    onpointerup: onSwipeEnd,
    onpointercancel: (event: PointerEvent) => {
      dropPress(event);
      if (fingerPan?.pointerId === event.pointerId) {
        fingerPan = undefined;
      }
      if (swipe.isMadeBy(event)) {
        swipe.cancelled();
        settleSlide();
      }
    },
  };

  function settleSlide(): void {
    isSettling ||= slide !== 0 && slidesPages();
    slide = 0;
  }

  const pageReached = $derived(
    spread.includes(pageCount - 1) ? pageCount - 1 : turner.shown,
  );

  const openingReading = untrack(() => book.reading);
  let showedEarlierPage = false;
  let firstPageSaved: number | undefined;

  /** Progress kept locked never reaches the report, so browsing under the lock is not reading on. */
  function hasReadOn(): boolean {
    return firstPageSaved !== undefined && report.lastPage !== firstPageSaved;
  }

  function justFinished(): boolean {
    const reached = report.lastPage;
    if (openingReading.state === "read" || reached !== pageCount - 1) {
      return false;
    }
    const hadNoPosition =
      openingReading.state === "notStarted" || openingReading.page === null;
    return (
      showedEarlierPage ||
      (arrival === "opened" && (hadNoPosition || report.hasTurnedPastEnd))
    );
  }

  async function savedByReading(): Promise<boolean> {
    const [reported, manualWritesResolved] = await Promise.all([
      report.settled,
      manualMarking,
    ]);
    return reported && manualWritesResolved && manualReadMarks.size === 0;
  }

  const readerReturns = getReaderReturns();
  let readerScreen: HTMLElement | null = $state(null);

  /** Whether the reader shows one page as it is, which is all that can go back into a cover. */
  function canShrinkAway(): boolean {
    return !isStripShown && !isOffPages && !blanksPages && zoom === 1;
  }

  onNavigate(({ to, complete, shallow }) => {
    if (!shallow) {
      if (platform === "android" && canShrinkAway() && readerScreen !== null) {
        bookLift.leave(readerScreen, book.id);
      }
      readerReturns.bookLeft(
        book.id,
        readingLeft({
          openedAs: openingReading,
          arrival,
          pageCount,
          report,
          isMarkedRead: manualReadMarks.size > 0,
        }),
      );
    }
    const hasFinished = justFinished();
    if (
      !shallow &&
      platform === "android" &&
      book.isInLibrary &&
      (hasFinished || hasReadOn()) &&
      to?.params?.id === book.series &&
      (to.route.id === "/(app)/series/[id]" ||
        to.route.id === "/(app)/series/[id]/volume/[volume]")
    ) {
      leftReading.set(complete, {
        book: book.id,
        hasFinished,
        reported: complete.then(savedByReading, () => false),
      });
    }
  });

  $effect(() => {
    if (isHandingOff) {
      report.close();
    }
  });

  $effect(() => {
    const page = turner.shown;
    const reached = pageReached;
    if (lockedProgress === undefined && !isTryingPreset) {
      untrack(() => {
        report.show(page, reached);
        firstPageSaved ??= report.lastPage;
        showedEarlierPage ||= (report.lastPage ?? page) < pageCount - 1;
      });
    }
  });

  /** The webview lets a wake lock go whenever the reader is out of sight, so it asks again on coming back. */
  function keepScreenOn(): () => void {
    let lock: WakeLockSentinel | undefined;
    let isKept = true;
    const ask = (): void => {
      if (document.visibilityState !== "visible") {
        return;
      }
      navigator.wakeLock.request("screen").then(
        (granted) => {
          if (isKept) {
            lock = granted;
          } else {
            void granted.release();
          }
        },
        () => undefined,
      );
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      isKept = false;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }

  $effect(() => {
    if (look.keepsScreenOn && "wakeLock" in navigator) {
      return keepScreenOn();
    }
    return undefined;
  });

  const turnsPagesWithVolumeKeys = $derived(
    look.turnsPagesWithVolumeKeys && hasVolumeKeys(platform),
  );

  $effect(() =>
    turnsPagesWithVolumeKeys && !isPageJumpOpen && !isPanelExportOpen
      ? followVolumeKeys(({ turn, press }) => {
          act(turn, press);
        }, reportFailure)
      : undefined,
  );

  let wasUpNextCurrent = false;

  $effect(() => {
    const isCurrent = isUpNextCurrent;
    untrack(() => {
      if (wasUpNextCurrent && !isCurrent && isFocusLeftBehind()) {
        heading?.focus({ preventScroll: true });
      }
      wasUpNextCurrent = isCurrent;
    });
  });

  function isFocusLeftBehind(): boolean {
    const focused = document.activeElement;
    return (
      focused === null ||
      focused === document.body ||
      focused.closest("[data-up-next]") !== null
    );
  }

  onMount(() => {
    sayWhereItOpened();
    sayDirectionFound();
  });

  onMount(() => {
    heading?.focus();
    return () => {
      controls.stop();
      if (platform === "android") {
        bookPresence.androidStatusBarTheme = null;
      }
      dropWaitingTap();
    };
  });

  onMount(() => {
    const viewport = window.visualViewport;
    const followScale = (): void => {
      if (!isPinched) {
        isFramePinched = isFramed;
      }
      viewportScale = viewport?.scale ?? viewportScale;
    };
    followScale();
    viewport?.addEventListener("resize", followScale);
    return () => {
      viewport?.removeEventListener("resize", followScale);
      report.close();
    };
  });
</script>

<svelte:window
  {@attach shortcut(
    ...(isPageJumpOpen || isPanelExportOpen
      ? []
      : readerShortcuts(
          act,
          () => reading.direction,
          platform,
          reading.mode,
          autoScroll !== "off",
        )),
  )}
  {@attach mouseBack(() => {
    if (isPanelExportOpen) {
      panelDialog?.goBack();
    } else if (isPageJumpOpen) {
      closePageJump();
    } else {
      act("back");
    }
  })}
/>

{#snippet bookmarkNotes()}
  {#if bookmarkSession !== null && !screenshotMode.isOn}
    <ReaderBookmarkNotes
      notes={bookmarkSession.notes}
      pages={bookmarkSession.pages}
      page={turner.shown}
      {pageCount}
      thumbnail={thumbnailOf}
      pending={(index: number) => bookmarkSession.isPending([index])}
      onJump={(index: number) => {
        if (index >= pageCount) return;
        openSettings(false);
        jumpByNumber(index);
        heading?.focus({ preventScroll: true });
      }}
      onRemove={(index: number) => {
        bookmarkSession.change({ pages: [index], isOn: false }, "undo");
        if (hasCompactSide.current) {
          openSettings(false);
        }
      }}
    />
  {/if}
{/snippet}

{#snippet quickSettings()}
  <DirectionMenu
    {reading}
    seriesTitle={named.seriesTitle}
    onOpenChange={holdControls}
  />
  <LayoutQuickSettings
    layout={look.layout}
    fit={look.fit}
    onOpenChange={holdControls}
    onLayout={(layout: PageLayout) => {
      settings.change("layout", layout);
    }}
    onFit={(fit: PageFit) => {
      settings.change("fit", fit);
    }}
  />
  <LightQuickSetting
    light={look.light}
    onChange={(light: ReaderLight) => {
      settings.change("light", light);
    }}
    onOpenChange={holdControls}
  />
{/snippet}

{#snippet more()}
  <ReaderMore
    bind:this={moreMenu}
    title={named.title}
    seriesTitle={named.seriesTitle}
    {pageNumber}
    {pageCount}
    showsPageCount={look.showsPageCount}
    {platform}
    onPageJump={openPageJump}
    onGuidedPanels={canChoosePageMode && pageMode !== "guided"
      ? () => {
          void choosePageMode("guided");
        }
      : undefined}
    onSplitSpread={canChoosePageMode && pageMode !== "split"
      ? () => {
          void choosePageMode("split");
        }
      : undefined}
    onFullPage={canChoosePageMode && pageMode !== "full" ? fullPage : undefined}
    onSavePanel={canExportPanel ? openPanelExport : undefined}
    onMarkRead={markRead}
    onStartOver={() => {
      jumpTo(0);
    }}
    onShowFile={libraryBookFileShower(book, notices)}
    onShortcuts={chrome.isOnAndroidTablet || chrome.isOnIpad
      ? () => {
          act("shortcuts");
        }
      : undefined}
    series={(chrome.isOnAndroidTablet || chrome.isOnIpad) && book.isInLibrary
      ? {
          href: seriesHref,
          goBack: leadsBackToSeries(wayBack)
            ? () => {
                void leaveReader();
              }
            : undefined,
        }
      : undefined}
    onOpenChange={(open: boolean) => {
      holdControls(open || isPageJumpOpen);
    }}
  />
{/snippet}

{#snippet stripZones()}
  <div
    role="presentation"
    data-tap-zones
    class={[
      "absolute inset-none grid grid-strip-zones",
      showsStripGuide && "touch-none",
      !showsStripGuide && isPinched && "touch-manipulation",
      !showsStripGuide && !isPinched && "touch-pan-y touch-pinch-zoom",
    ]}
    onclickcapture={closeStripGuideOnClick}
    onpointerdown={onStripPress}
    onpointerup={noteLift}
    onpointercancel={dropPress}
    ontouchstart={onStripTouchStart}
    ontouchmove={(event) => {
      stripEndSwipe.moved(event);
    }}
    ontouchend={onStripTouchEnd}
  >
    <span id={pausesHintId} hidden>{m.reader_auto_scroll_zone_pauses()}</span>
    {#if look.tapToScroll === "topAndBottom"}
      <button
        type="button"
        aria-label={m.reader_scroll_up()}
        aria-describedby={zonesPause ? pausesHintId : undefined}
        class="focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-reader-accent"
        onclick={(event) => {
          onStripZone(event, "previous");
        }}
      ></button>
    {:else}
      <span></span>
    {/if}
    <button
      type="button"
      aria-label={controls.isShown
        ? m.reader_hide_controls()
        : m.reader_show_controls()}
      aria-describedby={zonesPause ? pausesHintId : undefined}
      class="focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-reader-accent"
      onclick={(event) => {
        onStripZone(event, "toggleControls");
      }}
    ></button>
    {#if look.tapToScroll === "topAndBottom"}
      <button
        type="button"
        aria-label={m.reader_scroll_down()}
        aria-describedby={zonesPause ? pausesHintId : undefined}
        class="focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-reader-accent"
        onclick={(event) => {
          onStripZone(event, "next");
        }}
      ></button>
    {/if}
  </div>
{/snippet}

{#snippet turnZones()}
  <div
    dir="ltr"
    role="presentation"
    data-tap-zones
    class={[
      "absolute inset-none",
      look.tapZones === "lShape" ? L_SHAPE_GRIDS[lShapeBottom] : "flex",
      zoomLanding !== undefined
        ? zoomLanding === "expected"
          ? "touch-none"
          : ownsPinch
            ? "touch-none"
            : "touch-pinch-zoom"
        : isPagePanning || pansOriginalAcross || consumesSwipes
          ? ownsPinch
            ? "touch-pan-x touch-pan-y"
            : "touch-manipulation"
          : ["touch-pan-y", !ownsPinch && "touch-pinch-zoom"],
    ]}
  >
    {#each zoneLayout as zone, index (index)}
      {#if zone.kind === "turn"}
        <button
          type="button"
          aria-label={turnLabel(zone.turn)}
          class={[
            "focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-reader-accent",
            zone.place,
            zone.cursor,
          ]}
          onclick={(event) => {
            onZone(event, zone.turn);
          }}
        ></button>
      {:else}
        <button
          type="button"
          aria-label={controls.isShown
            ? m.reader_hide_controls()
            : m.reader_show_controls()}
          class={[
            zone.place ?? "flex-1",
            "focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-reader-accent",
          ]}
          data-middle-zone
          onclick={onMiddleTap}
          ondblclick={(event) => {
            if (tappedWith === "mouse") {
              zoomOnDoubleTap(event);
            }
          }}
        ></button>
      {/if}
    {/each}
  </div>
{/snippet}

{#snippet light()}
  <div
    aria-hidden="true"
    class="pointer-events-none absolute inset-none bg-reader-black"
    style:opacity={((100 - look.light.brightness) / 100) * DIMMEST}
  ></div>
  <div
    aria-hidden="true"
    class="pointer-events-none absolute inset-none bg-reader-warmth mix-blend-multiply"
    style:opacity={(look.light.warmth / 100) * WARMEST}
  ></div>
{/snippet}

{#snippet returnToPage(bar?: string)}
  {#if returnPage !== undefined}
    <Button
      type="button"
      class={[
        "self-center text-center wrap-anywhere whitespace-normal block-auto min-block-touch-target",
        bar,
      ]}
      {@attach keepsFocusInBook}
      onclick={returnFromJump}
    >
      {m.reader_return_to_page({ page: returnPage + 1 })}
    </Button>
  {/if}
{/snippet}

{#snippet returnFromPanel()}
  {@render returnToPage(chrome.floats ? READER_FLOATING_BUTTON : undefined)}
{/snippet}

{#snippet returnFromUpNext()}
  {#if lockedProgress !== undefined}
    <Button
      type="button"
      class="self-center text-center wrap-anywhere whitespace-normal block-auto min-block-touch-target"
      onclick={() => {
        unlockProgress();
        heading?.focus({ preventScroll: true });
      }}
    >
      {m.reader_unlock_progress()}
    </Button>
  {:else}
    {@render returnToPage()}
  {/if}
{/snippet}

{#snippet upNext(isShown: boolean)}
  <div {@attach passesTapsToZones} inert={isTryingPreset} class="contents">
    <UpNext
      bind:this={upNextScreen}
      book={book.id}
      title={named.title}
      seriesTitle={named.seriesTitle}
      {seriesHref}
      backHref={wayBack.href}
      backLabel={wayBack.label}
      onBack={() => {
        void leaveReader();
      }}
      goesBackToSeries={leadsBackToSeries(wayBack)}
      next={named.next}
      {nextHref}
      direction={reading.direction}
      {isShown}
      isMoving={isSettling || slide !== 0}
      isProgressLocked={lockedProgress !== undefined}
      returnToPage={returnFromUpNext}
    />
  </div>
{/snippet}

{#snippet upNextPage({ isCurrent }: EdgeView)}
  {@render upNext(isCurrent)}
{/snippet}

{#snippet bookLoading(view: EdgeView, label: string, saidAfterMs: number)}
  <div
    data-book-loading
    aria-hidden="true"
    class="flex flex-col items-center justify-center px-xl text-center block-full inline-full"
  >
    {#if view.isOnScreen}
      <div
        {@attach (words: HTMLElement) =>
          showWhenSlow(
            words,
            untrack(() => saidAfterMs),
          )}
      >
        <PageLoading {label} surface={look.background} />
      </div>
    {/if}
  </div>
{/snippet}

{#snippet previousBookLoading(view: EdgeView)}
  {@render bookLoading(view, previousLoading, SPINNER_DELAY_MS)}
{/snippet}

{#snippet nextBookLoading({ isCurrent, isOnScreen }: EdgeView)}
  {@render bookLoading(
    {
      isCurrent,
      isOnScreen:
        isOnScreen && (leaving === "next" || !untrack(() => isNextBookReady)),
    },
    nextLoading,
    isNextBookReady
      ? LONGEST_TURN_WAIT_MS + SPINNER_DELAY_MS
      : SPINNER_DELAY_MS,
  )}
{/snippet}

{#snippet screenTurnedFrom()}
  {#if screenLeft !== undefined}
    <div class="contents" {@attach showCopy(screenLeft)}></div>
  {/if}
{/snippet}

<ReaderBackSwipe
  {swiped}
  isPagePanning={isPagePanning || pansOriginalAcross}
  takenEdge={nextPageDragEdge}
>
  <main
    bind:this={readerScreen}
    {@attach zoomsOnWheel}
    bind:clientHeight={readerHeight}
    data-theme={look.controls === "dark" ? "dark" : undefined}
    class={[
      "fixed inset-none overflow-clip text-on-reader",
      READER_GROUNDS[look.background],
    ]}
    onpointermove={(event) => {
      if (!hasPointerMoved(event) || event.pointerType !== "mouse") {
        return;
      }
      if (isAtRevealEdge(event)) {
        controls.show();
      } else {
        controls.pointerMoved();
      }
    }}
  >
    {#if previewingSettings}
      <div
        aria-hidden="true"
        class="invisible absolute block-safe-top"
        bind:clientHeight={safeTop}
      ></div>
    {/if}
    <div
      data-reader-preview
      {@attach entrance.pages}
      style:transform={previewTransform(
        readerHeight,
        growsBack ? 0 : sheetHeight,
        previewsOverPane ? commandBarHeight : safeTop,
      )}
      inert={coversPage || isTryingPreset}
      class={[
        "absolute inset-none",
        panelRoom,
        isPageBetweenBars && "inset-bs-reader-page-under-bar",
        growsBack &&
          "motion-reader:transition-transform motion-reader:duration-sheet-in motion-reader:ease-emphasized",
      ]}
      style:bottom={pageBottom}
      style:transition-property={growsBack ? "transform" : undefined}
      {...isStripShown ? {} : swipeEvents}
      {@attach consumesSwipes && consumesSwipeMoves}
      {@attach ownsPinch && followsTwoFingers}
      {@attach givesWay && givesAtPageEdges}
    >
      {#each stacks as stack (stack.crop)}
        {const isWaiting = $derived(stack !== cropped)}
        <div
          class={["absolute inset-none", READER_GROUNDS[look.background]]}
          inert={isWaiting}
          aria-hidden={isWaiting ? "true" : undefined}
        >
          {#if isStripShown}
            <StripStack
              bind:this={strips[stack.crop]}
              {isPinched}
              {isWaiting}
              {artworkFilter}
              {rotation}
              pages={stack.pages}
              crop={stack.crop}
              shown={turner.shown}
              isBlank={blanksPages}
              marks={bookmarks === null ? [] : [...bookmarks]}
              overlay={stripZones}
              startAt={startAt?.kind === "spread" ? undefined : startAt}
              {isSliderHeld}
              bind:progress={
                () => stripsProgress[stack.crop] ?? 0,
                (along: number) => {
                  stripsProgress[stack.crop] = along;
                }
              }
              onShown={(index: number) => {
                if (!isTryingPreset && !isWaiting) {
                  turner.goTo(index);
                }
              }}
              onShownReady={() => {
                startAt = undefined;
                if (!hasOpened && !isHandingOff) {
                  bookOpened();
                }
              }}
            />
          {:else}
            <PageStack
              bind:this={pageds[stack.crop]}
              {isPinched}
              {isWaiting}
              areBarsShown={showsBars}
              {artworkFilter}
              {rotation}
              pages={stack.pages}
              crop={stack.crop}
              shown={turner.shown}
              {spreads}
              {stripAt}
              edges={isWaiting ? [] : edges}
              showsLoadingAtOnce={!isHandingOff && isPagedInto && opensAtEnd}
              allowsKeyboardPan={!coversPage &&
                !showsReaderGuide &&
                !areShortcutsOpen &&
                !isPageJumpOpen}
              {isSliderHeld}
              onPinchCut={keepPinchedZoom}
              fit={look.fit}
              guidedPanel={splitPanel ?? guidedPanel}
              {zoom}
              {isReversed}
              overlay={turnZones}
              background={look.background}
              pageLight={look.light.isOn && !isWaiting ? light : undefined}
              bookTitle={named.title}
              isBlank={blanksPages}
              {slide}
              {isSettling}
              carriesOn={slideCarriedOn}
              settle={chrome.movesLike === "android" ? "spring" : "curve"}
              pageTurn={look.pageTurn}
              startAt={startAt?.kind === "spread" ? startAt : undefined}
              cameTooLate={commands.pageCameTooLate}
              onNextPage={() => {
                act("next");
              }}
              onFocusLeft={() => {
                heading?.focus({ preventScroll: true });
              }}
              onSettled={() => {
                if (isWaiting) {
                  return;
                }
                isSettling = false;
                endCarriedTurn();
                if (slide === 0) {
                  openBookLeftFor();
                }
              }}
              onShownReady={() => {
                startAt = undefined;
                if (!hasOpened && !isHandingOff) {
                  bookOpened();
                }
              }}
            />
          {/if}
        </div>
      {/each}
      {#if look.light.isOn && isStripShown}
        {@render light()}
      {/if}
    </div>
    {#if platform === "android"}
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-none"
        {@attach bookLift.holds}
      ></div>
    {/if}
    {#if statusBarOverPage || statusBarOverOverlay || statusBarOverControls}
      <div
        aria-hidden="true"
        data-reader-status-protection={statusBarOverControls ? undefined : ""}
        class={[
          "pointer-events-none absolute inset-x-none inset-bs-none block-safe-top",
          statusBarOverOverlay && "z-notice bg-background",
          statusBarOverPage && ["opacity-75", READER_GROUNDS[look.background]],
          statusBarOverControls &&
            edgeToEdgeBarFill(chrome.hasSolidBars ? "solid" : "seeThrough"),
        ]}
      ></div>
    {/if}
    {#if lockedProgress !== undefined && !isOffPages && !showsBars && !isPagePanning}
      <div
        class="pointer-events-none absolute inset-x-none inset-bs-reader-zoom-badge flex justify-center"
      >
        <span
          role="img"
          aria-label={m.reader_progress_locked()}
          class={[
            zoomPillLook(platform, chrome.width),
            "motion-reader:transition-opacity motion-reader:duration-fade motion-reader:data-starting-style:opacity-0 motion-reader:starting:opacity-0",
          ]}
        >
          <Icon name="lock" />
        </span>
      </div>
    {/if}
    <h1 bind:this={heading} tabindex="-1" class="sr-only">{headingTitle}</h1>
    {#if isStripShown && turner.isPastEnd}
      {@render upNext(true)}
    {:else if !isOffPages}
      {#if chrome.floats}
        <ReaderBarShade isShown={showsBars} />
      {/if}
      <header
        bind:offsetHeight={commandBarHeight}
        inert={isTryingPreset || areBarsAway}
        class={[
          "absolute transition-all motion-reader:duration-fade motion-reader:ease-out android:motion-reader:ease-effects",
          barTiming,
          chrome.isCommandBar
            ? "inset-x-none inset-bs-none"
            : chrome.spans
              ? "inset-x-none inset-bs-none"
              : chrome.isOnIpad
                ? "inset-s-reader-side-start inset-e-reader-side-end inset-bs-reader-bar-top"
                : "inset-s-reader-bar-start inset-e-reader-bar-end inset-bs-reader-bar-top expanded:inset-s-reader-side-start expanded:inset-e-reader-side-end expanded:inset-bs-md android:expanded:inset-bs-reader-bar-top-wide",
          returnPage !== undefined && "landscape:z-10",
          showsOutsideNotice && isStripShown && !isOverlayOpen && "z-10",
          platform === "android" &&
            (headerSpansStatusBar
              ? "reader-header-status-clip"
              : "reader-floating-header-status-clip"),
          !showsBars &&
            "pointer-events-none opacity-0 android:reader-header-raised",
        ]}
        {...controlEvents}
        {@attach entrance.bar}
        {@attach keepsToastsBelowTopBar}
        {@attach keepsNoticesOffBar(showsBars && !isTryingPreset)}
      >
        <SharedTooltips isShared={platform === "android" && chrome.isOnPhone}>
          <ReaderTopBar
            {seriesHref}
            backHref={wayBack.href}
            backLabel={wayBack.label}
            goesBackToSeries={leadsBackToSeries(wayBack)}
            onBack={() => {
              void leaveReader();
            }}
            isInLibrary={book.isInLibrary}
            {platform}
            seriesTitle={named.seriesTitle}
            bookTitle={named.title}
            {pageNumber}
            {pageCount}
            showsPageCount={look.showsPageCount}
            quickSettings={isStrip ? undefined : quickSettings}
            {more}
            {isSettingsOpen}
            {areShortcutsOpen}
            bookmark={bookmarks === null
              ? null
              : {
                  label:
                    spread.length > 1
                      ? m.reader_bookmark_pages()
                      : m.reader_bookmark(),
                  isPressed: isBookmarked,
                  isPending: bookmarkSession?.isPending(spread) === true,
                  endSettle:
                    settledBookmark === bookmarkView
                      ? () => {
                          settledBookmark = undefined;
                        }
                      : undefined,
                }}
            isProgressLocked={lockedProgress !== undefined}
            {isJumpOpen}
            onJump={book.isInLibrary
              ? (event: MouseEvent) => {
                  act("jump");
                  panelTakesFocus = isPressedWithoutTouch(event);
                }
              : undefined}
            onBookmark={toggleBookmark}
            onShortcuts={() => {
              act("shortcuts");
            }}
            onSettings={(event: MouseEvent) => {
              panelTakesFocus = isPressedWithoutTouch(event);
              openSettings(!isSettingsOpen);
            }}
            onFullScreen={() => {
              act("fullScreen");
            }}
          />
        </SharedTooltips>
        {#if showsOutsideNotice}
          <div
            class={[
              "absolute inset-bs-full mbs-md android:mbs-sm",
              outsideNoticePlace,
            ]}
            style:--reader-bars-height="{commandBarHeight + footerHeight}px"
          >
            <OpenedOutsideLibrary
              {platform}
              isAnnounced={isOutsideAnnounced}
              onAddFolder={platform === "android"
                ? () => {
                    folderAdding?.add();
                  }
                : undefined}
            />
          </div>
        {/if}
      </header>
      {#if autoScroll !== "off" && !controls.isShown && !previewingSettings}
        <AutoScrollBar
          bind:this={autoScrollBar}
          speed={scrollSpeed}
          chapterProgress={stripProgress}
          {isBesidePanel}
          isPaused={autoScroll === "paused"}
          isTouch={!isPointer(platform)}
          onToggle={toggleAutoScroll}
          onSlower={() => {
            settings.changeSpeed(slowerSpeed(settings.speed));
          }}
          onFaster={() => {
            settings.changeSpeed(fasterSpeed(settings.speed));
          }}
          onStop={stopAutoScroll}
          onReturnFocus={() => {
            heading?.focus();
          }}
          onSpeed={openSpeed}
        />
      {/if}
      {#if hasEdgeSlider}
        <div
          inert={isTryingPreset || areBarsAway}
          class={[
            "transition-opacity motion-reader:duration-fade motion-reader:ease-out android:motion-reader:ease-effects",
            barTiming,
            !showsBars && "pointer-events-none opacity-0",
          ]}
          style:--reader-title-height="{commandBarHeight}px"
          {...controlEvents}
          {@attach entrance.bar}
        >
          <StripScrubber
            progress={stripProgress}
            {isBesidePanel}
            shown={turner.shown}
            count={pageCount}
            position={look.showsPageCount
              ? spreadPosition(spread, pageCount)
              : undefined}
            onScrub={(along: number) => {
              soughtPage = strip?.pageAlong(along);
              strip?.scrubTo(along);
            }}
            onSeek={(index: number) => {
              soughtPage = index;
              turner.goTo(index);
            }}
            pageAlong={(along: number) =>
              strip?.pageAlong(along) ?? turner.shown}
            onSliderHeld={(isHeld: boolean) => {
              isSliderHeld = isHeld;
            }}
          />
        </div>
      {/if}
      <div
        bind:clientHeight={footerHeight}
        data-reader-bottom-bar
        class={[
          "absolute transition-all motion-reader:duration-fade motion-reader:ease-out android:motion-reader:ease-effects",
          barTiming,
          bottomPlace,
          (chrome.floats || chrome.isOnAndroidTablet) && "pointer-events-none",
          !showsBars &&
            "pointer-events-none opacity-0 android:translate-y-full",
        ]}
        inert={coversPage || isTryingPreset || areBarsAway}
        {...controlEvents}
        {@attach entrance.bar}
        {@attach makesToastRoom}
        {@attach keepsNoticesOffBar(
          showsBars && !coversPage && !isTryingPreset,
        )}
      >
        <ReaderPanel
          pages={book.pages}
          shown={turner.shown}
          {spread}
          {spreads}
          previous={named.previous}
          next={named.next}
          direction={reading.direction}
          quickSettings={isStrip ||
          chrome.isOnAndroidTablet ||
          !hasRoomForQuickSettings ||
          (isSettingsOpen && chrome.settingsReplaceQuickOnes)
            ? undefined
            : quickSettings}
          isBlank={blanksPages}
          showsPreviews={smartFeatures.showsPagePreviews}
          showsPageCount={look.showsPageCount}
          isShown={showsBars}
          hidesSlider={hasEdgeSlider}
          returnToPage={returnFromPanel}
          onPlay={isStrip ? startAutoScroll : undefined}
          secondsLeft={book.secondsPerPage === null ||
          !smartFeatures.showsTimeLeft
            ? undefined
            : (pageCount - turner.shown) * book.secondsPerPage}
          timeLeftIn={bookKindName(book)}
          onSeek={(index: number) => {
            jumpTo(index);
          }}
          onSliderHeld={(isHeld: boolean) => {
            isSliderHeld = isHeld;
          }}
        />
      </div>
    {/if}
    {#if look.showsPageCount && restingCount !== undefined && !showsBars && autoScroll === "off"}
      <div
        aria-hidden="true"
        class={[
          "pointer-events-none absolute inset-x-none flex justify-center",
          countLook.place,
          chrome.hasFullHeightSidePanel && panelRoom,
        ]}
        style:translate={sheetHeight > 0
          ? `0 -${String(sheetHeight)}px`
          : undefined}
      >
        <span data-reader-resting-count class={countLook.pill}>
          {#if countLook.wording === "bookAndPage"}
            <BookAtPage
              title={named.title}
              page={pageNumber}
              count={pageCount}
            />
          {:else}
            {restingCount}
          {/if}
        </span>
      </div>
    {/if}
    {#if isPagePanning || isZoomedIn(shownZoom)}
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-x-none inset-bs-reader-zoom-badge flex justify-center"
      >
        <span data-reader-zoom class={zoomPillLook(platform, chrome.width)}>
          {isPointer(platform)
            ? m.reader_zoom_key_to_fit({
                percent: percent.format(shownZoom),
                key: usesCommandKey(platform)
                  ? m.reader_key_command_mac({ key: "0" })
                  : m.reader_key_command({ key: "0" }),
              })
            : m.reader_zoom_tap_to_fit({
                percent: percent.format(shownZoom),
              })}
        </span>
      </div>
    {/if}
    {#if book.isInLibrary}
      <JumpToBook
        isOpen={isJumpOpen}
        takesFocus={panelTakesFocus}
        focusWithoutTrigger={focusShownHeading}
        {book}
        seriesTitle={named.seriesTitle}
        currentPage={turner.shown + 1}
        showsPageCount={look.showsPageCount}
        onClose={() => {
          openJump(false);
        }}
      />
    {/if}
    {#if panelExport !== undefined && canExportPanel && panelExport.current === turner.shown && panelExport.generation === book.generation}
      <PanelExportDialog
        bind:this={panelDialog}
        {...panelExport}
        isOpen={isPanelExportOpen}
        canSave={panelCapabilities.save}
        canShare={panelCapabilities.share}
        onClose={closePanelExport}
        onClosed={() => {
          panelExport = undefined;
        }}
        onSaved={sayPanelSaved}
        onOldFileGone={sayOldFileGone}
        onReturnFocus={() => {
          moreMenu?.focusTrigger();
        }}
      />
    {/if}
    <JumpToPage
      isOpen={isPageJumpOpen}
      isDark={look.controls === "dark"}
      {pageCount}
      onJump={jumpByNumber}
      onClose={closePageJump}
      onReturnFocus={(outcome) => {
        if (outcome === "jumped") {
          heading?.focus({ preventScroll: true });
        } else {
          moreMenu?.focusTrigger();
        }
      }}
    />
    {#if isStripFoundDue && !isOverlayOpen}
      <StripFoundCard
        onChange={() => {
          seeStripFound();
          openSettings(true);
          void tick().then(() => {
            document.querySelector<HTMLElement>("[data-reading-mode]")?.focus();
          });
        }}
        onDone={seeStripFound}
      />
    {:else if showsReaderGuide}
      <ReaderGuide
        {isStrip}
        direction={reading.direction}
        zones={look.tapZones}
        customZones={look.customTapZones}
        isTouch={!isPointer(platform)}
        onDone={closeReaderGuide}
      />
    {/if}
    <ReadingSettings
      takesFocus={panelTakesFocus}
      focusWithoutTrigger={focusShownHeading}
      onRotate={isOffPages || blanksPages ? undefined : rotatePage}
      isOpen={isSettingsOpen}
      bookmarks={bookmarkSession !== null && !screenshotMode.isOn && !isOffPages
        ? bookmarkNotes
        : undefined}
      onReaderHeight={(height: number) => {
        settingsHeight = height;
      }}
      onReturnToPage={() => {
        heading?.focus({ preventScroll: true });
      }}
      {settings}
      {reading}
      seriesTitle={named.seriesTitle}
      {canUseMyPace}
      progressLock={{
        savedPage: lockedProgress?.shown,
        onToggle: toggleProgressLock,
      }}
      onClose={() => {
        openSettings(false);
      }}
      {orientation}
    />
    <KeyboardShortcuts
      isOpen={areShortcutsOpen}
      isInLibrary={book.isInLibrary}
      backLabel={wayBack.genericLabel}
      {platform}
      onClose={() => {
        openShortcuts(false);
      }}
    />
    <AutoScrollSpeedSheet
      isOpen={isSpeedOpen}
      {settings}
      seriesTitle={named.seriesTitle}
      onClose={closeSpeed}
      onReturnFocus={returnFocusFromSpeed}
    />
    {#if showsModeBar}
      <div
        class={[
          "pointer-events-none absolute inset-s-none inset-be-reader-bar-bottom flex justify-center ps-series-bar-start pe-series-bar-end",
          isBesidePanel ? "inset-e-reader-side-panel" : "inset-e-none",
        ]}
        style:margin-bottom="{guidanceOffset}px"
        inert={coversPage}
      >
        <div
          bind:clientHeight={guideHeight}
          class="pointer-events-auto min-inline-none"
          {@attach staysUnderPointer}
        >
          <GuidedPanelBar
            bind:exit={guideExit}
            direction={reading.direction}
            previousLabel={turnLabel("previous")}
            nextLabel={turnLabel("next")}
            status={modeStatus}
            isCount={partCount > 0}
            position={look.showsPageCount
              ? spreadPosition([turner.shown], pageCount)
              : undefined}
            label={pageMode === "split"
              ? m.reader_split_spread()
              : m.reader_guided_panels()}
            onExit={fullPage}
            onTurn={turnBy}
          />
        </div>
      </div>
    {/if}
    {#if !book.isInLibrary && platform === "android"}
      <OpenedFolderAdding
        bind:this={folderAdding}
        {notices}
        usesStandIns={screenshotMode.isOn}
        onAdded={() => {
          isOpenedFolderAdded = true;
          heading?.focus({ preventScroll: true });
        }}
      />
    {/if}
    <p role="status" class="sr-only">{announced}</p>
  </main>
</ReaderBackSwipe>
