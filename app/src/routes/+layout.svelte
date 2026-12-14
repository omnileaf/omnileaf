<script lang="ts">
  import { onMount, untrack } from "svelte";

  import { afterNavigate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";

  import { LinkOpening } from "#lib/about/link-opening.svelte.ts";
  import {
    coloursSettingForDocument,
    setColoursSetting,
  } from "#lib/appearance/colours.svelte.ts";
  import { systemBarsTheme } from "#lib/appearance/theme.ts";
  import {
    setThemeSetting,
    themeSettingForDocument,
  } from "#lib/appearance/theme.svelte.ts";
  import { followWallpaperColours } from "#lib/appearance/wallpaper-colours.ts";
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
  import { commands } from "#lib/ipc/bindings.ts";
  import { followHistoryForBack } from "#lib/navigation/android-back.ts";
  import {
    followHistoryEntries,
    setHistoryEntries,
  } from "#lib/navigation/back-goes-up.ts";
  import { showOpeningPage } from "#lib/navigation/restored-route.ts";
  import { giveBackOverlayEntriesBeforeLeavingPage } from "#lib/navigation/overlay-back.ts";
  import { followReaderOrigin } from "#lib/reader/reader-origin.ts";
  import {
    LibraryReturn,
    setLibraryReturn,
  } from "#lib/library/library-return.ts";
  import { rescanEveryFolder } from "#lib/library/rescan-folder.ts";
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
  import { followSystemAppLanguage } from "#lib/language/system-app-language.ts";
  import { Notices, setNotices } from "#lib/notices/notices.ts";
  import {
    setUndoSetting,
    undoSettingForDocument,
  } from "#lib/notices/undo-setting.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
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
  import {
    screenshotModeForDocument,
    setScreenshotMode,
  } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import {
    scheduledRescansSettingForDocument,
    setScheduledRescansSetting,
  } from "#lib/scheduled-rescans/scheduled-rescans.svelte.ts";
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
  import { shortcut } from "#lib/shortcut.ts";
  import FileDropSync from "#lib/drop/FileDropSync.svelte";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import FileOpenSync from "#lib/open-file/FileOpenSync.svelte";
  import TrayMenuSync from "#lib/tray/TrayMenuSync.svelte";

  import type { LayoutProps } from "./$types";

  import "../app.css";

  const APP_ROUTES = "/(app)";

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
  const language = setLanguageSetting(languageSettingForDocument());
  const screenshotMode = setScreenshotMode(
    screenshotModeForDocument({
      setOn: (isOn) => commands.setScreenshotMode(isOn),
      reportFailure,
    }),
  );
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
  setSwipeActionsSetting(swipeActionsSettingForDocument());
  const undo = setUndoSetting(undoSettingForDocument());
  const notices = setNotices(
    new Notices(
      () => undo.rules,
      undefined,
      undefined,
      () => commands.screenReaderIsRunning(),
    ),
  );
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
  const libraryReturn = setLibraryReturn(new LibraryReturn(resolve("/(app)")));
  setPreviousScreens(
    new PreviousScreens(
      () => screenshotMode.isOn,
      (pathname) => libraryReturn.comesBackAsCopied(pathname),
      (pathname) => libraryReturn.comesBackAsLeft(pathname),
    ),
  );
  setHistoryEntries(followHistoryEntries());
  followHistoryForBack(() => data.appInfo.platform);
  followReaderOrigin();
  giveBackOverlayEntriesBeforeLeavingPage();
  afterNavigate(({ type }) => {
    if (type === "enter") {
      void showOpeningPage(data.pageToRestore, data.appInfo.platform);
    }
  });

  function settleScreenshotMode(): void {
    screenshotMode.settle();
  }

  const rescansOnReturn = $derived(
    !isPointer(data.appInfo.platform) && data.libraryProblem === null,
  );

  function followColours(): void {
    void followWallpaperColours(data.appInfo.platform, colours.choice);
  }

  function followSystemLanguage(): void {
    void followSystemAppLanguage(data.appInfo.platform, language);
  }

  function followPhoneClock(): void {
    void followSystemClock(data.appInfo.platform, timeFormat);
  }

  const rereadsColoursOnFocus = $derived(data.appInfo.platform === "windows");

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
      followSystemLanguage();
      followPhoneClock();
    }
    if (rescansOnReturn && document.visibilityState === "visible") {
      void everyFolderRescan.request("quiet");
    }
  }

  let matchingSystemBars = Promise.resolve();
  $effect(() => {
    if (!isThemeKept) {
      return;
    }
    const backdrop = data.appInfo.windowBackdrop;
    const theme = systemBarsTheme(themeSetting.resolved, bookPresence.isOpen);
    const preference = themeSetting.preference;
    const statusTheme = bookPresence.isOpen
      ? bookPresence.androidStatusBarTheme
      : null;
    let superseded = false;
    matchingSystemBars = matchingSystemBars
      .then(() => {
        if (!superseded) {
          return followWindowBackdropOnceThemed(
            backdrop,
            commands.matchSystemBars(theme, preference, statusTheme),
          );
        }
        return undefined;
      })
      .catch(reportFailure);
    return () => {
      superseded = true;
    };
  });

  $effect(() => {
    void commands.setAppLanguage(language.resolved);
  });

  $effect(() => {
    libraryReturn.forgetUnlessDrawnWith(screenshotMode.isOn);
  });

  $effect(followColours);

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

  const width = new WindowWidth();
  const promptLook: PromptLook = $derived(
    isPhone(data.appInfo.platform, width.current) ? "phone" : "dialog",
  );

  onMount(() => {
    androidArtwork.attachAfterFirstPaint();
    void crashReporting.offerSaved();
    if (data.libraryProblem === null) {
      void everyFolderRescan.request("quiet");
    }
    const stopFollowingWindow = followWindowActivity(window);
    const stopDelivering = appInterfaceErrors.deliverTo((error) => {
      void crashReporting.offerInterfaceError(error);
    });
    return () => {
      stopFollowingWindow();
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
  }}
/>
<svelte:document onvisibilitychange={followVisibility} />

<svelte:head>
  {#key language.resolved}
    <title>{m.app_name()}</title>
  {/key}
</svelte:head>

{#if data.libraryProblem !== null}
  <LibraryProblemScreen problem={data.libraryProblem} {opening} />
{:else if startsInScreenshotMode}
  {#await engineReadyAtStart then}
    {@render children()}
  {/await}
{:else}
  {@render children()}
{/if}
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
