<script lang="ts">
  import {
    CircleAlert,
    CircleCheck,
    FolderOpen,
    RefreshCw,
  } from "@lucide/svelte";
  import { onDestroy, onMount, type Snippet, tick, untrack } from "svelte";
  import { MediaQuery, SvelteSet } from "svelte/reactivity";
  import { leavingToShow } from "#lib/page/own-excursions.ts";

  import { beforeNavigate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";

  import { getAnimationsSetting } from "#lib/appearance/animations.svelte.ts";
  import { assertNever } from "#lib/assert-never.ts";
  import {
    type AdultContent,
    type AdultTreatment,
    commands,
    type LibraryCategory,
    type LibraryFilterChoices,
    type LibraryFolder,
    type LibraryGrouping,
    type LibraryListing,
    type LibrarySection,
    type LibrarySeries,
    type LibraryTab as KeptTab,
    type LibraryTabId,
    type LibraryView,
    type LibraryWriter,
    type MissingFolder,
  } from "#lib/ipc/bindings.ts";
  import { Presses } from "#lib/page/presses.svelte.ts";
  import { askMissingFolders } from "#lib/library/missing-folders.ts";
  import { readAllFolders } from "#lib/library/library-folders.svelte.ts";
  import { addFolderKeepingResult } from "#lib/library/add-folder.ts";
  import ActiveFilters from "#lib/library/ActiveFilters.svelte";
  import AddFolderButton from "#lib/library/AddFolderButton.svelte";
  import { relocateMissingFolder } from "#lib/library/relocate-missing-folder.ts";
  import { CountFailures } from "#lib/library/count-failures.svelte.ts";
  import { categorySource } from "#lib/library/category-source.svelte.ts";
  import CategoryTabs from "#lib/library/CategoryTabs.svelte";
  import { TAB_ROW_ROOM } from "#lib/library/category-tabs-look.ts";
  import {
    KnownLibraryTabs,
    type TabsReading,
  } from "#lib/library/known-library-tabs.ts";
  import FindFolderSheet from "#lib/library/FindFolderSheet.svelte";
  import { type CoverUrl, coverUrl } from "#lib/library/cover-url.ts";
  import { holdCoversPlace } from "#lib/library/covers-place.ts";
  import type { SeriesMenuActions } from "#lib/library/series-menu.ts";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import FilterAndSort from "#lib/library/FilterAndSort.svelte";
  import LibraryMore from "#lib/library/LibraryMore.svelte";
  import { ADULT_CONTENT_UNREAD } from "#lib/library/adult-content.ts";
  import FilterPanel from "#lib/library/FilterPanel.svelte";
  import LibraryReadingOrderOffer from "#lib/library/LibraryReadingOrderOffer.svelte";
  import { folderOrderOffers } from "#lib/library/folder-order-offers.ts";
  import { FolderAdding } from "#lib/library/folder-adding.svelte.ts";
  import {
    CORE_FOLDER_SCANS,
    followFolderScans,
  } from "#lib/library/folder-scans.ts";
  import FolderNotice from "#lib/library/FolderNotice.svelte";
  import ContinueRow from "#lib/library/ContinueRow.svelte";
  import { ContinueBooks } from "#lib/library/continue-books.ts";
  import CoverSkeletons from "#lib/library/CoverSkeletons.svelte";
  import {
    actionOffered,
    type EmptyActionKind,
    type EmptyCause,
    emptyCauseOf,
    keepsListChrome,
    narrowsLibrary,
  } from "#lib/library/empty-cause.ts";
  import EmptyTab from "#lib/library/EmptyTab.svelte";
  import { LibraryPlace, setLibraryPlace } from "#lib/library/library-place.ts";
  import { isSameValue } from "#lib/library/same-value.ts";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import {
    getLibraryReturn,
    GroupKeepers,
    KeptSections,
    type KeepGroup,
    type LibraryScreen,
  } from "#lib/library/library-return.ts";
  import { FoldersWait } from "#lib/library/folders-wait.ts";
  import { SkeletonDelay } from "#lib/library/skeleton-delay.svelte.ts";
  import { defaultLibraryView, viewDrawn } from "#lib/library/library-view.ts";
  import { showsCountUnderCover } from "#lib/library/series-count-line.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { FolderCardsPhone } from "#lib/library/folder-cards-phone.svelte.ts";
  import { FolderFinder } from "#lib/library/folder-finder.svelte.ts";
  import FolderCard from "#lib/library/FolderCard.svelte";
  import { manyFoldersCardOf } from "#lib/library/missing-folder-card.ts";
  import { MANY_FOLDERS_NOTICE_ID } from "#lib/library/many-folders.ts";
  import MissingFolderCard from "#lib/library/MissingFolderCard.svelte";
  import {
    type ArrangedFolders,
    dismissForThisVisit,
    type MissingFolderActions,
    MissingFolderNotices,
  } from "#lib/library/missing-folder-notices.ts";
  import RemoveFolderDialog from "#lib/library/RemoveFolderDialog.svelte";
  import RemoveFromLibraryDialog from "#lib/library/RemoveFromLibraryDialog.svelte";
  import {
    noteRemoval,
    seriesAmong,
    seriesTargets,
  } from "#lib/library/removal-notice.ts";
  import { RemovalQuestion } from "#lib/library/removal-question.svelte.ts";
  import { rescanFolderReportingFailure } from "#lib/library/rescan-folder.ts";
  import {
    type AdultSeen,
    filtersOn,
    tagChoice,
    withoutFilters,
    NEW_LIBRARY_LISTING,
    NO_FILTER_CHOICES,
  } from "#lib/library/library-listing.ts";
  import type {
    ListSeries,
    ReadFirstSeries,
  } from "#lib/library/library-series.svelte.ts";
  import {
    ALL_SERIES,
    LibraryTab,
    showsCategoryTabs,
  } from "#lib/library/library-tab.svelte.ts";
  import {
    type ArrangedTab,
    arrangedTabs,
    NEW_LIBRARY_TABS,
    showsTabs,
    tabKey,
  } from "#lib/library/library-tabs.ts";
  import {
    countOf,
    sectionOf,
    type TabPage,
  } from "#lib/library/tab-page.svelte.ts";
  import { TabPages } from "#lib/library/tab-pages.svelte.ts";
  import { PagerPlace } from "#lib/library/pager-place.svelte.ts";
  import { WholeTabPicking } from "#lib/library/whole-tab-picking.ts";
  import { UnfilteredCounts } from "#lib/library/unfiltered-counts.svelte.ts";
  import FastScroll from "#lib/library/FastScroll.svelte";
  import NoMatches from "#lib/library/NoMatches.svelte";
  import SeriesCount from "#lib/library/SeriesCount.svelte";
  import { seriesCountText } from "#lib/library/series-count-text.ts";
  import SeriesCovers from "#lib/library/SeriesCovers.svelte";
  import SeriesGroup from "#lib/library/SeriesGroup.svelte";
  import { StoredChoice } from "#lib/library/stored-choice.svelte.ts";
  import { CoversArrive } from "#lib/library/covers-arrive.ts";
  import { CoversMakeWay } from "#lib/library/covers-make-way.ts";
  import { sideOf, TabArrival } from "#lib/library/tab-arrival.ts";
  import { pagesAlong, swipesBetweenTabs } from "#lib/library/tab-swipe.ts";
  import LabelSeriesDialog from "#lib/library/LabelSeriesDialog.svelte";
  import EditDetailsDialog from "#lib/series/EditDetailsDialog.svelte";
  import type { EditedSeries } from "#lib/series/edited-series.ts";
  import LinuxSelectionBar from "#lib/library/LinuxSelectionBar.svelte";
  import MacSelectionActions from "#lib/library/MacSelectionActions.svelte";
  import IosSelectionActions from "#lib/library/IosSelectionActions.svelte";
  import LibrarySelectionActions from "#lib/library/LibrarySelectionActions.svelte";
  import { selectionReveal } from "#lib/library/selection-reveal.ts";
  import LibrarySelectionHeader from "#lib/library/LibrarySelectionHeader.svelte";
  import { selectionActions } from "#lib/library/selection-actions.ts";
  import {
    type LabelsFrom,
    setSeriesSelection,
  } from "#lib/library/series-selection.ts";
  import { Selection } from "#lib/page/selection.svelte.ts";
  import { endsOnBack } from "#lib/page/ends-on-back.svelte.ts";
  import type { SeriesId } from "#lib/series/series-id.ts";
  import ViewOptions from "#lib/library/ViewOptions.svelte";
  import type { ListState } from "#lib/paging/paged-list.svelte.ts";
  import { holdScrollTop } from "#lib/navigation/hold-scroll.ts";
  import { itemsDrawnIn } from "#lib/virtual-grid/drawn-items.ts";
  import { onceLetGo } from "#lib/virtual-grid/fingers.ts";
  import { jumpToTop } from "#lib/virtual-grid/go-to-top.ts";
  import { sendingNewest } from "#lib/navigation/newest-call.ts";
  import { focusPageHeading } from "#lib/navigation/page-heading.ts";
  import { choiceFailures } from "#lib/library/choice-failures.ts";
  import { noticeFolderFindFailure } from "#lib/library/folder-find-failure.ts";
  import { shownFolderName } from "#lib/library/shown-folder-name.ts";
  import { folderShown, showLibraryFolder } from "#lib/page/show-file.ts";
  import {
    MAY_LAPSE,
    noticeFailure,
    noticeFailureOf,
    noticeIfFailed,
  } from "#lib/notices/notice-failure.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { offerLibraryUndo } from "#lib/notices/offer-library-undo.ts";
  import { keepFocusThrough } from "#lib/page/kept-focus.svelte.ts";
  import { holdPhoneForm } from "#lib/page/phone-form.svelte.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { PickingWidth } from "#lib/page/picking-width.ts";
  import {
    hasTopTabBar,
    isPhone,
    isPointer,
    phoneOf,
  } from "#lib/page/platform.ts";
  import { FoldingBar } from "#lib/page/folding-bar.svelte.ts";
  import {
    ANDROID_PINNED_HEAD,
    IPAD_PINNED_HEAD,
    foldsBarActionsIntoMore,
    type PinnedRow,
  } from "#lib/page/top-bar.ts";
  import { watchHeadingUnderBar } from "#lib/page/title-under-bar.ts";
  import { emptyPageWidth, phoneAction } from "#lib/page/action-group.ts";
  import { commandBarLook } from "#lib/page/command-bar-look.ts";
  import { NewestRead } from "#lib/page/newest-read.ts";
  import { getNeedsAttention } from "#lib/problems/needs-attention.svelte.ts";
  import NeedsAttentionBarButton from "#lib/problems/NeedsAttentionBarButton.svelte";
  import NeedsAttentionDot from "#lib/problems/NeedsAttentionDot.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { isCoreFailure } from "#lib/errors/core-failure.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { touchResponse } from "#lib/haptics/touch-response.ts";
  import { deviceKindOf } from "#lib/first-launch/device.ts";
  import {
    isPhoneOnItsSide,
    MAC_INSPECTOR_QUERY,
    WindowWidth,
  } from "#lib/page/breakpoints.ts";
  import { EMPTY_ACTION_GAP } from "#lib/page/empty-action.ts";
  import EmptyState from "#lib/page/EmptyState.svelte";
  import { m } from "#lib/paraglide/messages.js";
  import CollectionHeading from "#lib/screenshot-mode/CollectionHeading.svelte";
  import { offersNameEditing } from "#lib/screenshot-mode/name-editing.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { shownListing } from "#lib/screenshot-mode/shown-listing.ts";
  import {
    folderStandIn,
    OWN_NAME,
    standInCategory,
    tagStandIn,
    writerStandIn,
  } from "#lib/screenshot-mode/stand-ins.ts";
  import LibrarySearchEntry from "#lib/search/LibrarySearchEntry.svelte";
  import { shortcut } from "#lib/shortcut.ts";

  import UpdateBanner from "#lib/updates/UpdateBanner.svelte";
  import {
    offersUpdateCheck,
    updateCheckForApp,
  } from "#lib/updates/update-check.svelte.ts";

  import type { PageProps } from "./$types";
  import LibraryWhatsNew from "#lib/whats-new/LibraryWhatsNew.svelte";
  import { navigateTo } from "#lib/navigation/navigate-to.ts";

  let { data }: PageProps = $props();

  interface CoversLook {
    readonly coverUrl: CoverUrl;
    readonly view: LibraryView;
    readonly usesStandIns: boolean;
    readonly adultTreatment: AdultTreatment;
    readonly isInactive?: boolean;
    readonly onColumns?: (columns: number) => void;
    readonly onMostThatFit?: (most: number) => void;
    readonly menu?: SeriesMenuActions;
  }

  const seriesGrid: Snippet<[TabPage, CoversLook]> = pageCovers;

  const TRY_AGAIN_ICON_SIZE = 16;
  const ANDROID_TRY_AGAIN_ICON_SIZE = 20;
  const LIBRARY_EMPTY_STATE =
    "android:max-medium:-mbe-xl android:max-medium:px-sm android:*:data-[slot=empty-description]:max-inline-empty-phone";
  const FILTER_PANEL_ID = "library-filter";
  const ALL_TAB: LibraryTabId = { kind: "all" };
  const BESIDE_PHONE_TABS = 1;
  const PAGE_STRIDE = "100% + var(--spacing-pager-gap)";
  const PAGE_INSET = "pe-page-end max-medium:ps-page-start medium:ps-gutter";
  const PAGE_BLEED = "-me-page-end max-medium:-ms-page-start medium:-ms-gutter";
  const COVERS_GAP =
    "mbs-lg medium:not-android:mbs-xl android:max-medium:mbs-sm";
  const COVERS_GAP_UNDER_FILTERS = "mbs-lg medium:mbs-xl android:mbs-sm";

  const libraryReturn = getLibraryReturn();
  const groupKeepers = new GroupKeepers();
  const skeleton = new SkeletonDelay();
  if (libraryReturn.wasLeft) {
    skeleton.dueNow();
  }
  const animations = getAnimationsSetting();
  const screenshotMode = getScreenshotMode();
  const returnedTo = untrack(() => {
    const screen = libraryReturn.screen;
    return page.state.libraryTag === undefined &&
      screen?.usesStandIns === screenshotMode.isOn
      ? screen
      : undefined;
  });
  const keptSections = new KeptSections(returnedTo);
  const continueReading = new ContinueBooks(keptSections.takeContinueRow());
  const pagerPlace = new PagerPlace();
  const tabMotion = new AndroidMotion("navigation");
  const pickingMotion = new AndroidMotion("navigation", new PickingWidth());
  const tabArrival = new TabArrival();
  const coversMakeWay = new CoversMakeWay();
  const coversArrive = new CoversArrive(tabMotion, {
    isDue: untrack(
      () => !libraryReturn.wasLeft || page.state.libraryTag !== undefined,
    ),
  });
  const place = new LibraryPlace(returnedTo?.place);
  setLibraryPlace(place);
  const needsAttention = getNeedsAttention();
  const showsAttentionDot = $derived(
    !isPointer(data.appInfo.platform) && needsAttention.problems.length > 0,
  );
  const listing = new StoredChoice<LibraryListing>(
    {
      read: () => commands.libraryListing(),
      store: (chosen: LibraryListing) => commands.setLibraryListing(chosen),
      fallback: NEW_LIBRARY_LISTING,
    },
    choiceFailures(getNotices()),
    returnedTo?.listing,
  );
  const view = new StoredChoice<LibraryView>(
    {
      read: () => commands.libraryView(),
      store: (chosen: LibraryView) => commands.setLibraryView(chosen),
      fallback: defaultLibraryView(untrack(() => data.appInfo.platform)),
    },
    choiceFailures(getNotices()),
    returnedTo?.view,
  );
  const adultContent = new StoredChoice<AdultContent>(
    {
      read: () => commands.libraryAdultContent(),
      store: (chosen: AdultContent) => commands.setLibraryAdultContent(chosen),
      fallback: ADULT_CONTENT_UNREAD,
    },
    choiceFailures(getNotices()),
    returnedTo?.adultContent,
  );
  const tab = new LibraryTab();
  let categories = $state<readonly LibraryCategory[]>(
    returnedTo?.categories ?? [],
  );
  let keptTabs = $state<readonly KeptTab[]>(
    returnedTo?.tabs ?? NEW_LIBRARY_TABS,
  );
  let categoriesReading = $state<TabsReading>("pending");
  let keptTabsReading = $state<TabsReading>("pending");
  const areTabsSettled = $derived(
    categoriesReading !== "pending" && keptTabsReading !== "pending",
  );
  const areTabsRead = $derived(
    categoriesReading === "read" && keptTabsReading === "read",
  );
  const knownTabs = new KnownLibraryTabs();
  const areTabsExpected = knownTabs.areExpected;
  const shownCategories = $derived(
    screenshotMode.isOn ? categories.map(standInCategory) : categories,
  );
  const shownTabs = $derived(
    arrangedTabs(keptTabs, shownCategories).filter(({ isHidden }) => !isHidden),
  );
  let filterChoices = $state<LibraryFilterChoices>(
    returnedTo?.filterChoices ?? NO_FILTER_CHOICES,
  );
  let folders = $state<readonly LibraryFolder[]>(returnedTo?.folders ?? []);
  holdPhoneForm("uprightAndroidTablet");
  const androidPhone = new AndroidPhone();
  const groupBy = $derived<LibraryGrouping>(
    view.reading.kind === "read"
      ? viewDrawn(
          view.reading.value,
          androidPhone.isOn && !androidPhone.isTablet,
        ).groupBy
      : "none",
  );
  let writers = $state<readonly LibraryWriter[]>(returnedTo?.writers ?? []);
  let libraryChanges = $state(0);
  const groups = $derived(groupsBy(groupBy));
  const tabsShown = $derived(
    groupBy === "none" &&
      showsTabs(shownTabs) &&
      (view.reading.kind !== "read" || view.reading.value.showsCategoryTabs),
  );
  const chosenArrangedTab = $derived(
    tabsShown
      ? shownTabs.find(({ id }) => tabKey(id) === tab.chosen)
      : undefined,
  );
  const chosenTab = $derived(chosenArrangedTab?.id);
  const chosenTabKey = $derived(
    chosenTab === undefined ? ALL_SERIES : tabKey(chosenTab),
  );
  const countFailures = new CountFailures((error) => {
    reportError(error);
  });
  $effect(() => {
    countFailures.settle();
  });
  onDestroy(() => {
    countFailures.stop();
  });
  const presses = new Presses();
  const untilCoversMayMove = (): Promise<void> => presses.over();
  const pages = new TabPages(
    listedBy,
    (error, listShown) => {
      countFailures.hold(error, listShown);
    },
    returnedTo?.pages,
    {
      untilMovable: untilCoversMayMove,
      untilShowable: () => foldersWait.untilOver(),
    },
  );
  const chosenPage = $derived(pages.of(chosenTab ?? ALL_TAB));
  const pagerSlots = $derived.by(() => {
    const chosenAt = pages.held.findIndex(({ key }) => key === chosenTabKey);
    return pages.held.map(({ key, page }, at) => ({
      key,
      page,
      offset: at - chosenAt,
    }));
  });
  const library = $derived(chosenPage.series);
  const seriesCount = $derived(chosenPage.count);
  const notices = getNotices();
  let hiddenSeries = $state(returnedTo?.hiddenSeries ?? 0);
  const folderCardsPhone = new FolderCardsPhone();
  const foldersWait = new FoldersWait(skeleton);
  if (libraryReturn.wasLeft || !folderCardsPhone.isOn) {
    foldersWait.end();
  }
  let missingFolders = $state<readonly MissingFolder[]>(
    returnedTo?.missingFolders ?? [],
  );
  let hasAskedForFolders = $state(returnedTo !== undefined);
  let folderAsksOpen = $state(0);
  let unlinking = $state<LibraryFolder | undefined>();
  let unlinkingBooks = $state<number | undefined>();
  let sharePickerOpener: HTMLElement | undefined;
  const folderHandlers: MissingFolderActions = {
    showAnyway: ({ folder }) => {
      void commands
        .showMissingLibraryFolder(folder.id, true)
        .then((shown) => {
          noticeIfFailed(
            notices,
            shown,
            m.missing_show_failed({
              name: shownFolderName(folder, screenshotMode.isOn),
            }),
            MAY_LAPSE,
          );
        })
        .then(loadMissingFolders);
    },
    hide: ({ folder }) => {
      void commands
        .showMissingLibraryFolder(folder.id, false)
        .then((hidden) => {
          noticeIfFailed(
            notices,
            hidden,
            m.missing_hide_failed({
              name: shownFolderName(folder, screenshotMode.isOn),
            }),
            MAY_LAPSE,
          );
        })
        .then(loadMissingFolders);
    },
    find: (missing, opener) => {
      folderFinder.find(missing);
      sharePickerOpener =
        androidPhone.isOn && folderFinder.isChoosingFolder(missing.folder.id)
          ? opener
          : undefined;
    },
    unlink: ({ folder }) => {
      unlinking = folder;
      unlinkingBooks = undefined;
      void commands.libraryFolderBookCount(folder.id).then((books) => {
        unlinkingBooks = books.status === "ok" ? books.data : undefined;
      });
    },
    signIn: (missing) => {
      void signInTo(missing);
    },
    tryAgain: readAgain,
    showFolder: ({ folder }) => {
      void showOnce(folder);
    },
  };
  const opening = new SvelteSet<LibraryFolder["id"]>();

  async function showOnce(folder: LibraryFolder): Promise<void> {
    if (opening.has(folder.id)) {
      return;
    }
    opening.add(folder.id);
    try {
      await showLibraryFolder(
        { id: folder.id, name: shownFolderName(folder, screenshotMode.isOn) },
        notices,
      );
    } finally {
      opening.delete(folder.id);
    }
  }
  const folderNotices = new MissingFolderNotices(
    notices,
    folderHandlers,
    showNeedsAttention,
    () => folderCardsPhone.isOn,
  );
  const cardedFolders = $derived<ArrangedFolders>(
    folderCardsPhone.isOn
      ? folderNotices.arrange(missingFolders)
      : { own: [], together: [] },
  );
  const hasFolderCards = $derived(
    cardedFolders.own.length > 0 || cardedFolders.together.length > 0,
  );

  function showNeedsAttention(): void {
    needsAttention.show();
  }

  function dismissFolderCards(
    noticeId: string,
    missing: readonly MissingFolder[],
  ): void {
    if (focusedFolderNoticeId() === noticeId) {
      focusPageHeading({ preventScroll: true });
    }
    dismissForThisVisit(missing);
    missingFolders = [...missingFolders];
  }

  const folderFinder = new FolderFinder(relocateMissingFolder, {
    onError: (error) => {
      noticeFolderFindFailure(notices, error);
    },
    onShareStillUnreachable: (missing) => {
      folderNotices.stillFailing(missing);
    },
    onShareBack: (missing) => {
      folderNotices.back(missing, screenshotMode.isOn);
    },
    onSettled: () => needsAttention.refresh(),
  });

  function returnFocusFromSharePicker(event: Event): void {
    const opener = sharePickerOpener;
    sharePickerOpener = undefined;
    if (opener === undefined) {
      return;
    }
    event.preventDefault();
    void tick().then(() => {
      if (opener.isConnected) {
        opener.focus({ preventScroll: true });
      } else {
        returnFocusFromNotice();
      }
    });
  }

  async function signInTo(missing: MissingFolder): Promise<void> {
    const signedIn = await commands.signInToLibraryFolder(missing.folder.id);
    if (signedIn.status === "error" && !isCoreFailure(signedIn.error)) {
      reportError(signedIn.error);
      return;
    }
    const outcome = signedIn.status === "error" ? "failed" : signedIn.data;
    switch (outcome) {
      case "signedIn":
        folderNotices.back(missing, screenshotMode.isOn);
        readAgain(missing);
        return;
      case "cancelled":
        return;
      case "failed":
        folderNotices.stillFailing(missing);
        return;
      default:
        assertNever(outcome);
    }
  }

  function readAgain({ folder }: MissingFolder): void {
    void rescanFolderReportingFailure(folder.id)
      .then((rescanned) => {
        noticeIfFailed(
          notices,
          rescanned,
          m.library_rescan_failed({
            name: shownFolderName(folder, screenshotMode.isOn),
          }),
          MAY_LAPSE,
        );
      })
      .then(loadMissingFolders);
  }

  function focusedFolderNoticeId(): string | undefined {
    return document.activeElement?.closest<HTMLElement>(
      "[data-folder-notice-id]",
    )?.dataset.folderNoticeId;
  }

  const folderReads = new NewestRead();
  const hiddenReads = new NewestRead();

  async function loadMissingFolders(): Promise<void> {
    folderAsksOpen += 1;
    try {
      await readMissingFolders();
    } finally {
      hasAskedForFolders = true;
      folderAsksOpen -= 1;
    }
  }

  async function readMissingFolders(): Promise<void> {
    const takesFolders = folderReads.begin();
    const takesHidden = hiddenReads.begin();
    const wasFolderAway = await Promise.all([
      askMissingFolders()
        .then(async (missing) => {
          await untilCoversMayMove();
          const wasAway = isFolderAway;
          if (takesFolders(missing) && missing.status === "ok") {
            showMissing(missing.data);
          }
          return wasAway;
        })
        .finally(() => {
          foldersWait.end();
        }),
      commands.libraryHiddenSeriesCount().then((hidden) => {
        const wasAway = isFolderAway;
        if (takesHidden(hidden) && hidden.status === "ok") {
          hiddenSeries = hidden.data ?? 0;
        }
        return wasAway;
      }),
    ]);
    await listOnceNoneIsAway(wasFolderAway.includes(true));
  }

  function keepsFolderNotice(
    noticeId: string,
    missing: readonly MissingFolder[],
  ): boolean {
    const { together } = folderNotices.arrange(missing);
    if (noticeId === MANY_FOLDERS_NOTICE_ID) {
      return together.length > 0;
    }
    return missing.some(
      (one) => one.folder.id === noticeId && !together.includes(one),
    );
  }

  function showMissing(missing: readonly MissingFolder[]): void {
    const focusedId = focusedFolderNoticeId();
    if (focusedId !== undefined && !keepsFolderNotice(focusedId, missing)) {
      focusPageHeading({ preventScroll: true });
    }
    missingFolders = missing;
    folderNotices.show(missing);
  }

  /** Reads the series of a folder that came back before anything calls the library empty. */
  async function listOnceNoneIsAway(wasFolderAway: boolean): Promise<void> {
    if (wasFolderAway && isEmpty && !isFolderAway) {
      await library.load();
    }
  }

  const showSeries = leavingToShow(commands.showSeriesInFolder, folderShown);

  function showInFolder(series: LibrarySeries): void {
    void showSeries(series.id).then((shown) => {
      noticeIfFailed(notices, shown, m.show_file_failed(), MAY_LAPSE);
    });
  }

  async function showPickedInFolder(): Promise<void> {
    const shown = await Promise.allSettled(
      Array.from(selection.picked, (id) => showSeries(id)),
    );
    let hasFolderFailure = false;
    for (const result of shown) {
      if (result.status === "rejected") {
        reportFailure(result.reason);
        continue;
      }
      if (result.value.status === "error") {
        if (isCoreFailure(result.value.error)) {
          hasFolderFailure = true;
        } else {
          reportFailure(result.value.error);
        }
      }
    }
    if (hasFolderFailure) {
      noticeFailure(notices, m.show_file_failed(), MAY_LAPSE);
    }
  }

  async function unlink(folder: LibraryFolder): Promise<void> {
    unlinking = undefined;
    const removed = await commands.removeLibraryFolder(folder.id);
    noticeIfFailed(
      notices,
      removed,
      m.library_remove_folder_failed({
        name: shownFolderName(folder, screenshotMode.isOn),
      }),
      MAY_LAPSE,
    );
    await loadMissingFolders();
  }
  const selection = new Selection<SeriesId>();
  const revealSelectionActions = $derived(
    selection.isSelecting ? selectionReveal() : undefined,
  );
  endsOnBack(
    () => selection.isSelecting,
    () => {
      selection.end();
    },
  );
  const updateCheck = updateCheckForApp();
  setSeriesSelection(selection);
  let keepsLabels = $state(returnedTo?.keepsLabels ?? false);
  let keepsDetailEdits = $state(returnedTo?.keepsDetailEdits ?? false);
  let editedSeries = $state<EditedSeries | undefined>();
  $effect(() => {
    if (!offersNameEditing(screenshotMode.isOn)) {
      editedSeries = undefined;
    }
  });

  function editDetails(series: LibrarySeries): void {
    editedSeries = {
      id: series.id,
      ...(screenshotMode.isOn ? standInLook : realLook)(series),
    };
  }
  let isLabelling = $state(false);
  let labelsFrom = $state<LabelsFrom>("categories");
  let labelled = $state<SeriesId[]>([]);

  function label(series: SeriesId[], from: LabelsFrom): void {
    labelled = series;
    labelsFrom = from;
    isLabelling = true;
  }
  const adding = new FolderAdding(addFolderKeepingResult, () => notices, {
    orders: folderOrderOffers(),
  });
  onMount(() => followFolderScans(CORE_FOLDER_SCANS, [adding]));

  let isCountWanted = $state(false);
  const fitsInspector = new MediaQuery(MAC_INSPECTOR_QUERY);
  let isFilterOpen = $state(false);
  let filterButton: HTMLElement | null = $state(null);
  let isViewOpen = $state(false);
  let moreTrigger: HTMLElement | null = $state(null);
  const width = new WindowWidth();
  keepFocusThrough(() =>
    [width.current, isPhoneOnItsSide(data.appInfo.platform)].join(" "),
  );
  const isExpanded = $derived(width.current === "expanded");
  const pagesBesideChosen = $derived(
    tabsShown &&
      groups.length === 0 &&
      isPhone(data.appInfo.platform, width.current)
      ? BESIDE_PHONE_TABS
      : 0,
  );
  const isPaging = $derived(pagesBesideChosen > 0);
  const opensOnPaddedGroupHead = $derived(
    androidPhone.isOn && groups.length > 0,
  );
  const isIosPhone = $derived(
    phoneOf(data.appInfo.platform, width.current) === "ios",
  );
  const showsAttentionInBar = $derived(isIosPhone || androidPhone.isOn);
  const isIos = $derived(data.appInfo.platform === "ios");
  const isMac = $derived(data.appInfo.platform === "macos");
  const isLinux = $derived(data.appInfo.platform === "linux");
  const docksFilter = $derived(
    (isMac ? fitsInspector.current : isExpanded) &&
      deviceKindOf(data.appInfo.platform) === "desktop",
  );
  const tryAgainPhone = $derived(
    phoneAction(
      data.appInfo.platform,
      emptyPageWidth(data.appInfo.platform, width.current),
      "other",
    ),
  );
  const foldsIntoMore = $derived(
    foldsBarActionsIntoMore(data.appInfo.platform),
  );
  let headHeight = $state(0);
  const commandsOnTop = $derived(
    commandBarLook(data.appInfo.platform) !== undefined,
  );
  function labelPicked(from: LabelsFrom): void {
    label(selection.picked, from);
  }

  function endSelecting(): void {
    selection.end();
  }

  function markPickedRead(): void {
    void markRead(selection.picked);
  }

  const actionsOnPicked = $derived(
    selectionActions({
      keepsLabels,
      onLabels: labelPicked,
      onMarkRead: markPickedRead,
    }),
  );
  const isDocked = $derived(docksFilter && isFilterOpen);
  const isGridBesidePanel = $derived(isDocked && !isMac && !isLinux);
  const isPageBesidePanel = $derived(isDocked && isLinux);

  function closeFilterPanel(): void {
    isFilterOpen = false;
    filterButton?.focus({ preventScroll: true });
  }

  const chosenListing = $derived(
    listing.reading.kind === "read" ? listing.reading.value : undefined,
  );
  const adultSeen = $derived<AdultSeen>({
    leavesOutAdult:
      screenshotMode.isOn ||
      (adultContent.reading.kind === "read" &&
        adultContent.reading.value.treatment === "hide"),
  });
  const tagName = $derived.by(() => {
    if (!screenshotMode.isOn) {
      return OWN_NAME;
    }
    const aliases = filterChoices.tagAliases;
    return (tag: string) => tagStandIn(tagChoice(tag, aliases));
  });
  let listedTab = $state.raw<ArrangedTab | undefined>();
  let isFilterOn = $state(false);
  const listedTabKey = $derived(
    listedTab === undefined ? ALL_SERIES : tabKey(listedTab.id),
  );

  function listsNothingOn(tabPage: TabPage): boolean {
    const { list } = tabPage.series;
    return list.kind === "loaded" && list.items.length === 0;
  }

  const listsNothing = $derived(listsNothingOn(chosenPage));
  const filtersCount = $derived(
    chosenListing === undefined
      ? 0
      : filtersOn(chosenListing.filter, filterChoices.tagAliases, adultSeen),
  );
  const isListingFiltered = $derived(filtersCount > 0);
  const isPickingOnAndroid = $derived(
    data.appInfo.platform === "android" && selection.isSelecting,
  );
  /** Draws a tablet's covers up to the bar of picking, from beside them, as a margin of their own that changes has the browser lose their place. */
  const drawsCoversUp = $derived(
    isPickingOnAndroid && !androidPhone.isOn && !isListingFiltered,
  );
  const coversGap = $derived(
    isListingFiltered ? COVERS_GAP_UNDER_FILTERS : COVERS_GAP,
  );
  const emptyBesideTabs = $derived(
    shownTabs.filter(({ id }) =>
      pagerSlots.some(
        (slot) =>
          slot.offset !== 0 &&
          slot.key === tabKey(id) &&
          listsNothingOn(slot.page),
      ),
    ),
  );
  const tabsCountedForChosen = $derived<readonly LibraryTabId[]>([
    ...(listsNothing && narrowsLibrary({ listedTab, isFilterOn })
      ? [ALL_TAB]
      : []),
    ...(listsNothing && listedTab !== undefined && listedTabKey !== ALL_SERIES
      ? [listedTab.id]
      : []),
  ]);
  const tabsCountedBeside = $derived<readonly LibraryTabId[]>(
    emptyBesideTabs.length === 0
      ? []
      : [
          ALL_TAB,
          ...(isListingFiltered
            ? emptyBesideTabs
                .map(({ id }) => id)
                .filter((id) => tabKey(id) !== ALL_SERIES)
            : []),
        ],
  );
  const unfilteredCounts = new UnfilteredCounts(
    (tab) => countOf(tab, NEW_LIBRARY_LISTING),
    (error, key) => {
      if (tabsCountedForChosen.some((tab) => tabKey(tab) === key)) {
        const held = pages.held.find((shown) => shown.key === key);
        countFailures.hold(
          error,
          () => held?.page.series.list.kind ?? "loaded",
        );
      }
    },
    returnedTo?.unfilteredCounts,
  );
  const emptyCause = $derived(
    listsNothing
      ? emptyCauseOf({
          listedTab,
          isFilterOn,
          libraryCount: unfilteredCounts.of(ALL_SERIES),
          listedTabCount: unfilteredCounts.of(listedTabKey),
        })
      : undefined,
  );
  const besideCauses = $derived(
    new Map(
      emptyBesideTabs.map((beside) => {
        const key = tabKey(beside.id);
        const cause = emptyCauseOf({
          listedTab: beside,
          isFilterOn: isListingFiltered,
          libraryCount: unfilteredCounts.of(ALL_SERIES),
          listedTabCount: unfilteredCounts.of(key),
        });
        return [key, cause] as const;
      }),
    ),
  );
  function emptyCauseOn(key: string): EmptyCause | undefined {
    return key === chosenTabKey ? emptyCause : besideCauses.get(key);
  }

  const isEmpty = $derived(emptyCause?.kind === "library");
  const isFolderAway = $derived(
    hasFolderCards || folderNotices.isShowing || hiddenSeries > 0,
  );
  let saysEmpty = $state(false);
  $effect.pre(() => {
    if (!isEmpty || isFolderAway) {
      saysEmpty = false;
    } else if (folderAsksOpen === 0) {
      saysEmpty = true;
    }
  });
  const libraryView = $derived(
    view.reading.kind === "read" ? view.reading.value : undefined,
  );
  const looks = $derived<CoversLook>({
    coverUrl,
    view: libraryView ?? defaultLibraryView(data.appInfo.platform),
    usesStandIns: screenshotMode.isOn,
    adultTreatment:
      adultContent.reading.kind === "read"
        ? adultContent.reading.value.treatment
        : "blur",
  });
  const besideCovers = $derived<CoversLook>({ ...looks, isInactive: true });
  const covers = $derived<CoversLook>({
    ...looks,
    onColumns: (columns: number) => {
      measuredColumns = columns;
    },
    onMostThatFit: (most: number) => {
      mostThatFit = most;
    },
    menu: {
      canLabel: keepsLabels,
      canEditDetails:
        keepsDetailEdits && offersNameEditing(screenshotMode.isOn),
      onEditDetails: editDetails,
      onMarkRead: (one: LibrarySeries) => {
        void markRead([one.id]);
      },
      onLabel: (one: LibrarySeries) => {
        label([one.id], "categories");
      },
      onSelect: (one: LibrarySeries) => {
        selection.begin(one.id);
      },
      onShowInFolder: showInFolder,
      onRemove:
        data.appInfo.platform === "windows" || isMac
          ? (one: LibrarySeries) => {
              removal.ask(seriesTargets([one.id]));
            }
          : undefined,
      picked: isMac
        ? {
            onMarkRead: markPickedRead,
            onLabel: () => {
              labelPicked("categories");
            },
            onShowInFolder: showPickedInFolder,
            onRemove: () => {
              removal.ask(seriesTargets(selection.picked));
            },
          }
        : undefined,
    },
  });
  const loaded = $derived(
    library.list.kind === "loaded" && libraryView !== undefined
      ? { series: library.list, view: libraryView }
      : undefined,
  );
  $effect(() => {
    if (loaded !== undefined) {
      untrack(() => {
        coversArrive.play(pagerPlace.track, "[data-series-id]");
      });
    }
  });
  const hasBooks = $derived(
    loaded !== undefined &&
      (loaded.series.items.length > 0 ||
        (emptyCause !== undefined && keepsListChrome(emptyCause))),
  );
  const tabsWithContinue = $derived.by(() => {
    if (loaded?.view.showsContinueRow !== true || isEmpty) {
      return [];
    }
    const drawn = isPaging
      ? pagerSlots
      : [{ key: chosenTabKey, page: chosenPage }];
    return drawn
      .filter(
        ({ key, page }) =>
          page.series.list.kind === "loaded" && emptyCauseOn(key) === undefined,
      )
      .map(({ key }) => key);
  });
  const followsContinueRow = $derived(tabsWithContinue.length > 0);
  $effect(() => {
    if (!followsContinueRow) {
      return undefined;
    }
    return untrack(() => continueReading.follow());
  });
  let previewedLoading = $state.raw<TabPage | undefined>();
  const keepsLoadingPager = $derived(
    isPaging &&
      chosenPage === previewedLoading &&
      library.list.kind === "loading",
  );
  const showsFolderCards = $derived(
    isEmpty ||
      !(
        (library.list.kind === "loading" && !keepsLoadingPager) ||
        library.list.kind === "failed"
      ),
  );
  const isLoadingOnPhone = $derived(
    keepsLoadingPager ||
      (androidPhone.isOn &&
        library.list.kind === "loading" &&
        seriesCount.count !== 0),
  );
  const hasLibraryChrome = $derived(hasBooks || isLoadingOnPhone);
  const hasTabs = $derived(
    (hasBooks || (isLoadingOnPhone && areTabsSettled)) && tabsShown,
  );
  const offersTabs = $derived(hasTabs && (!selection.isSelecting || isLinux));
  const isPickingOnIosPhone = $derived(isIosPhone && selection.isSelecting);
  let hasFingerLeft = $state(false);
  let coversArea = $state<HTMLElement>();
  /** Whether what lies above the covers stays, dimmed, until the finger that started the picking has lifted, so no cover moves from under it. */
  const keepsHeadRoom = $derived(isPickingOnIosPhone && !hasFingerLeft);
  const isHeadAway = $derived(isPickingOnIosPhone && hasFingerLeft);
  let wasHeadAway = false;

  $effect(() => {
    if (!isPickingOnIosPhone) {
      return;
    }
    const stopWaiting = onceLetGo(() => {
      hasFingerLeft = true;
    });
    return () => {
      stopWaiting();
      hasFingerLeft = false;
    };
  });

  $effect.pre(() => {
    if (isHeadAway === wasHeadAway) {
      return;
    }
    wasHeadAway = isHeadAway;
    const covers = untrack(() => coversArea);
    if (covers !== undefined) {
      void tick().then(
        holdCoversPlace(
          covers,
          untrack(() => animations.moves("navigation")),
        ),
      );
    }
  });
  const showsCategoryRow = $derived(
    (offersTabs || (hasTabs && keepsHeadRoom)) && !isMac,
  );
  const reservesTabRow = $derived(
    androidPhone.isOn &&
      hasLibraryChrome &&
      !areTabsRead &&
      areTabsExpected &&
      groupBy === "none" &&
      (libraryView ?? defaultLibraryView(data.appInfo.platform))
        .showsCategoryTabs,
  );
  $effect(() => {
    if (areTabsRead) {
      knownTabs.note(showsTabs(shownTabs));
    }
  });
  const showsLibraryTools = $derived(
    library.list.kind !== "failed" && !isEmpty,
  );
  const showsItemCounts = $derived(
    (hasLibraryChrome || (isEmpty && isFolderAway && !hasFolderCards)) &&
      (loaded?.view ?? libraryView ?? defaultLibraryView(data.appInfo.platform))
        .showsItemCounts,
  );
  const isListLong = $derived(
    loaded !== undefined && !loaded.series.isComplete,
  );
  const countsSeries = $derived(showsItemCounts || isCountWanted || isListLong);
  const countLine = $derived({
    hidden: hiddenSeries,
    groupBy: androidPhone.isOn ? groupBy : ("none" as const),
  });
  const foldedCount = $derived(
    showsItemCounts && seriesCount.count !== undefined
      ? seriesCountText({ count: seriesCount.count, ...countLine })
      : undefined,
  );
  const isIpad = $derived(hasTopTabBar(data.appInfo.platform, width.current));
  const pinsHead = $derived(
    androidPhone.isOn
      ? offersTabs || reservesTabRow
      : isIpad && !selection.isSelecting,
  );
  const setsFiltersBelowHead = $derived(androidPhone.isOn || isIpad);
  const foldingBar = new FoldingBar();
  let isHeadUnderBar = $state(false);
  const pinnedRow = $derived.by<PinnedRow | undefined>(() => {
    if (!pinsHead || isIpad) {
      return undefined;
    }
    return isHeadUnderBar ? "joined" : "apart";
  });

  function watchHeadReachBar(headStart: HTMLElement): () => void {
    return watchHeadingUnderBar(headStart, foldingBar.height, (isUnder) => {
      isHeadUnderBar = isUnder;
    });
  }

  function letterAt(fraction: number): string | undefined {
    const total = seriesCount.count;
    if (loaded === undefined || total === undefined || total === 0) {
      return undefined;
    }
    const at = Math.min(total - 1, Math.floor(fraction * total));
    return loaded.series.items[at]?.title.trim().charAt(0).toLocaleUpperCase();
  }

  function listedBy(): LibraryListing {
    if (chosenListing === undefined) {
      throw new Error(
        "the library's series were asked for before their listing was read",
      );
    }
    return shownListing(chosenListing, screenshotMode.isOn);
  }

  /** A new order starts from the top, and a filter leaves the reader where they were. */
  function chooseListing(chosen: LibraryListing): void {
    if (
      chosenListing !== undefined &&
      isSameValue(chosen.sort, chosenListing.sort)
    ) {
      stopHoldingScroll?.();
      place.hold("filter");
      listing.choose(chosen);
      return;
    }
    listFromTop(chosen);
  }

  $effect(() => {
    if (groups.length > 0) {
      place.reorder();
    }
  });

  let wasDocked = untrack(() => isDocked);

  $effect.pre(() => {
    const docks = isDocked;
    untrack(() => {
      if (docks !== wasDocked) {
        place.hold("view");
      }
      wasDocked = docks;
    });
  });

  function readFirstOfTab(): ReadFirstSeries | undefined {
    const section = sectionOf(chosenTab ?? ALL_TAB);
    return section === undefined
      ? undefined
      : place.readFirst({ section, listedBy });
  }

  function listFromTop(chosen: LibraryListing): void {
    place.forget();
    listing.choose(chosen);
    const main = document.querySelector("main");
    if (main !== null) {
      jumpToTop(main);
    }
  }

  function chooseView(chosen: LibraryView): void {
    if (isSameValue(chosen, libraryView)) {
      return;
    }
    if (chosen.groupBy === groupBy) {
      stopHoldingScroll?.();
      place.hold("view");
    } else {
      place.forget();
    }
    view.choose(chosen);
  }

  let describedList: ListState<LibrarySeries> | undefined;

  $effect.pre(() => {
    const shown = library.list;
    if (shown.kind !== "loaded" || shown === describedList) {
      return;
    }
    describedList = shown;
    untrack(() => {
      listedTab = chosenArrangedTab;
      isFilterOn = isListingFiltered;
    });
  });

  $effect.pre(() => {
    const tabs = [...tabsCountedForChosen, ...tabsCountedBeside];
    untrack(() => {
      unfilteredCounts.ask(tabs);
    });
  });

  const listingShown = $derived(
    chosenListing === undefined
      ? undefined
      : shownListing(chosenListing, screenshotMode.isOn),
  );
  const listed = $derived(
    listingShown === undefined
      ? undefined
      : { listing: listingShown, tab: chosenTab },
  );

  $effect.pre(() => {
    if (listingShown === undefined) {
      return;
    }
    const showing = {
      basis: listingShown,
      tabs: shownTabs.map(({ id }) => id),
      chosen: chosenTab ?? ALL_TAB,
      reach: pagesBesideChosen,
    };
    untrack(() => {
      pages.show({ ...showing, readFirst: readFirstOfTab() });
    });
  });

  $effect(() => {
    if (listed !== undefined && countsSeries) {
      const { count } = chosenPage;
      untrack(() => {
        if (count.count === undefined && !count.isLoading) {
          void count.load();
        }
      });
    }
  });

  let measuredColumns: number | undefined = $state();
  let mostThatFit: number | undefined = $state();
  const coversDrawn = $derived(
    library.list.kind === "failed" || loaded?.series.items.length === 0
      ? undefined
      : measuredColumns,
  );
  let emptyAddFolder: HTMLElement | null = $state(null);

  interface Group {
    readonly key: string;
    readonly name: string;
    readonly creator?: string;
    readonly pointer?: string;
    readonly section: LibrarySection;
    readonly listSeries: ListSeries;
    readonly countSeries: () => ReturnType<typeof commands.librarySeriesCount>;
  }

  function groupsBy(grouping: LibraryGrouping): readonly Group[] {
    switch (grouping) {
      case "none":
        return [];
      case "folder":
        return folders.map((folder) => ({
          key: folder.id,
          name: screenshotMode.isOn ? folderStandIn(folder.name) : folder.name,
          section: { kind: "folder", id: folder.id },
          listSeries: (after) =>
            commands.folderSeries(folder.id, after, listedBy()),
          countSeries: () =>
            commands.folderSeriesCount(folder.id, listedBy().filter),
        }));
      case "category":
        return shownCategories.length === 0
          ? []
          : [...shownCategories.map(categoryGroup), CATEGORYLESS_GROUP];
      case "creator":
        return [...writers.map(writerGroup), WRITERLESS_GROUP];
      default:
        return assertNever(grouping);
    }
  }

  function categoryGroup({ id, name }: LibraryCategory): Group {
    return {
      key: id,
      name,
      section: { kind: "category", id },
      listSeries: (after) => commands.categorySeries(id, after, listedBy()),
      countSeries: () => commands.categorySeriesCount(id, listedBy().filter),
    };
  }

  const CATEGORYLESS_GROUP: Group = {
    key: "categoryless",
    name: m.library_group_no_category(),
    section: { kind: "categoryless" },
    listSeries: (after) => commands.categorylessSeries(after, listedBy()),
    countSeries: () => commands.categorylessSeriesCount(listedBy().filter),
  };

  function writerGroup({ name }: LibraryWriter): Group {
    return {
      key: `writer:${name}`,
      ...(screenshotMode.isOn
        ? { name: writerStandIn(name) }
        : { name, creator: name }),
      section: { kind: "writer", name },
      listSeries: (after) => commands.writerSeries(name, after, listedBy()),
      countSeries: () => commands.writerSeriesCount(name, listedBy().filter),
    };
  }

  const WRITERLESS_GROUP: Group = {
    key: "writerless",
    name: m.library_group_no_creator(),
    section: { kind: "writerless" },
    get pointer() {
      return androidPhone.isOn
        ? m.library_group_no_creator_hint_short()
        : m.library_group_no_creator_hint();
    },
    listSeries: (after) => commands.writerlessSeries(after, listedBy()),
    countSeries: () => commands.writerlessSeriesCount(listedBy().filter),
  };

  async function loadWriters(): Promise<void> {
    const found: LibraryWriter[] = [];
    let after: Parameters<typeof commands.libraryWriters>[0] = null;
    do {
      const page = await commands.libraryWriters(after);
      if (page.status === "error") {
        return;
      }
      found.push(...page.data.writers);
      after = page.data.next;
    } while (after !== null);
    writers = found;
  }

  async function reloadGroupNames(): Promise<void> {
    if (groupBy === "folder") {
      await loadFolders();
    }
    if (groupBy === "creator") {
      await loadWriters();
    }
  }

  const reloadGroupNamesSoon = sendingNewest<undefined>(reloadGroupNames);

  async function loadFolders(): Promise<void> {
    folders = (await readAllFolders(commands.libraryFolders)) ?? folders;
  }

  $effect(() => {
    if (groupBy === "folder") {
      void untrack(loadFolders);
    }
    if (groupBy === "creator") {
      void untrack(loadWriters);
    }
  });

  async function loadCategories(): Promise<void> {
    const kept = await commands.libraryCategories();
    if (kept.status === "ok") {
      categories = kept.data;
    }
    categoriesReading = kept.status === "ok" ? "read" : "failed";
  }

  async function loadTabs(): Promise<void> {
    const kept = await commands.libraryTabs();
    if (kept.status === "ok") {
      keptTabs = kept.data;
    }
    keptTabsReading = kept.status === "ok" ? "read" : "failed";
  }

  async function loadLabelSupport(): Promise<void> {
    const labels = await commands.seriesLabels([]);
    if (labels.status === "ok") {
      keepsLabels = labels.data.keepsLabels;
    }
  }

  async function loadDetailEditSupport(): Promise<void> {
    keepsDetailEdits = await commands.keepsDetailEdits().catch(() => false);
  }

  async function loadFilterChoices(): Promise<void> {
    const offered = await commands.libraryFilterChoices();
    if (offered.status === "ok") {
      filterChoices = offered.data;
    }
  }

  let stopHoldingScroll: (() => void) | undefined;
  $effect(() => () => stopHoldingScroll?.());

  $effect(() => {
    if (isMac && tabsShown) {
      categorySource.publish(shownTabs, chosenTabKey, chooseTab);
    } else {
      categorySource.clear();
    }
    return () => {
      categorySource.clear();
    };
  });

  function chooseTab(chosen: string): void {
    place.forget();
    const main = document.querySelector("main");
    stopHoldingScroll?.();
    if (main === null || pagesBesideChosen === 0) {
      tab.choose(chosen);
      if (main !== null) {
        jumpToTop(main);
      }
      return;
    }
    if (pagerPlace.track !== null) {
      pages.scroll.remember(
        chosenTabKey,
        Math.max(0, main.scrollTop - pagerPlace.topNow()),
      );
      previewedLoading = pages.held.find(
        ({ key, page }) =>
          key === chosen && page.series.list.kind === "loading",
      )?.page;
    }
    const isSameTab = chosenTabKey === chosen;
    const leavingList = library.list;
    tab.choose(chosen);
    void tick().then(() => {
      if (chosenTabKey === chosen) {
        stopHoldingScroll = holdScrollTop(main, () => {
          const current = library.list;
          const hasArrived =
            current.kind === "loaded" && (isSameTab || current !== leavingList);
          const landing = pages.scroll.landing(chosen, {
            top: pagerPlace.topNow(),
            room: pagerPlace.room,
            pageHeight: hasArrived ? pagerPlace.heightNow(chosen) : undefined,
            isEmpty: emptyCause !== undefined || current.kind === "failed",
          });
          return {
            top: landing.top,
            isFinal:
              current.kind === "failed" ||
              (hasArrived && (current.isComplete || landing.reachesSavedPlace)),
          };
        });
      }
    });
  }

  $effect(() => () => {
    tabArrival.stop();
    coversMakeWay.stop();
  });

  let wasSelecting = untrack(() => selection.isSelecting);

  $effect.pre(() => {
    if (selection.isSelecting !== wasSelecting) {
      coversMakeWay.before(untrack(() => pagerPlace.track));
    }
  });

  $effect(() => {
    const { isSelecting } = selection;
    if (isSelecting !== wasSelecting) {
      wasSelecting = isSelecting;
      untrack(() => {
        coversMakeWay.after(
          pagerPlace.track,
          pickingMotion.allowed,
          !isSelecting,
        );
      });
    }
  });

  function tapTab(tapped: string): void {
    const side = sideOf(
      shownTabs.map(({ id }) => tabKey(id)),
      chosenTabKey,
      tapped,
    );
    chooseTab(tapped);
    void tick().then(() => {
      if (
        side !== undefined &&
        chosenTabKey === tapped &&
        pagerPlace.track !== null
      ) {
        tabArrival.play(pagerPlace.track, side, tabMotion.allowed);
      }
    });
  }

  let selectsOnceAllLists = $state(false);

  function addSeries(): void {
    chooseTab(ALL_SERIES);
    selectsOnceAllLists = true;
  }

  $effect.pre(() => {
    if (!selectsOnceAllLists) {
      return;
    }
    const isOnAll = chosenTabKey === ALL_SERIES;
    if (isOnAll && listedTabKey !== ALL_SERIES) {
      return;
    }
    const startsSelecting = isOnAll && !listsNothing;
    untrack(() => {
      selectsOnceAllLists = false;
      if (startsSelecting) {
        selection.begin();
      }
    });
  });

  const wholeTab = new WholeTabPicking(selection, {
    read: () => chosenPage.seriesIds(),
    onFailure: (error) => {
      noticeFailureOf(notices, error, m.library_series_failed(), MAY_LAPSE);
    },
  });

  const removal = new RemovalQuestion();
  const isAnotherSheetOpen = $derived(
    removal.targets !== undefined ||
      unlinking !== undefined ||
      folderFinder.shareToChoose !== undefined ||
      isLabelling ||
      editedSeries !== undefined ||
      needsAttention.isShown ||
      isFilterOpen ||
      isViewOpen,
  );

  async function removeFromLibrary(deleteFiles: boolean): Promise<void> {
    const respond = touchResponse();
    const listedBefore = loaded?.series.items;
    await removal.answer(
      (targets) => {
        if (androidPhone.isOn) {
          place.hold("removal");
        }
        return commands.removeFromLibrary(targets, deleteFiles);
      },
      ({ targets, outcome: removed }) => {
        if (removed.status !== "ok") {
          place.withdraw("removal");
          noticeFailureOf(
            notices,
            removed.error,
            m.library_remove_failed(),
            MAY_LAPSE,
          );
          return;
        }
        const listedNow = loaded?.series.items ?? [];
        if (
          androidPhone.isOn &&
          listedNow !== listedBefore &&
          targets.some(({ id }) => listedNow.some((one) => one.id === id))
        ) {
          place.hold("removal");
        }
        if (
          androidPhone.isOn &&
          removed.data.files.every(({ outcome }) => outcome.kind !== "failed")
        ) {
          respond("confirm");
        }
        if (selection.dropGone(seriesAmong(targets))) {
          selection.end();
        }
        void noteRemoval(notices, removed.data, screenshotMode.isOn);
        void library.load();
        recountSeries();
        pages.refreshBeside();
      },
    );
  }

  /** A count left unread while it is not shown is dropped, so it is read afresh once it is. */
  function recountSeries(): void {
    if (countsSeries) {
      void seriesCount.refresh();
    } else {
      seriesCount.clear();
    }
  }

  async function markRead(series: SeriesId[]): Promise<void> {
    const marked = await commands.markSeriesRead(series);
    if (marked.status !== "ok") {
      noticeFailureOf(
        notices,
        marked.error,
        m.library_mark_read_failed(),
        MAY_LAPSE,
      );
      return;
    }
    selection.end();
    const title = m.library_marked_read({ count: series.length });
    if (marked.data === null) {
      notices.show({ tone: "plain", icon: CircleCheck, title });
      return;
    }
    offerLibraryUndo(notices, title, marked.data);
  }

  function endOnEscape(event: KeyboardEvent): void {
    if (
      selection.isSelecting &&
      !event.defaultPrevented &&
      event.key === "Escape"
    ) {
      selection.end();
    }
  }

  const KEEPS_SELECTION = "a, button, input, [role], [data-series-id], dialog";

  function clearOnEmptySpace(event: MouseEvent): void {
    if (
      isMac &&
      selection.isSelecting &&
      event.target instanceof Element &&
      event.target.closest(KEEPS_SELECTION) === null
    ) {
      selection.end();
    }
  }

  function tabBeside(step: 1 | -1): string | undefined {
    const order = shownTabs.map(({ id }) => tabKey(id));
    return order[order.indexOf(chosenTabKey) + step];
  }

  function swipeTab(step: 1 | -1): void {
    const next = tabBeside(step);
    if (next !== undefined) {
      chooseTab(next);
    }
  }

  async function chooseTagFromLink(): Promise<void> {
    await listing.load();
    const tag = page.state.libraryTag;
    if (tag === undefined || chosenListing === undefined) {
      return;
    }
    listFromTop({
      ...chosenListing,
      filter: {
        ...withoutFilters(chosenListing, adultSeen).filter,
        tags: [tag],
      },
    });
    await navigateTo(resolve("/(app)"), { replace: true, state: {} });
  }

  function itemsShownOn(key: string): number {
    const shown = document.querySelector(
      `[data-tab-page="${CSS.escape(key)}"]`,
    );
    return shown === null ? 0 : itemsDrawnIn(shown);
  }

  function screenNow(): LibraryScreen | undefined {
    const tabPages = pages.keep(itemsShownOn);
    if (
      chosenListing === undefined ||
      libraryView === undefined ||
      adultContent.reading.kind !== "read" ||
      tabPages === undefined
    ) {
      return undefined;
    }
    const keptGroups = groupKeepers.kept();
    const isReplaced = [
      ...tabPages.pages.map(({ page }) => page.series),
      ...keptGroups.map(({ group }) => group.series),
    ].some((series) => series.isReplaced === true);
    return {
      listing: chosenListing,
      view: libraryView,
      adultContent: adultContent.reading.value,
      categories,
      tabs: keptTabs,
      filterChoices,
      folders,
      writers,
      missingFolders,
      hiddenSeries,
      keepsLabels,
      keepsDetailEdits,
      pages: tabPages,
      unfilteredCounts: unfilteredCounts.kept(),
      groups: keptGroups,
      continueRow: continueReading.kept(),
      usesStandIns: screenshotMode.isOn,
      place: isReplaced ? place.leave() : undefined,
    };
  }

  beforeNavigate(({ from, to }) => {
    if (from?.route.id === "/(app)" && to?.route.id !== "/(app)") {
      libraryReturn.keep(screenNow());
    }
  });

  $effect(() => skeleton.wait());

  $effect(() => presses.follow(window));

  onMount(() => {
    if (returnedTo !== undefined) {
      pages.readHeldAgain(readFirstOfTab());
    }
    void chooseTagFromLink();
    void view.load();
    void adultContent.load();
    void loadCategories();
    void loadTabs();
    void loadFilterChoices();
    void loadLabelSupport();
    void loadDetailEditSupport();
    void loadMissingFolders();
    const stopRestoringFolderNotices = notices.onCleared(() => {
      folderNotices.reshow(missingFolders);
    });
    const stopListening = listenForLibraryChanges(() => {
      libraryChanges += 1;
      void loadMissingFolders();
      void loadCategories();
      reloadGroupNamesSoon(undefined);
      void loadFilterChoices();
      if (chosenListing === undefined) {
        return;
      }
      void library.load();
      recountSeries();
      void unfilteredCounts.refresh();
      pages.refreshBeside();
    }, reportFailure);
    const stopRefreshingAlong = needsAttention.refreshAlong(loadMissingFolders);
    return () => {
      stopListening();
      stopRefreshingAlong();
      folderReads.end();
      foldersWait.end();
      hiddenReads.end();
      stopRestoringFolderNotices();
      folderNotices.withdrawAll();
    };
  });

  function returnFocusFromNotice(): void {
    if (saysEmpty) {
      emptyAddFolder?.focus();
    } else {
      focusPageHeading();
    }
  }

  let offeredEmptyAction: EmptyActionKind | undefined;

  function keepFocusOnPageOnceEmptyActionChanges(): void {
    const offered = actionOffered(
      isEmpty && !saysEmpty ? undefined : emptyCause,
      offeredEmptyAction,
    );
    if (
      offeredEmptyAction !== undefined &&
      offered !== offeredEmptyAction &&
      document.activeElement === document.body
    ) {
      focusPageHeading({ preventScroll: true });
    }
    offeredEmptyAction = offered;
  }

  $effect(keepFocusOnPageOnceEmptyActionChanges);
</script>

{#snippet folderCards()}
  {#if cardedFolders.together.length > 0}
    <div
      class="mbs-sm ios:mbs-none"
      data-folder-notice-id={MANY_FOLDERS_NOTICE_ID}
    >
      <FolderCard
        content={manyFoldersCardOf(
          cardedFolders.together.length,
          showNeedsAttention,
        )}
        onDismiss={() => {
          dismissFolderCards(MANY_FOLDERS_NOTICE_ID, cardedFolders.together);
        }}
      />
    </div>
  {/if}
  {#each cardedFolders.own as card (card.folder.id)}
    <div
      class="mbs-sm ios:mbs-none"
      data-folder-notice-id={card.folder.id}
      hidden={androidPhone.isOn &&
        folderFinder.isChoosingFolder(card.folder.id)}
    >
      <MissingFolderCard
        missing={card}
        isStillFailing={folderNotices.isStillFailing(card)}
        handlers={folderHandlers}
        onDismiss={() => {
          dismissFolderCards(card.folder.id, [card]);
        }}
      />
    </div>
  {/each}
{/snippet}

{#snippet androidAttention()}
  {#if showsAttentionDot && androidPhone.isOn}
    <NeedsAttentionDot
      count={needsAttention.problems.length}
      isOpen={needsAttention.isShown}
      onOpen={() => {
        needsAttention.show();
      }}
    />
  {/if}
{/snippet}

{#snippet pageCovers(page: TabPage, props: CoversLook)}
  {#if page.series.list.kind === "loaded"}
    <SeriesCovers
      series={page.series.list.items}
      isComplete={page.series.list.isComplete}
      total={page.count.count}
      onNearEnd={() => {
        void page.series.loadMore();
      }}
      {...props}
    />
  {:else if page.series.list.kind === "loading"}
    <CoverSkeletons
      coversPerRow={props.view.coversPerRow}
      showsCount={showsCountUnderCover(
        data.appInfo.platform,
        props.view.onCovers,
      )}
      showsProgress={props.view.onCovers.showsReadingProgress}
    />
  {/if}
{/snippet}

{#snippet loadingCovers()}
  {#if skeleton.isDue}
    {const onCovers = $derived(
      (view.reading.kind === "read"
        ? view.reading.value
        : defaultLibraryView(data.appInfo.platform)
      ).onCovers,
    )}
    <CoverSkeletons
      {...view.reading.kind === "read"
        ? { coversPerRow: view.reading.value.coversPerRow }
        : {}}
      showsCount={showsCountUnderCover(data.appInfo.platform, onCovers)}
      showsProgress={onCovers.showsReadingProgress}
    />
  {/if}
{/snippet}

{#snippet continueRow()}
  <div class={coversGap}>
    <ContinueRow usesStandIns={screenshotMode.isOn} reading={continueReading} />
  </div>
{/snippet}

{#snippet tabEmptyState(cause: EmptyCause)}
  {#if cause.kind === "counting"}
    {@render loadingCovers()}
  {:else if cause.kind === "tab"}
    <EmptyTab tab={cause.tab} onAddSeries={addSeries} />
  {:else if cause.kind === "filters" && chosenListing !== undefined}
    <NoMatches
      filter={chosenListing.filter}
      {tagName}
      tagAliases={filterChoices.tagAliases}
      {adultSeen}
      onClear={() => {
        chooseListing(withoutFilters(chosenListing, adultSeen));
      }}
    />
  {/if}
{/snippet}

{#snippet attentionDot()}
  <NeedsAttentionDot
    count={needsAttention.problems.length}
    isOpen={needsAttention.isShown}
    onOpen={() => {
      needsAttention.show();
    }}
  />
{/snippet}

{#snippet attentionBarButton()}
  <NeedsAttentionBarButton
    count={needsAttention.problems.length}
    isOpen={needsAttention.isShown}
    onOpen={() => {
      needsAttention.show();
    }}
  />
{/snippet}

{#snippet pickedCount()}
  <p aria-live="polite" class="truncate">
    {m.library_selected_of({
      count: selection.count,
      total: seriesCount.count ?? selection.count,
    })}
  </p>
{/snippet}

{#snippet activeFilters()}
  {#if hasBooks && chosenListing !== undefined && isListingFiltered && (!isDocked || isLinux) && (!selection.isSelecting || keepsHeadRoom || isLinux)}
    <ActiveFilters
      listing={chosenListing}
      {tagName}
      tagAliases={filterChoices.tagAliases}
      {adultSeen}
      onChoose={chooseListing}
      onMore={() => {
        isCountWanted = true;
        if (isDocked) {
          document
            .getElementById(FILTER_PANEL_ID)
            ?.querySelector("h2")
            ?.focus();
        }
        isFilterOpen = true;
      }}
    />
  {/if}
{/snippet}

{#snippet filterPanel(listing: LibraryListing)}
  <FilterPanel
    id={FILTER_PANEL_ID}
    choices={filterChoices}
    {tagName}
    {listing}
    matching={seriesCount.count}
    headHeight={isPageBesidePanel ? 0 : headHeight}
    onChoose={chooseListing}
    onClose={closeFilterPanel}
  />
{/snippet}

{#snippet shownCount()}
  <SeriesCount count={seriesCount.count} {...countLine} />
{/snippet}

<svelte:window
  {@attach shortcut(
    ...(selection.isSelecting && !isAnotherSheetOpen
      ? [
          {
            key: "a",
            command: data.appInfo.platform,
            run: () => {
              void wholeTab.selectAll();
            },
          },
        ]
      : []),
  )}
  onkeydown={endOnEscape}
  onclick={clearOnEmptySpace}
/>

<RemoveFromLibraryDialog
  targets={removal.targets}
  isBusy={removal.isBusy}
  onConfirm={(deleteFiles: boolean) => {
    void removeFromLibrary(deleteFiles);
  }}
  onCancel={() => {
    removal.leave();
  }}
/>

<RemoveFolderDialog
  folder={unlinking}
  usesStandIns={screenshotMode.isOn}
  books={unlinkingBooks}
  onConfirm={(folder: LibraryFolder) => {
    void unlink(folder);
  }}
  onCancel={() => {
    unlinking = undefined;
  }}
/>

<FindFolderSheet
  finder={folderFinder}
  platform={data.appInfo.platform}
  onCloseAutoFocus={returnFocusFromSharePicker}
/>

<LabelSeriesDialog
  bind:isOpen={isLabelling}
  series={labelled}
  from={labelsFrom}
  onApplied={endSelecting}
/>

<LibraryWhatsNew
  platform={data.appInfo.platform}
  installed={data.appInfo.version}
  isLibraryBusy={selection.isSelecting || isAnotherSheetOpen}
/>

<EditDetailsDialog
  series={editedSeries}
  usesStandIns={screenshotMode.isOn}
  platform={data.appInfo.platform}
  {coverUrl}
  onClose={() => {
    editedSeries = undefined;
  }}
  onSaved={() => {
    editedSeries = undefined;
  }}
/>

{#snippet pickingHeader()}
  <LibrarySelectionHeader
    platform={data.appInfo.platform}
    count={selection.count}
    onSelectAll={() => {
      void wholeTab.selectAll();
    }}
    onInvert={() => {
      void wholeTab.invert();
    }}
    onCancel={() => {
      selection.end();
    }}
    actions={commandsOnTop ? actionsOnPicked : []}
  />
{/snippet}

{#snippet libraryHeading()}
  <CollectionHeading
    platform={data.appInfo.platform}
    title={m.library_title()}
    showsLabel={screenshotMode.showsLabel}
    stacksCount
    {foldedCount}
    folding={foldingBar}
    {pinnedRow}
    hidesListUnderBar
    attention={showsAttentionDot && !showsAttentionInBar
      ? attentionDot
      : undefined}
    leading={showsAttentionDot && isIosPhone ? attentionBarButton : undefined}
    count={isMac && selection.isSelecting
      ? pickedCount
      : showsItemCounts &&
          (seriesCount.count !== undefined ||
            ((androidPhone.isOn || isIosPhone) &&
              seriesCount.reading.kind === "counting"))
        ? shownCount
        : undefined}
  >
    {#snippet actions()}
      {#if isMac && selection.isSelecting}
        <MacSelectionActions
          actions={actionsOnPicked}
          hasSelection={selection.count > 0}
          onDelete={() => {
            removal.ask(seriesTargets(selection.picked));
          }}
        />
      {/if}
      {#if showsLibraryTools && libraryView !== undefined && chosenListing !== undefined}
        {@render androidAttention()}
        {#if !isMac}
          <LibrarySearchEntry platform={data.appInfo.platform} />
        {/if}
        <FilterAndSort
          bind:isOpen={isFilterOpen}
          bind:button={filterButton}
          docks={docksFilter}
          panelId={FILTER_PANEL_ID}
          choices={filterChoices}
          {adultSeen}
          {tagName}
          listing={chosenListing}
          matching={seriesCount.count}
          onChoose={chooseListing}
          onOpen={() => {
            isCountWanted = true;
          }}
          showsButton={!foldsIntoMore}
          returnFocusTo={moreTrigger}
        />
        <ViewOptions
          view={libraryView}
          {coversDrawn}
          {mostThatFit}
          hasCategories={showsCategoryTabs(categories)}
          onChoose={chooseView}
          bind:isOpen={isViewOpen}
          showsButton={!foldsIntoMore}
          returnFocusTo={moreTrigger}
        />
        {#if isMac}
          <LibrarySearchEntry platform={data.appInfo.platform} />
        {/if}
        <LibraryMore
          bind:trigger={moreTrigger}
          folded={foldsIntoMore
            ? {
                filtersCount,
                onSortAndFilter: () => {
                  isFilterOpen = true;
                  isCountWanted = true;
                },
                onViewOptions: () => {
                  isViewOpen = true;
                },
              }
            : undefined}
          {keepsLabels}
          onSelect={() => {
            selection.begin();
          }}
        />
      {:else if (isEmpty || library.list.kind === "failed") && androidPhone.isOn}
        {@render androidAttention()}
        <LibrarySearchEntry platform={data.appInfo.platform} />
        <LibraryMore
          bind:trigger={moreTrigger}
          folded={undefined}
          {keepsLabels}
        />
      {/if}
    {/snippet}
  </CollectionHeading>
{/snippet}

{#if isIosPhone}
  {#if selection.isSelecting}
    <div
      class={[
        "sticky inset-bs-none z-series-bar flex flex-col *:shrink-0",
        keepsHeadRoom && "block-none",
      ]}
    >
      {@render pickingHeader()}
    </div>
  {/if}
  {#if !isHeadAway}
    <div
      class={[
        "contents",
        keepsHeadRoom && "*:opacity-38 *:data-title-bar:invisible",
      ]}
      inert={keepsHeadRoom}
      aria-hidden={keepsHeadRoom || undefined}
    >
      {@render libraryHeading()}
    </div>
  {/if}
{:else if selection.isSelecting && !isMac && !isLinux}
  {@render pickingHeader()}
{:else}
  {@render libraryHeading()}
{/if}
{#snippet libraryPage()}
  {#if offersUpdateCheck(data.appInfo) && updateCheck.shownRelease !== undefined && hasBooks && (!selection.isSelecting || isLinux)}
    <UpdateBanner
      checking={updateCheck}
      release={updateCheck.shownRelease}
      class="mbe-sm android:max-medium:mbs-sm android:max-medium:mbe-none"
    />
  {/if}
  {#if pinsHead && !isIpad}
    <div aria-hidden="true" {@attach watchHeadReachBar}></div>
  {/if}
  <div
    bind:offsetHeight={headHeight}
    data-library-head
    inert={keepsHeadRoom}
    aria-hidden={keepsHeadRoom || undefined}
    class={[
      keepsHeadRoom && "opacity-38",
      showsCategoryRow && "ios:max-medium:-mbe-lg",
      drawsCoversUp && "-mbe-sm",
      "desktop-shell:sticky desktop-shell:inset-bs-under-toolbar desktop-shell:z-series-bar desktop-shell:-ms-gutter desktop-shell:-me-page-end desktop-shell:bg-background desktop-shell:ps-gutter desktop-shell:pe-page-end",
      pinnedRow !== undefined && [
        ANDROID_PINNED_HEAD.row,
        ANDROID_PINNED_HEAD.surface[pinnedRow],
      ],
      pinsHead && isIpad && IPAD_PINNED_HEAD.row,
    ]}
    style:--folding-bar={pinsHead
      ? `${String(foldingBar.height)}px`
      : undefined}
  >
    {#if showsCategoryRow}
      <CategoryTabs
        arranged={shownTabs}
        chosen={chosenTabKey}
        onChoose={tapTab}
      />
    {:else if reservesTabRow}
      <div aria-hidden="true" class={TAB_ROW_ROOM}></div>
    {/if}
    {#if !setsFiltersBelowHead}
      {@render activeFilters()}
    {/if}
  </div>
  {#if setsFiltersBelowHead}
    {@render activeFilters()}
  {/if}
  <div
    class={[
      isGridBesidePanel
        ? "-me-page-end -mbe-page-bottom grid grid-cols-docked-panel"
        : "flex flex-1 flex-col",
      pinsHead && ANDROID_PINNED_HEAD.clearedBelow,
    ]}
    style:--pinned-head-bottom={pinsHead
      ? `${String(foldingBar.height + headHeight)}px`
      : undefined}
  >
    <div
      bind:this={coversArea}
      {@attach offersTabs &&
        !selection.isSelecting &&
        swipesBetweenTabs({
          onHold: () => {
            tabArrival.stop();
            coversMakeWay.stop();
          },
          onSwipe: swipeTab,
          canStep: (step) => tabBeside(step) !== undefined,
          settlesSmoothly: () =>
            pagesBesideChosen > 0 && animations.moves("navigation"),
          track: () => pagerPlace.track,
          stride: PAGE_STRIDE,
        })}
      data-beside-panel={isGridBesidePanel ? "" : undefined}
      class={[
        "flex flex-1 flex-col",
        offersTabs && "touch-pan-y",
        isGridBesidePanel && "pe-page-end pbe-page-bottom min-inline-none",
      ]}
    >
      <LibraryReadingOrderOffer
        {adding}
        usesStandIns={screenshotMode.isOn}
        returnsBeforeCovers={libraryReturn.wasLeft && returnedTo === undefined}
        focusAfter={returnFocusFromNotice}
      />
      {#if showsFolderCards}
        {@render folderCards()}
      {/if}
      {#if isEmpty && !saysEmpty}
        <FolderNotice
          class="mbs-sm"
          {adding}
          usesStandIns={screenshotMode.isOn}
          onDismissed={returnFocusFromNotice}
        />
        {#if !hasAskedForFolders}
          <div class={coversGap}>
            {@render loadingCovers()}
          </div>
        {/if}
      {:else if isEmpty}
        <EmptyState
          icon={FolderOpen}
          iosIcon="folder"
          title={m.library_empty()}
          body={m.library_empty_body()}
          class={LIBRARY_EMPTY_STATE}
        >
          <div
            class="{EMPTY_ACTION_GAP} flex flex-col items-center gap-md max-inline-prose"
          >
            <AddFolderButton
              bind:element={emptyAddFolder}
              {adding}
              placement="empty-state"
            />
            <FolderNotice
              {adding}
              usesStandIns={screenshotMode.isOn}
              onDismissed={returnFocusFromNotice}
            />
          </div>
        </EmptyState>
      {:else if library.list.kind === "loading" && !keepsLoadingPager}
        <div class={coversGap}>
          {@render loadingCovers()}
        </div>
      {:else if library.list.kind === "failed"}
        <EmptyState
          icon={CircleAlert}
          iosIcon="circle-alert"
          title={m.library_series_failed()}
          body={m.library_unchanged()}
          role="alert"
          class={LIBRARY_EMPTY_STATE}
        >
          <Button
            type="button"
            {...tryAgainPhone === undefined
              ? { look: "outline" }
              : { variant: tryAgainPhone.variant, size: tryAgainPhone.size }}
            class={[
              EMPTY_ACTION_GAP,
              "flex items-center gap-sm",
              tryAgainPhone === undefined
                ? "rounded-shadcn-button px-lg font-medium min-block-touch-target desktop:text-label desktop:min-block-pointer-button"
                : tryAgainPhone.fit,
            ]}
            onclick={() => {
              void library.load();
            }}
          >
            {#if androidPhone.isOn}
              <Icon name="refresh-cw" size={ANDROID_TRY_AGAIN_ICON_SIZE} />
            {:else}
              <RefreshCw size={TRY_AGAIN_ICON_SIZE} aria-hidden="true" />
            {/if}
            {m.library_try_again()}
          </Button>
        </EmptyState>
      {:else}
        <FolderNotice
          class="mbs-sm"
          {adding}
          usesStandIns={screenshotMode.isOn}
          onDismissed={returnFocusFromNotice}
        />
        {#if loaded !== undefined || keepsLoadingPager}
          {#if !isPaging && tabsWithContinue.includes(chosenTabKey)}
            {@render continueRow()}
          {/if}
          <div
            class={[
              PAGE_BLEED,
              !isPaging &&
                emptyCause === undefined &&
                !opensOnPaddedGroupHead &&
                coversGap,
              "flex flex-1 flex-col overflow-x-clip",
            ]}
          >
            <div
              bind:this={pagerPlace.track}
              data-pager
              {@attach place.follow}
              {@attach isPaging && pagerPlace.follow}
              class={[
                "relative flex-1",
                (isPaging || emptyCause !== undefined) && "flex flex-col",
              ]}
            >
              {#if isPaging}
                {#each pagerSlots as slot (slot.key)}
                  {const isChosen = $derived(slot.offset === 0)}
                  {const cause = $derived(emptyCauseOn(slot.key))}
                  {const landingTop = $derived(
                    isChosen
                      ? 0
                      : pages.scroll.landing(slot.key, {
                          top: pagerPlace.top,
                          room: pagerPlace.room,
                          pageHeight: pagerPlace.heightOf(slot.key),
                          isEmpty: cause !== undefined,
                        }).top,
                  )}
                  <div
                    inert={!isChosen}
                    aria-hidden={isChosen ? undefined : "true"}
                    data-pager-page={isChosen ? "chosen" : "beside"}
                    data-tab-page={slot.key}
                    class={isChosen
                      ? "relative flex flex-1 flex-col"
                      : "invisible absolute inset-bs-none overflow-clip block-full inline-full in-data-swiping:visible"}
                    style:inset-inline-start={isChosen
                      ? undefined
                      : pagesAlong(slot.offset, PAGE_STRIDE)}
                  >
                    <div class="flex flex-1 flex-col">
                      <div
                        {@attach pagerPlace.followPage(slot.key)}
                        class={[
                          PAGE_INSET,
                          cause !== undefined && "flex flex-1 flex-col",
                        ]}
                        style:translate={isChosen
                          ? undefined
                          : `0 ${String(pagerPlace.shiftToLanding(landingTop))}px`}
                        style:min-block-size={isChosen || cause === undefined
                          ? undefined
                          : `${String(pagerPlace.room)}px`}
                      >
                        {#if cause !== undefined}
                          {@render tabEmptyState(cause)}
                        {:else}
                          {#if tabsWithContinue.includes(slot.key)}
                            {@render continueRow()}
                          {/if}
                          <div class={coversGap}>
                            {#if isChosen && slot.page.series.list.kind === "loaded"}
                              <FastScroll
                                total={seriesCount.count}
                                {letterAt}
                              />
                            {/if}
                            {@render seriesGrid(
                              slot.page,
                              isChosen ? covers : besideCovers,
                            )}
                          </div>
                        {/if}
                      </div>
                    </div>
                  </div>
                {/each}
              {:else if emptyCause !== undefined}
                <div class={[PAGE_INSET, "flex flex-1 flex-col"]}>
                  {@render tabEmptyState(emptyCause)}
                </div>
              {:else if groups.length > 0}
                <div
                  class={[
                    PAGE_INSET,
                    "flex flex-col gap-xl android:max-medium:gap-sm",
                  ]}
                >
                  {#each groups as group (group.key)}
                    <SeriesGroup
                      groupKey={group.key}
                      name={group.name}
                      followsContinueRow={tabsWithContinue.includes(
                        chosenTabKey,
                      )}
                      creator={group.creator}
                      pointer={group.pointer}
                      section={group.section}
                      {listedBy}
                      listSeries={group.listSeries}
                      countSeries={group.countSeries}
                      {listed}
                      {libraryChanges}
                      untilMovable={untilCoversMayMove}
                      {covers}
                      kept={keptSections.takeGroup(group.key)}
                      keeps={(keep: KeepGroup) =>
                        groupKeepers.add(group.key, keep)}
                    />
                  {/each}
                </div>
              {:else}
                <div class={PAGE_INSET} data-tab-page={chosenTabKey}>
                  <FastScroll total={seriesCount.count} {letterAt} />
                  {@render seriesGrid(chosenPage, covers)}
                </div>
              {/if}
            </div>
          </div>
          {#if emptyCause === undefined && selection.isSelecting && (selection.count > 0 || isPickingOnAndroid) && !commandsOnTop && !isMac && !isLinux}
            {#if isIos}
              <IosSelectionActions
                {keepsLabels}
                reveal={revealSelectionActions}
                isSpread={isIosPhone}
                onLabels={labelPicked}
                onMarkRead={markPickedRead}
                onDelete={() => {
                  removal.ask(seriesTargets(selection.picked));
                }}
              />
            {:else}
              <LibrarySelectionActions
                count={selection.count}
                reveal={revealSelectionActions}
                {keepsLabels}
                onLabels={labelPicked}
                onMarkRead={markPickedRead}
                onDelete={() => {
                  removal.ask(seriesTargets(selection.picked));
                }}
              />
            {/if}
          {/if}
        {/if}
      {/if}
      {#if isLinux && selection.isSelecting && !isEmpty}
        <LinuxSelectionBar
          count={selection.count}
          total={seriesCount.count ?? selection.count}
          reveal={revealSelectionActions}
          {keepsLabels}
          onSelectAll={() => {
            void wholeTab.selectAll();
          }}
          onLabels={labelPicked}
          onMarkRead={markPickedRead}
          onDelete={() => {
            removal.ask(seriesTargets(selection.picked));
          }}
          onCancel={endSelecting}
        />
      {/if}
    </div>
    {#if isDocked && !isLinux && chosenListing !== undefined}
      {@render filterPanel(chosenListing)}
    {/if}
  </div>
{/snippet}

{#if isLinux}
  <div
    data-page-wrapper
    class={isPageBesidePanel
      ? "-me-page-end -mbe-page-bottom grid grid-cols-docked-panel"
      : "contents"}
  >
    <div
      data-page-wrapper
      data-beside-panel={isPageBesidePanel ? "" : undefined}
      class={isPageBesidePanel
        ? "flex flex-col pe-page-end pbe-page-bottom covers-fit-beside-panel min-inline-none"
        : "contents"}
    >
      {@render libraryPage()}
    </div>
    {#if isDocked && chosenListing !== undefined}
      {@render filterPanel(chosenListing)}
    {/if}
  </div>
{:else}
  {@render libraryPage()}
{/if}
