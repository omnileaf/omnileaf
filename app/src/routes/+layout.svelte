<script lang="ts">
  import { ownExcursions, rescanLeftUnread } from "#lib/page/own-excursions.ts";
  import ReportCaptureLayer from "#lib/problem-report/ReportCaptureLayer.svelte";
  import { BitsConfig } from "bits-ui";
  import { onMount, untrack } from "svelte";

  import { afterNavigate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { navigating, page } from "$app/state";

  import { LinkOpening } from "#lib/about/link-opening.svelte.ts";
  import { rememberBackupNoticeWords } from "#lib/backups/backup-notice-words.ts";
  import { backupResultsTeller } from "#lib/backups/backup-results.ts";
  import {
    BackupWorks,
    CORE_BACKUP_WORK,
    setBackupWorks,
  } from "#lib/backups/backup-work.svelte.ts";
  import {
    coloursSettingForDocument,
    setColoursSetting,
  } from "#lib/appearance/colours.svelte.ts";
  import { reducedMotion } from "#lib/appearance/reduced-motion.svelte.ts";
  import { systemBarsTheme, type Theme } from "#lib/appearance/theme.ts";
  import {
    setThemeSetting,
    themeSettingForDocument,
  } from "#lib/appearance/theme.svelte.ts";
  import {
    followWallpaperColours,
    type WallpaperResolution,
  } from "#lib/appearance/wallpaper-colours.ts";
  import {
    crashReportSettingForDocument,
    setCrashReportSetting,
  } from "#lib/crash-report/choice.svelte.ts";
  import {
    CrashReporting,
    setCrashReporting,
  } from "#lib/crash-report/crash-reporting.svelte.ts";
  import CrashReportPrompt from "#lib/crash-report/CrashReportPrompt.svelte";
  import { appInterfaceErrors } from "#lib/crash-report/interface-error-relay.ts";
  import type { PromptLook } from "#lib/crash-report/look.ts";
  import IconActionsSync from "#lib/icon-actions/IconActionsSync.svelte";
  import { androidArtwork } from "#lib/icons/android-artwork.ts";
  import {
    type AndroidAppearance,
    type AndroidColours,
    commands,
  } from "#lib/ipc/bindings.ts";
  import {
    FolderOrderOffers,
    shareFolderOrderOffers,
  } from "#lib/library/folder-order-offers.ts";
  import {
    CORE_FOLDER_SCANS,
    followFolderScans,
  } from "#lib/library/folder-scans.ts";
  import {
    FolderRemovals,
    shareFolderRemovals,
  } from "#lib/library/folder-removals.ts";
  import { followPressRipples } from "#lib/components/ui/ripple/press-ripple.ts";
  import { followPressSinks } from "#lib/components/ui/ripple/press-sink.ts";
  import { followTouches } from "#lib/haptics/touch-response.ts";
  import {
    followHistoryForBack,
    tellAndroidHowFarBack,
  } from "#lib/navigation/android-back.ts";
  import {
    AndroidBackPreview,
    setAndroidBackPreview,
  } from "#lib/navigation/android-back-preview.svelte.ts";
  import {
    followHistoryEntries,
    setHistoryEntries,
  } from "#lib/navigation/back-goes-up.ts";
  import { hearLinkTaps, setLinkTaps } from "#lib/navigation/link-taps.ts";
  import { setOpenGroupsMemory } from "#lib/history/open-groups.ts";
  import { isLeavingGuarded } from "#lib/navigation/leave-guard.ts";
  import { showOpeningPage } from "#lib/navigation/restored-route.ts";
  import { giveBackOverlayEntriesBeforeLeavingPage } from "#lib/navigation/overlay-back.ts";
  import { followPageOpenings } from "#lib/navigation/page-opening.ts";
  import { READER_ROUTE_ID } from "#lib/reader/reader-route.ts";
  import { followReaderOrigin } from "#lib/reader/reader-origin.ts";
  import {
    LibraryReturn,
    setLibraryReturn,
  } from "#lib/library/library-return.ts";
  import {
    rescanEveryFolder,
    rescanFolderOnce,
  } from "#lib/library/rescan-folder.ts";
  import {
    CoalescedRescan,
    setEveryFolderRescan,
  } from "#lib/library/coalesced-rescan.ts";
  import {
    HiddenFileTypes,
    setHiddenFileTypes,
  } from "#lib/library/hidden-file-types.svelte.ts";
  import {
    languageSettingForDocument,
    setLanguageSetting,
  } from "#lib/language/language.svelte.ts";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { followSystemAppLanguage } from "#lib/language/system-app-language.ts";
  import {
    ReaderBookmarks,
    setReaderBookmarks,
  } from "#lib/reader/reader-bookmarks.svelte.ts";
  import { Notices, setNotices } from "#lib/notices/notices.ts";
  import {
    setUndoSetting,
    undoSettingForDocument,
  } from "#lib/notices/undo-setting.svelte.ts";
  import { afterNextPaint } from "#lib/page/after-next-paint.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import OwnForm from "#lib/page/OwnForm.svelte";
  import { SeenPage } from "#lib/page/seen-page.ts";
  import { isPhoneOnItsSide, WindowWidth } from "#lib/page/breakpoints.ts";
  import { restsOnKeyboard } from "#lib/page/keyboard-inset.ts";
  import { followWindowBackdropOnceThemed } from "#lib/page/display-modes.ts";
  import { isPhone, isPointer, opensHandedFiles } from "#lib/page/platform.ts";
  import { followWindowActivity } from "#lib/page/window-activity.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    BookPresence,
    setBookPresence,
  } from "#lib/reader/book-presence.svelte.ts";
  import LibraryProblemScreen from "#lib/problems/LibraryProblemScreen.svelte";
  import {
    PreviousScreens,
    setPreviousScreens,
  } from "#lib/navigation/previous-screens.ts";
  import { entryBehind } from "#lib/navigation/ways-back.ts";
  import {
    ScreenMemory,
    ScrollMemory,
    setScrollMemory,
  } from "#lib/navigation/scroll-memory.ts";
  import {
    screenshotModeForDocument,
    setScreenshotMode,
  } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { standInNumbers } from "#lib/screenshot-mode/stand-in-numbers.ts";
  import { standInSource } from "#lib/screenshot-mode/stand-in-source.ts";
  import { readAllFolders } from "#lib/library/library-folders.svelte.ts";
  import { tellFoldersPickedTooLate } from "#lib/library/folder-picked-too-late.ts";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import {
    scheduledRescansSettingForDocument,
    setScheduledRescansSetting,
  } from "#lib/scheduled-rescans/scheduled-rescans.svelte.ts";
  import {
    readerReturnsFor,
    setReaderReturns,
  } from "#lib/navigation/reader-returns.ts";
  import {
    setSwipeActionsSetting,
    swipeActionsSettingForDocument,
  } from "#lib/series/swipe-actions.svelte.ts";
  import {
    setSkipUpNextSetting,
    skipUpNextSettingForDocument,
  } from "#lib/up-next/skip-up-next.svelte.ts";
  import {
    setSmartFeatures,
    smartFeaturesForDocument,
  } from "#lib/reader/smart-features.svelte.ts";
  import {
    opensOnSettingForDocument,
    setOpensOnSetting,
  } from "#lib/general/opens-on.svelte.ts";
  import {
    setTimeFormatSetting,
    timeFormatSettingForDocument,
  } from "#lib/general/time-format.svelte.ts";
  import { followSystemClock } from "#lib/general/system-clock.ts";
  import { browserPreferenceStore } from "#lib/preferences/stored-preference.ts";
  import { ANIMATIONS_PREFERENCE_KEY } from "#lib/appearance/animations-preference.ts";
  import {
    animationsSettingForDocument,
    setAnimationsSetting,
  } from "#lib/appearance/animations.svelte.ts";
  import ScreenshotModeAnnouncement from "#lib/screenshot-mode/ScreenshotModeAnnouncement.svelte";
  import ScreenshotModeNotice from "#lib/screenshot-mode/ScreenshotModeNotice.svelte";
  import {
    screenshotModeShortcutForDocument,
    setScreenshotModeShortcut,
  } from "#lib/screenshot-mode/shortcut-setting.svelte.ts";
  import { SEARCH_ROUTE_ID } from "#lib/search/search-route.ts";
  import { shortcut } from "#lib/shortcut.ts";
  import FileDropSync from "#lib/drop/FileDropSync.svelte";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import FileOpenSync from "#lib/open-file/FileOpenSync.svelte";
  import TrayMenuSync from "#lib/tray/TrayMenuSync.svelte";

  import type { LayoutProps } from "./$types";

  import "../app.css";

  const APP_ROUTES = "/(app)";
  /** Android acknowledges the window's appearance request before SystemUI finishes applying the glyph tint. */
  const ANDROID_STATUS_BAR_HANDOFF_MS = 300;

  let { data, children }: LayoutProps = $props();

  const themeSetting = setThemeSetting(themeSettingForDocument());
  const keepsThemeNatively = untrack(() => data.appInfo.platform) === "android";
  let isThemeKept = $state(!keepsThemeNatively);
  if (keepsThemeNatively) {
    void commands.rememberedTheme().then((kept) => {
      if (kept.status === "ok") {
        themeSetting.adopt(kept.data);
      } else {
        reportError(kept.error);
      }
      isThemeKept = true;
    });
  }
  const colours = setColoursSetting(coloursSettingForDocument());
  const startingColours = untrack(() => data.androidColours);
  let followedWallpaper = $state<WallpaperResolution>();
  const loadedWallpaper = $derived(data.androidColours?.resolution);
  const wallpaperSurfaces = $derived(
    (loadedWallpaper?.request ?? 0) > (followedWallpaper?.request ?? 0)
      ? loadedWallpaper?.surfaces
      : followedWallpaper?.surfaces,
  );
  const language = setLanguageSetting(languageSettingForDocument());
  standInNumbers.connect(standInSource(reportFailure));
  const screenshotMode = setScreenshotMode(
    screenshotModeForDocument({
      setOn: async (isOn) => {
        if (data.libraryProblem === null) {
          await commands.setScreenshotMode(isOn);
        }
      },
      reportFailure,
    }),
  );
  $effect(() => {
    if (!screenshotMode.isOn) {
      return undefined;
    }
    return listenForLibraryChanges(() => {
      standInNumbers.refresh();
    }, reportFailure);
  });
  const startsInScreenshotMode = screenshotMode.isOn;
  const engineReadyAtStart = screenshotMode.engineReady;
  const screenshotModeShortcut = setScreenshotModeShortcut(
    screenshotModeShortcutForDocument(),
  );
  const crashReportSetting = setCrashReportSetting(
    crashReportSettingForDocument(),
  );
  const crashReporting = setCrashReporting(
    new CrashReporting(commands, crashReportSetting),
  );
  const scheduledRescans = setScheduledRescansSetting(
    scheduledRescansSettingForDocument(),
  );
  setSkipUpNextSetting(skipUpNextSettingForDocument());
  const smartFeatures = setSmartFeatures(smartFeaturesForDocument());
  setOpensOnSetting(opensOnSettingForDocument());
  const timeFormat = setTimeFormatSetting(timeFormatSettingForDocument());
  const animations = setAnimationsSetting(animationsSettingForDocument());
  const pressMotion = new AndroidMotion("navigation");
  setSwipeActionsSetting(swipeActionsSettingForDocument());
  const undo = setUndoSetting(undoSettingForDocument());
  shareFolderRemovals(new FolderRemovals());
  const folderOrders = shareFolderOrderOffers(
    new FolderOrderOffers(browserPreferenceStore()),
  );
  const seenPage = new SeenPage(
    () => data.appInfo.platform,
    async () => {
      const covering = await commands.appLockCovering();
      return covering.status === "ok" && covering.data;
    },
  );
  const notices = setNotices(
    new Notices(
      () => undo.rules,
      undefined,
      undefined,
      () => commands.screenReaderIsRunning(),
      seenPage,
    ),
  );
  const readerBookmarks = setReaderBookmarks(
    new ReaderBookmarks(
      notices,
      commands,
      () => screenshotMode.isOn,
      () => screenshotMode.engineReady,
    ),
  );
  screenshotMode.onMaskChanged(() => {
    if (screenshotMode.isOn) {
      readerBookmarks.clearNoteDrafts();
    }
  });
  const everyFolderRescan = setEveryFolderRescan(
    new CoalescedRescan(rescanEveryFolder, notices),
  );
  setHiddenFileTypes(
    new HiddenFileTypes(
      {
        list: commands.hiddenFileTypes,
        hide: commands.hideFileType,
        hideLike: commands.hideFilesLike,
        show: commands.showFileType,
      },
      everyFolderRescan,
    ),
  );
  const bookPresence = setBookPresence(new BookPresence());
  const backupWorks = new BackupWorks(CORE_BACKUP_WORK, {
    isSeen: () => !seenPage.isHidden(),
    isBookOpen: () => bookPresence.isOpen,
  });
  setBackupWorks(backupWorks);
  seenPage.onChange(() => {
    backupWorks.check();
  });
  $effect(() => {
    if (!bookPresence.isOpen) {
      untrack(() => {
        backupWorks.check();
      });
    }
  });
  const libraryReturn = setLibraryReturn(new LibraryReturn(resolve("/(app)")));
  const previousScreens = setPreviousScreens(
    new PreviousScreens(
      () => screenshotMode.isOn,
      (pathname) => libraryReturn.comesBackAsCopied(pathname),
      (pathname) => libraryReturn.comesBackAsLeft(pathname),
    ),
  );
  setScrollMemory(new ScrollMemory());
  setOpenGroupsMemory(new ScreenMemory());
  const readerReturns = setReaderReturns(readerReturnsFor(document));
  const historyEntries = setHistoryEntries(followHistoryEntries());
  setAndroidBackPreview(
    new AndroidBackPreview({
      isMotionReduced: () => !animations.moves("navigation"),
      areAnimationsRemoved: () =>
        reducedMotion.isRemoved || !animations.isOn("navigation"),
      pageBehind: () => {
        const shown = navigating.to?.url ?? page.url;
        const behind = entryBehind(shown.pathname, historyEntries.paths);
        return behind === undefined ? undefined : previousScreens.of(behind);
      },
      isCurrent: (copy) => previousScreens.isCurrent(copy),
    }),
  );
  onMount(() =>
    screenshotMode.onMaskChanged(() => {
      readerReturns.forgetLists();
    }),
  );
  afterNavigate(({ to, shallow }) => {
    if (!shallow && to?.route.id !== READER_ROUTE_ID) {
      readerReturns.arrived({
        isSearchBehind: historyEntries.paths
          .slice(0, -1)
          .includes(resolve(SEARCH_ROUTE_ID)),
      });
    }
  });
  setLinkTaps(hearLinkTaps());
  followHistoryForBack(() => data.appInfo.platform);
  followReaderOrigin();
  giveBackOverlayEntriesBeforeLeavingPage();
  followPageOpenings();
  const mayAndroidsBackKeepThePage = $derived(
    data.appInfo.platform === "android"
      ? navigating.to !== null || isLeavingGuarded()
      : undefined,
  );
  $effect(() => {
    if (mayAndroidsBackKeepThePage !== undefined) {
      untrack(tellAndroidHowFarBack);
    }
  });
  $effect(() =>
    data.appInfo.platform === "android"
      ? followPressRipples(document)
      : undefined,
  );
  $effect(() =>
    pressMotion.isInPhoneForm ? followPressSinks(document) : undefined,
  );
  $effect(() =>
    isPointer(data.appInfo.platform) ? undefined : followTouches(document),
  );
  $effect(() => {
    const { platform } = data.appInfo;
    const visual = window.visualViewport;
    const isIosPhone =
      platform === "ios" &&
      (width.current === "compact" || isPhoneOnItsSide(platform));
    return isIosPhone && visual !== null
      ? restsOnKeyboard(visual, document.documentElement)
      : undefined;
  });
  afterNavigate(({ type }) => {
    if (type === "enter") {
      void showOpeningPage(data.pageToRestore, data.appInfo.platform);
    }
  });

  function settleScreenshotMode(): void {
    screenshotMode.settle();
  }

  const keepsOwnReturns = $derived(data.appInfo.platform === "android");
  const rescansOnReturn = $derived(
    !isPointer(data.appInfo.platform) && data.libraryProblem === null,
  );

  function followColours(): void {
    void followWallpaperColours(data.appInfo.platform, colours.choice).then(
      (resolution) => {
        if (resolution !== undefined) {
          followedWallpaper = resolution;
        }
      },
    );
  }

  function followSystemLanguage(): void {
    void followSystemAppLanguage(data.appInfo.platform, language);
  }

  function followPhoneClock(): void {
    void followSystemClock(data.appInfo.platform, timeFormat);
  }

  const rereadsColoursOnFocus = $derived(data.appInfo.platform === "windows");
  let androidAppearanceRefresh = $state(0);

  function followFocus(): void {
    settleScreenshotMode();
    if (rereadsColoursOnFocus) {
      followColours();
    }
  }

  function followVisibility(): void {
    settleScreenshotMode();
    if (document.visibilityState === "visible") {
      followColours();
      if (
        keepsThemeNatively &&
        (colours.choice === "wallpaper" || lastAndroidStatus?.theme === null)
      ) {
        androidAppearanceRefresh += 1;
      }
      followSystemLanguage();
      followPhoneClock();
    }
    if (document.visibilityState === "hidden") {
      ownExcursions.hidden();
      return;
    }
    const ownReturn = ownExcursions.returned();
    if (!rescansOnReturn) {
      return;
    }
    if (keepsOwnReturns && ownReturn !== undefined) {
      rescanLeftUnread(ownReturn, rescanFolderOnce);
      return;
    }
    void everyFolderRescan.request("quiet");
  }

  let matchingSystemBars = Promise.resolve();
  let lastAndroidStatus:
    { readonly theme: Theme | null; readonly isReader: boolean } | undefined;
  let isAndroidStatusBarSettling = $state(false);
  $effect(() => {
    if (!isThemeKept) {
      return;
    }
    const backdrop = data.appInfo.windowBackdrop;
    const isReader = bookPresence.isOpen;
    const shellTheme = themeSetting.resolved;
    const theme = systemBarsTheme(shellTheme, isReader);
    const appearanceRefresh = androidAppearanceRefresh;
    const preference = themeSetting.preference;
    const statusTheme = isReader ? bookPresence.androidStatusBarTheme : null;
    const androidAppearance: AndroidAppearance | null = keepsThemeNatively
      ? {
          theme: shellTheme,
          preference,
          colours: androidColours(wallpaperSurfaces?.[shellTheme]),
          page: isReader ? { kind: "reader", statusTheme } : { kind: "shell" },
        }
      : null;
    const androidStatusTheme = statusTheme ?? theme;
    const priorAndroidStatusTheme =
      lastAndroidStatus === undefined
        ? themeSetting.resolved
        : lastAndroidStatus.theme;
    const protectsStatusBar =
      keepsThemeNatively &&
      (untrack(() => isAndroidStatusBarSettling) ||
        ((isReader || lastAndroidStatus?.isReader === true) &&
          androidStatusTheme !== priorAndroidStatusTheme));
    if (protectsStatusBar) {
      isAndroidStatusBarSettling = true;
    }

    let superseded = false;
    const isSuperseded = (): boolean =>
      superseded || appearanceRefresh !== androidAppearanceRefresh;
    let handoffEnd: ReturnType<typeof setTimeout> | undefined;
    matchingSystemBars = matchingSystemBars
      .then(async () => {
        if (isSuperseded()) {
          return;
        }
        if (protectsStatusBar) {
          await new Promise<void>(afterNextPaint);
        }
        if (isSuperseded()) {
          return;
        }
        if (keepsThemeNatively) {
          lastAndroidStatus = { theme: null, isReader };
        }
        try {
          const matching =
            androidAppearance === null
              ? commands.matchSystemBars(theme, preference, statusTheme)
              : commands.matchAndroidAppearance(androidAppearance);
          await followWindowBackdropOnceThemed(backdrop, matching);
          const { status } = await matching;
          if (keepsThemeNatively && status === "ok") {
            lastAndroidStatus = { theme: androidStatusTheme, isReader };
          }
        } finally {
          if (protectsStatusBar && !isSuperseded()) {
            handoffEnd = setTimeout(() => {
              isAndroidStatusBarSettling = false;
            }, ANDROID_STATUS_BAR_HANDOFF_MS);
          }
        }
      })
      .catch(reportFailure);
    return () => {
      superseded = true;
      clearTimeout(handoffEnd);
    };
  });

  function androidColours(rgb: number | undefined): AndroidColours {
    if (colours.choice === "omnileaf") {
      return { kind: "omnileaf" };
    }
    return rgb === undefined
      ? { kind: "wallpaperFallback" }
      : { kind: "wallpaper", rgb };
  }

  $effect(() => {
    if (data.libraryProblem === null) {
      void commands.setAppLanguage(language.resolved);
    }
  });

  $effect(() => {
    if (data.appInfo.platform === "android") {
      void rememberBackupNoticeWords(language.resolved);
    }
  });

  $effect(() => {
    libraryReturn.forgetUnlessDrawnWith(screenshotMode.isOn);
  });

  let hasFollowedColours = false;
  $effect(() => {
    const shouldRead =
      hasFollowedColours || colours.choice !== startingColours?.choice;
    hasFollowedColours = true;
    if (shouldRead) {
      followColours();
    }
  });

  $effect(followSystemLanguage);

  $effect(followPhoneClock);

  $effect(() => {
    const root = document.documentElement;
    if (animations.stillGroups === "") {
      delete root.dataset.still;
    } else {
      root.dataset.still = animations.stillGroups;
    }
  });

  $effect(() => {
    if (data.libraryProblem === null) {
      void commands.setBookOpen(bookPresence.isBeingRead);
    }
  });

  $effect(() => {
    if (data.libraryProblem === null) {
      void commands.setLearnsReadingSpeed(smartFeatures.learnsReadingSpeed);
    }
  });

  $effect(() => {
    if (data.libraryProblem === null) {
      void commands.setScheduledRescans(
        scheduledRescans.isOnFor(data.appInfo.platform),
      );
    }
  });

  const opening = new LinkOpening(commands.openProjectLink);

  const width = new WindowWidth({
    isOwn: untrack(() => data.appInfo.platform) === "android",
  });
  const promptLook: PromptLook = $derived(
    isPhone(data.appInfo.platform, width.current) ? "phone" : "dialog",
  );

  onMount(() =>
    listenForLibraryChanges(() => {
      readerReturns.forgetIfChanged(commands).catch(reportFailure);
    }, reportFailure),
  );

  onMount(() =>
    data.appInfo.platform === "android"
      ? tellFoldersPickedTooLate(notices, reportFailure)
      : undefined,
  );

  onMount(() => {
    androidArtwork.attachAfterFirstPaint();
    void crashReporting.offerSaved();
    if (data.libraryProblem === null) {
      void everyFolderRescan.request("quiet");
      folderOrders
        .forgetGone(() => readAllFolders(commands.libraryFolders))
        .catch(reportFailure);
    }
    const stopFollowingSight = seenPage.follow();
    const stopFollowingBackups =
      data.appInfo.platform === "android" && data.libraryProblem === null
        ? backupWorks.start(
            backupResultsTeller({
              commands,
              works: backupWorks.unheld,
              notices: () => notices,
              offersUndo: () => !data.isFirstLaunch,
              isUndoOn: () => undo.rules.isOffered,
              usesStandIns: () => screenshotMode.isOn,
            }),
          )
        : undefined;
    const stopFollowingWindow = followWindowActivity(window);
    const stopFollowingFolderOrders =
      data.libraryProblem === null
        ? followFolderScans(CORE_FOLDER_SCANS, [folderOrders])
        : undefined;
    const stopDelivering = appInterfaceErrors.deliverTo((error) => {
      void crashReporting.offerInterfaceError(error);
    });
    return () => {
      stopFollowingSight();
      stopFollowingBackups?.();
      stopFollowingWindow();
      stopFollowingFolderOrders?.();
      stopDelivering();
    };
  });
</script>

<svelte:window
  {@attach shortcut(
    screenshotModeShortcut.shortcut(data.appInfo.platform, () => {
      screenshotMode.toggle();
    }),
  )}
  onfocus={followFocus}
  onpageshow={settleScreenshotMode}
  onstorage={(event: StorageEvent) => {
    if (event.key === ANIMATIONS_PREFERENCE_KEY) {
      animations.reread();
    }
    folderOrders.followStorage(event);
  }}
/>
<svelte:document onvisibilitychange={followVisibility} />

<svelte:head>
  {#key language.resolved}
    <title>{m.app_name()}</title>
  {/key}
</svelte:head>

<BitsConfig dir={getTextDirection(language.resolved)}>
  {#if data.libraryProblem !== null}
    <LibraryProblemScreen problem={data.libraryProblem} {opening} />
  {:else if startsInScreenshotMode}
    {#await engineReadyAtStart then}
      {@render children()}
    {/await}
  {:else}
    {@render children()}
  {/if}
</BitsConfig>
{#if isAndroidStatusBarSettling}
  <div
    aria-hidden="true"
    data-android-status-bar-handoff
    class="pointer-events-none fixed inset-x-none inset-bs-none z-tooltip bg-android-status-bar-handoff block-safe-top"
  ></div>
{/if}
<OwnForm>
  <ScreenshotModeNotice
    platform={data.appInfo.platform}
    offersConfirmation={page.route.id?.startsWith(APP_ROUTES) === true}
  />
  {#key language.resolved}
    <ScreenshotModeAnnouncement
      announcesTurningOn={page.route.id?.startsWith(APP_ROUTES) !== true}
    />
    {#if data.libraryProblem === null && isPointer(data.appInfo.platform)}
      <TrayMenuSync />
    {/if}
    {#if data.libraryProblem === null && !data.isFirstLaunch && opensHandedFiles(data.appInfo.platform)}
      <FileOpenSync />
    {/if}
    {#if data.libraryProblem === null && !data.isFirstLaunch && isPointer(data.appInfo.platform)}
      <FileDropSync />
    {/if}
    {#if data.libraryProblem === null && !data.isFirstLaunch && !isPointer(data.appInfo.platform)}
      <IconActionsSync />
    {/if}
  {/key}
  <CrashReportPrompt reporting={crashReporting} look={promptLook} />
  <ReportCaptureLayer platform={data.appInfo.platform} />
</OwnForm>
