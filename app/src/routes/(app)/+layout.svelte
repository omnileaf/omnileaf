<script lang="ts">
  import BottomEdge from "#lib/page/BottomEdge.svelte";
  import { onMount, tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import { goto, preloadCode } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { getThemeSetting } from "#lib/appearance/theme.svelte.ts";
  import AppKeyboardShortcuts from "#lib/keyboard/AppKeyboardShortcuts.svelte";
  import { commands, type HomeArrival } from "#lib/ipc/bindings.ts";
  import { getLanguageSetting } from "#lib/language/language.svelte.ts";
  import {
    homeArrivalNotice,
    takeHomeArrival,
  } from "#lib/library/home-arrival.ts";
  import AddingToasts from "#lib/library/AddingToasts.svelte";
  import { CORE_FOLDER_SCANS } from "#lib/library/folder-scans.ts";
  import {
    LabelFailures,
    setLabelFailures,
  } from "#lib/library/label-failures.svelte.ts";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import { LibraryFolders } from "#lib/library/library-folders.svelte.ts";
  import { getLibraryReturn } from "#lib/library/library-return.ts";
  import {
    setTapOpenTabSetting,
    tapOpenTabSettingForDocument,
  } from "#lib/navigation/tap-open-tab.svelte.ts";
  import { getAnimationsSetting } from "#lib/appearance/animations.svelte.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { afterNextPaint } from "#lib/page/after-next-paint.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { getAndroidBackPreview } from "#lib/navigation/android-back-preview.svelte.ts";
  import AppNavigation from "#lib/navigation/AppNavigation.svelte";
  import { openTabTap } from "#lib/navigation/open-tab-tap.ts";
  import {
    getHistoryEntries,
    makeBackGoUp,
    setBackGoesUp,
  } from "#lib/navigation/back-goes-up.ts";
  import {
    isPaneToggledBy,
    PANE_SHORTCUT,
  } from "#lib/navigation/pane-shortcut.ts";
  import {
    hasCoverGlow,
    isSectionRoot,
    sectionOf,
    showsTopTabBar,
  } from "#lib/navigation/sections.ts";
  import {
    setSidebarSetting,
    sidebarSettingForDocument,
  } from "#lib/navigation/sidebar.svelte.ts";
  import SwipeableMain from "#lib/navigation/SwipeableMain.svelte";
  import { focusedTabHref, focusTab } from "#lib/navigation/tab-focus.ts";
  import TopTabBar from "#lib/navigation/TopTabBar.svelte";
  import { getNotices } from "#lib/notices/notices.ts";
  import { reportCaptureForDocument } from "#lib/problem-report/report-capture.svelte.ts";
  import Toasts from "#lib/notices/Toasts.svelte";
  import {
    isModalOverNotices,
    setSnackbarRoom,
  } from "#lib/notices/toast-room.ts";
  import FindFolderSheet from "#lib/library/FindFolderSheet.svelte";
  import { askMissingFolders } from "#lib/library/missing-folders.ts";
  import { noticingFolderFinder } from "#lib/library/noticing-folder-finder.ts";
  import { fixProblem } from "#lib/problems/fix-problem.ts";
  import { getBackupWorks } from "#lib/backups/backup-work.svelte.ts";
  import { readBackupsStopped } from "#lib/backups/backups-stopped.ts";
  import { OffersBackups } from "#lib/backups/offers-backups.svelte.ts";
  import {
    NeedsAttention,
    type Problem,
    setNeedsAttention,
  } from "#lib/problems/needs-attention.svelte.ts";
  import NeedsAttentionSheet from "#lib/problems/NeedsAttentionSheet.svelte";
  import NeedsAttentionSidebarItem from "#lib/problems/NeedsAttentionSidebarItem.svelte";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { standInNumbers } from "#lib/screenshot-mode/stand-in-numbers.ts";
  import QuickOpen from "#lib/search/QuickOpen.svelte";
  import { SEARCH_ROUTE_ID } from "#lib/search/search-route.ts";
  import {
    setStorageCheck,
    StorageCheck,
  } from "#lib/storage/storage-check.svelte.ts";
  import { QuickOpenState } from "#lib/search/quick-open-state.svelte.ts";
  import { bottomSearch } from "#lib/navigation/bottom-search.svelte.ts";
  import { shownBackLink } from "#lib/navigation/back-link.ts";
  import { paneFoldQuery, WindowWidth } from "#lib/page/breakpoints.ts";
  import OwnForm from "#lib/page/OwnForm.svelte";
  import { holdPhoneForm } from "#lib/page/phone-form.svelte.ts";
  import { ThisDevice } from "#lib/page/this-device.svelte.ts";
  import {
    hasTopTabBar,
    isPhone,
    isPointer,
    phoneOf,
    usesCommandKey,
  } from "#lib/page/platform.ts";
  import { READER_ROUTE_ID } from "#lib/reader/reader-route.ts";
  import LowSpaceNotice from "#lib/storage/LowSpaceNotice.svelte";
  import { type Shortcut, shortcut } from "#lib/shortcut.ts";
  import {
    offersUpdateCheck,
    startUpdateCheck,
  } from "#lib/updates/update-check.svelte.ts";
  import {
    noticeWords,
    startUpdateNotices,
  } from "#lib/updates/update-notices.svelte.ts";
  import { glideToTop, jumpToTop } from "#lib/virtual-grid/go-to-top.ts";

  import type { LayoutProps } from "./$types";

  const EDIT_DETAILS_ROUTE = "/(app)/series/[id]/edit";

  let { children, data }: LayoutProps = $props();

  holdPhoneForm("iphone");

  const language = getLanguageSetting();
  const LIBRARY_ROUTE = "/(app)";
  const notices = getNotices();
  notices.snackbarRoom.release();
  setSnackbarRoom(notices.snackbarRoom);
  const backupWorks = getBackupWorks();
  setLabelFailures(new LabelFailures(notices));
  const theme = getThemeSetting();
  const screenshotMode = getScreenshotMode();
  const reportCapture = reportCaptureForDocument();
  const backGoesUp = setBackGoesUp(
    makeBackGoUp(undefined, getHistoryEntries()),
  );
  const libraryReturn = getLibraryReturn();
  const quickOpen = new QuickOpenState();
  const sidebar = setSidebarSetting(sidebarSettingForDocument());
  const tapOpenTab = setTapOpenTabSetting(tapOpenTabSettingForDocument());
  const animations = getAnimationsSetting();
  const androidBack = getAndroidBackPreview();

  function tapOpenSection(event: MouseEvent): void {
    const main = document.querySelector("main");
    const tap = openTabTap({
      isTurnedOn: phone === "ios" || tapOpenTab.isOn,
      isScrolled: (main?.scrollTop ?? 0) > 0,
      isOnFirstPage: isSectionRoot(page.route.id),
    });
    if (tap === "firstPage") {
      return;
    }
    event.preventDefault();
    if (tap === "scrollToTop" && main !== null) {
      if (animations.moves("navigation")) {
        void glideToTop(main);
      } else {
        jumpToTop(main);
      }
    }
  }
  const storage = setStorageCheck(new StorageCheck(commands, reportFailure));
  const updateCheck = startUpdateCheck(notices);
  const updateNotices = startUpdateNotices(notices);
  const offersBackups = new OffersBackups();
  const needsAttention = setNeedsAttention(
    new NeedsAttention(
      {
        missingFolders: askMissingFolders,
        storageUse: () => storage.use,
        backupsStopped: () => readBackupsStopped(offersBackups.isOn),
      },
      reportFailure,
    ),
  );
  const folderFinder = noticingFolderFinder(
    notices,
    () => needsAttention.refresh(),
    () => screenshotMode.isOn,
  );
  let isShowingShortcuts = $state(false);

  reportCapture.useHistoryModel(backGoesUp);

  function goBack(): void {
    shownBackLink(document)?.click();
  }
  const keyboardOnlyShortcuts = $derived<readonly Shortcut[]>(
    isPointer(data.appInfo.platform)
      ? [
          {
            key: "?",
            run: () => {
              isShowingShortcuts = true;
            },
          },
          usesCommandKey(data.appInfo.platform)
            ? { key: "[", command: data.appInfo.platform, run: goBack }
            : { key: "ArrowLeft", alt: true, run: goBack },
          {
            key: ",",
            command: data.appInfo.platform,
            shift: false,
            run: () => {
              void goto(resolve("/(app)/settings"));
            },
          },
        ]
      : [],
  );

  const width = new WindowWidth({
    isOwn: untrack(() => data.appInfo.platform) === "android",
  });
  const device = new ThisDevice();
  const phone = $derived(phoneOf(data.appInfo.platform, width.current));
  const tapsOpenTab = $derived(
    phone !== undefined || data.appInfo.platform === "android",
  );
  const isPaneCompact = new MediaQuery(
    paneFoldQuery(untrack(() => data.appInfo.platform)),
  );
  const isTabBarCollapsed = $derived(
    phone === "ios" &&
      (page.route.id === SEARCH_ROUTE_ID || bottomSearch.open !== undefined),
  );
  const isTabBarAfterPage = $derived(
    isPhone(data.appInfo.platform, width.current),
  );
  let wasTabBarAfterPage = untrack(() => isTabBarAfterPage);

  $effect.pre(() => {
    if (isTabBarAfterPage === wasTabBarAfterPage) {
      return;
    }
    wasTabBarAfterPage = isTabBarAfterPage;
    const href = focusedTabHref();
    if (href !== undefined) {
      void tick().then(() => {
        focusTab(href);
      });
    }
  });
  const isSearchViewOpen = $derived(
    page.route.id === SEARCH_ROUTE_ID && phone === "android",
  );
  const wordingContext = $derived({
    usesStandIns: screenshotMode.isOn,
    device: device.word,
  });

  function fix(problem: Problem): void {
    void fixProblem(
      problem,
      folderFinder,
      notices,
      screenshotMode,
      backupWorks.unheld,
    ).then(() => needsAttention.gather());
  }

  async function showHomeArrival(arrival: HomeArrival): Promise<void> {
    const folders = new LibraryFolders(
      commands.libraryFolders,
      libraryReturn.forgettingOnFolderRemoval(commands.removeLibraryFolder),
      commands.libraryFolderBookCount,
    );
    await folders.load();
    const notice = await standInNumbers.composed(() =>
      homeArrivalNotice(arrival, folders.list, {
        platform: data.appInfo.platform,
        usesStandIns: screenshotMode.isOn,
      }),
    );
    if (notice !== undefined) {
      notices.show(notice);
    }
  }

  function checkForUpdatesIfDue(): void {
    if (offersUpdateCheck(data.appInfo)) {
      void updateCheck.checkIfDue();
    }
  }

  function checkForUpdatesOnReturn(): void {
    if (document.visibilityState === "visible") {
      checkForUpdatesIfDue();
    }
  }

  /** WebKit starts no animation while a stylesheet loads, so everywhere but on Android the reader's is asked for at once. */
  function fetchReaderAhead(): void {
    preloadCode(READER_ROUTE_ID).catch(reportFailure);
  }

  onMount(() => {
    if (currentPlatform() === "android") {
      afterNextPaint(fetchReaderAhead);
    } else {
      fetchReaderAhead();
    }
    const arrival = takeHomeArrival(data.homeArrival);
    if (arrival !== null) {
      void showHomeArrival(arrival);
    }
    void storage.check();
    void needsAttention.gather();
    checkForUpdatesIfDue();
    if (offersUpdateCheck(data.appInfo)) {
      void updateNotices.keepWords(noticeWords());
    }
    const stopListening = listenForLibraryChanges(() => {
      void needsAttention.gather();
    }, reportFailure);
    return () => {
      stopListening();
      needsAttention.stop();
    };
  });
</script>

<svelte:document onvisibilitychange={checkForUpdatesOnReturn} />

<svelte:window
  {@attach shortcut({
    key: "k",
    command: data.appInfo.platform,
    shift: false,
    inTextFields: true,
    run: () => {
      quickOpen.open();
    },
  })}
  {@attach shortcut(...keyboardOnlyShortcuts)}
  {@attach shortcut({
    key: PANE_SHORTCUT.letter.toLowerCase(),
    command: data.appInfo.platform,
    shift: PANE_SHORTCUT.shift,
    inTextFields: true,
    run: () => {
      if (
        isPaneToggledBy(data.appInfo.platform, {
          isCompact: isPaneCompact.current,
        })
      ) {
        sidebar.toggle();
      }
    },
  })}
/>

{#snippet attention({ isFolded }: { isFolded: boolean })}
  <NeedsAttentionSidebarItem
    problems={needsAttention.problems}
    context={wordingContext}
    {isFolded}
    onFix={fix}
  />
{/snippet}

{#snippet navigation()}
  {#if page.route.id !== EDIT_DETAILS_ROUTE}
    {#key language.resolved}
      {#if hasTopTabBar(data.appInfo.platform, width.current)}
        {#if showsTopTabBar(page.route.id)}
          <TopTabBar
            current={sectionOf(page.url.pathname)}
            isOverGlow={hasCoverGlow(page.route.id)}
          />
        {/if}
      {:else}
        {#if !isSearchViewOpen}
          <AppNavigation
            current={sectionOf(page.url.pathname)}
            isCollapsed={isTabBarCollapsed}
            openSearch={bottomSearch.open}
            isAbovePage={androidBack.isLifted}
            onOpenTabTap={tapsOpenTab ? tapOpenSection : undefined}
            historyMoves={backGoesUp}
            attention={isPointer(data.appInfo.platform) &&
            needsAttention.problems.length > 0
              ? attention
              : undefined}
          />
        {/if}
      {/if}
    {/key}
  {/if}
{/snippet}

<div
  class="flex flex-col-reverse overflow-x-clip block-dvh medium:flex-row android:min-medium:flex-row desktop-shell:flex-row windows:desktop-shell:bg-shell-ground"
>
  {#if !isTabBarAfterPage}
    {@render navigation()}
  {/if}
  <SwipeableMain
    isIos={data.appInfo.platform === "ios"}
    isAndroid={data.appInfo.platform === "android"}
    isFullScreen={page.route.id === EDIT_DETAILS_ROUTE}
  >
    {#key language.resolved}
      {@render children()}
    {/key}
  </SwipeableMain>
  {#if phone === "ios" && !isTabBarCollapsed && page.route.id !== EDIT_DETAILS_ROUTE}
    <div class="order-2"><BottomEdge /></div>
  {/if}
  {#if isTabBarAfterPage}
    {@render navigation()}
  {/if}
  <div
    class={[
      "relative order-1 desktop-shell:max-medium:fixed desktop-shell:max-medium:inset-x-none desktop-shell:max-medium:inset-be-none",
      isModalOverNotices() ? "z-dialog" : "z-notice",
    ]}
  >
    {#key language.resolved}
      <Toasts
        {notices}
        platform={data.appInfo.platform}
        theme={theme.resolved}
      />
    {/key}
  </div>
</div>
<OwnForm>
  {#key language.resolved}
    <NeedsAttentionSheet
      attention={needsAttention}
      context={wordingContext}
      onFix={fix}
    />
  {/key}
  <FindFolderSheet finder={folderFinder} platform={data.appInfo.platform} />
  <LowSpaceNotice {storage} device={wordingContext.device} />
  <AddingToasts
    source={CORE_FOLDER_SCANS}
    {notices}
    usesStandIns={screenshotMode.isOn}
    showBooks={() =>
      page.route.id === LIBRARY_ROUTE
        ? undefined
        : () => {
            void goto(resolve(LIBRARY_ROUTE));
          }}
  />

  <AppKeyboardShortcuts
    isOpen={isShowingShortcuts}
    platform={data.appInfo.platform}
    onClose={() => {
      isShowingShortcuts = false;
    }}
  />
  {#key language.resolved}
    <QuickOpen
      platform={data.appInfo.platform}
      {quickOpen}
      isSidebarHidden={sidebar.isHidden}
      usesStandIns={screenshotMode.isOn}
      finder={folderFinder}
      missingFolders={needsAttention.problems.flatMap((problem) =>
        problem.kind === "missingFolder" ? [problem.missing] : [],
      )}
      onListingChosen={() => {
        libraryReturn.forgetForChosenListing();
      }}
    />
  {/key}
</OwnForm>
